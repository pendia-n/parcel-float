import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flights } from '../src/worker/index.js';
import { CONTROL as C, RULES, newFlight, routeFor, liftAt, actionFor, tick } from '../public/flight.js';

const within=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);
const directions=(p,target,threshold=.32)=>{
 const dx=target.x-p.x-p.vx*.12,dz=target.z-p.z-p.vz*.12;
 return (Math.abs(dx)>threshold?(dx>0?C.right:C.left):0)|(Math.abs(dz)>threshold?(dz>0?C.back:C.forward):0);
};
function tryJump(p,target,route){
 const s=structuredClone(p);
 for(let i=0;i<90;i++){
  const mask=directions(s,target)|(i<7?C.jump:C.glide);
  tick(s,mask,route);
  if(s.lives<p.lives-.5 || s.finished)return false;
  if(s.grounded && within(s,target)<target.r+.12 && i>7)return true;
  if(i>15&&s.grounded&&s.support!==p.support)return false;
 }
 return false;
}
function pilot(seed,deliveries=5){
 const s=newFlight(seed), inputs=[];
 let nowRound=0, route, jump=0,target, lastProgress=0;
 for(let i=0;i<25_000 && s.cleared < deliveries&&!s.finished;i++){
   if(nowRound!==s.round){nowRound=s.round;route=routeFor(seed,nowRound);jump=0;target=null;}
   const lift=liftAt(route.lift,s.step-s.routeStart);
   const liftIndex=route.platforms.length;
   const mail=route.mail;
   const lastIsland=route.islands.length-1;
   let mask=0, go;
   if(actionFor(s,route))mask=s.mask&C.use?0:C.use;
   else if(!s.carrying)mask=directions(s,route.depot);
   else if(!s.grounded && target)mask=directions(s,target)|(jump++<7?C.jump:C.glide);
   else{
     if(s.support===lastIsland) go=mail;
     else if(lift&&s.support===liftIndex){
       const summit=route.islands.at(-1);
       if(lift.y>summit.y-.2)go=summit;
     }else{
       const upcoming=route.islands[Math.min(lastIsland,s.checkpoint+1)];
       const bottom=route.islands.at(-2);
       if(lift && upcoming===route.islands.at(-1) && s.support===lastIsland-1){
         if(lift.y<bottom.y+.25)go=lift;
         else go={x:bottom.x+bottom.r-1.15,z:bottom.z,y:bottom.y,r:0};
       }else{
         const support=route.platforms[s.support];
         const stones=route.platforms.slice(route.islands.length).filter(p=>p.x>support.x+.4&&p.x<upcoming.x-.4);
         go=stones[0]&&stones[0].x-support.x<6?stones[0]:upcoming;
       }
     }
     if(go){
       mask=directions(s,go);
       const surface=s.support===liftIndex?lift:route.platforms[s.support];
       if(go.r>0 && s.support!==lastIsland && within(s,go)>go.r*.47 &&
         within(s,surface)>surface.r*.42 && !(s.mask&C.jump) && tryJump(s,go,route)){
         target=go;mask|=C.jump;jump=0;
       }
       if(lift && s.support===liftIndex && go===route.islands.at(-1) && !(s.mask&C.jump)){
         target=go;mask|=C.jump;jump=0;
       }
     }
   }
   tick(s,mask,route);inputs.push(mask);
   if(s.checkpoint!==lastProgress)lastProgress=s.checkpoint;
 }
 return {s,inputs};
}

test('directional jumps and the summit lift complete increasingly long routes',()=>{
  for(const seed of [181415,81415,90]){
    assert.ok(routeFor(seed,12).mail.x>routeFor(seed,1).mail.x);
    const result=pilot(seed);
    assert.equal(result.s.cleared,5,'Seed '+seed);
    assert.ok(result.s.lives>0,'Seed '+seed+' ran out of lives');
  }
});

test('a saved side-view run is moved to the depot with its delivery count and lives',async()=>{
  const user=crypto.randomUUID(),id=crypto.randomUUID();
  let run={id,clock:Date.now(),paid:1,state:{seed:10,round:7,cleared:6,step:987,x:113,y:350,lives:2,finished:false}};
  const actor=new Flights({blockConcurrencyWhile:cb=>cb(),storage:{
    async get(){return structuredClone(run);},async put(key,value){run=structuredClone(value);}
  }},{BALAGAN_WALLET:{fetch(){throw new Error('No new debit or award is due');}}});
  const result=await (await actor.fetch(new Request('https://actor.test/run',{headers:{'X-Flight-User':user}}))).json();
  assert.equal(result.run.state.version,RULES);
  assert.equal(result.run.state.step,987);
  assert.equal(result.run.state.cleared,6);
  assert.equal(result.run.state.lives,2);
  assert.equal(result.run.state.y,0);
  assert.equal(result.run.paid,1);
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
  const reward=!request.url.endsWith('/entry');
  if(request.url.endsWith('/entry'))charges.push(runId);
  else rewards.push([runId,milestone]);
  return Response.json({balance:20,amount:reward?1:0,newlyCredited:reward});
 }}});
 const id=crypto.randomUUID(),user=crypto.randomUUID();
 const send=(path,payload)=>actor.fetch(new Request('https://parcel.test'+path,{method:'POST',headers:{'X-Flight-User':user},body:JSON.stringify({id,rules:RULES,...payload})}));
 assert.equal((await send('/start')).status,200);
 assert.equal((await send('/start')).status,200);
 const run=storage.get('flight');
 run.state=newFlight(181415);
 const {inputs:frames}=pilot(181415);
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
 assert.equal(result.run.earned,1);
 assert.equal((await send('/step',check)).status,200);
 assert.deepEqual(charges,[id]);
 assert.deepEqual(rewards,[[id,1]]);
});
