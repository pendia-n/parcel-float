import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flights } from '../src/worker/index.js';
import { CONTROL, routeFor, tick, newFlight } from '../public/flight.js';

function play(seed,last=5){
 const player=newFlight(seed);
 const inputs=[];
 for(let i=0; i<35_000 && player.cleared<last && !player.finished; i++){
  const route=routeFor(seed,player.round);
  let mask=CONTROL.right;
  const platform=route.platforms.find(p=>player.x>p.x && player.x<p.x+p.w);
  if(!player.carrying && player.x<136)mask=player.mask & CONTROL.use ? 0 : CONTROL.use;
  else if(player.ground && Math.abs(player.x-route.mailX)<39)mask=player.mask & CONTROL.use ? 0 : CONTROL.use;
  else if(player.ground && platform && platform!==route.platforms.at(-1) && player.x>=platform.x+platform.w-34)mask|=CONTROL.jump;
  else if(!player.ground && !platform)mask|=CONTROL.glide;
  tick(player,mask,route);
  inputs.push(mask);
 }
 assert.equal(player.cleared,last);
 return inputs;
}
test('screen controls deliver across five increasing routes',()=>{
 for(const seed of [31,81415,90]){
  assert.ok(routeFor(seed,12).extent>routeFor(seed,1).extent);
  play(seed);
 }
});
test('one paid run can settle its fifth delivery once and survive a retry',async()=>{
 const storage=new Map();
 const charges=[];
 const rewards=[];
 const actor=new Flights({blockConcurrencyWhile:cb=>cb(),storage:{
  async get(key){return structuredClone(storage.get(key));},
  async put(key,value){for(const [k,v] of Object.entries(typeof key==='string'?{[key]:value}:key))storage.set(k,structuredClone(v));}
 }},{BALAGAN_WALLET:{async fetch(request){
  const {runId,milestone}=await request.json();
  if(request.url.endsWith('/entry'))charges.push(runId);
  else rewards.push([runId,milestone]);
  return Response.json({balance:20});
 }}});
 const id=crypto.randomUUID(),user=crypto.randomUUID();
 const send=(path,payload)=>actor.fetch(new Request('https://parcel.test'+path,{method:'POST',headers:{'X-Flight-User':user},body:JSON.stringify({id,...payload})}));
 assert.equal((await send('/start')).status,200);
 assert.equal((await send('/start')).status,200);
 const run=storage.get('flight');
 run.state=newFlight(31);
 const frames=play(31);
 for(const [i,mask] of frames.slice(0,-1).entries()){
  assert.equal(run.state.step,i);
  tick(run.state,mask);
 }
 run.clock=Date.now()-10_000;
 storage.set('flight',run);
 const check={from:run.state.step,frames:frames.slice(-1)};
 const result=await (await send('/step',check)).json();
 assert.equal(result.run.state.cleared,5);
 assert.equal(result.run.paid,1);
 assert.equal((await send('/step',check)).status,200);
 assert.deepEqual(charges,[id]);
 assert.deepEqual(rewards,[[id,1]]);
});
