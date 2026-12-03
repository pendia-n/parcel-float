import { gameAuth, gameUser } from './auth.js';
import { CONTROL_MASK, RULES, newFlight, promoteFlight, routeFor, tick, STEP_MS } from '../../public/flight.js';

const game = 'parcel-float';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const wallet = (env,path,body) => env.BALAGAN_WALLET.fetch(new Request('https://wallet.internal/'+path,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({game,...body})
}));

export class Flights {
  constructor(ctx,env){this.ctx=ctx;this.store=ctx.storage;this.env=env;}
  fetch(request){return this.ctx.blockConcurrencyWhile(()=>this.handle(request));}

  async payout(run,userId){
    while(run.paid < Math.floor(run.state.cleared/5)){
      const paid=await wallet(this.env,'reward',{runId:run.id,userId,milestone:run.paid+1}).catch(()=>null);
      if(!paid?.ok)break;
      const grant=await paid.json();
      if(Number.isFinite(grant.balance))run.balance=grant.balance;
      run.earned=(run.earned??run.paid*5)+(grant.newlyCredited?grant.amount??0:0);
      if(grant.capped)run.capped=true;
      run.paid++;
      await this.store.put('flight',run);
    }
  }

  async handle(request){
    const path=new URL(request.url).pathname;
    const userId=request.headers.get('X-Flight-User');
    if(!uuid.test(userId||''))return json({error:'Sign in to Balagan.'},401);
    let run=await this.store.get('flight');
    if(run && run.state.version !== RULES){
      run.state = promoteFlight(run.state);
      await this.store.put('flight',run);
    }
    if(path==='/run'){
      if(run)await this.payout(run,userId);
      return json({run:run??null});
    }
    const input=await request.json().catch(()=>null);
    if(!input || !uuid.test(input.id||''))return json({error:'Invalid flight.'},400);
    if(input.rules!==RULES)return json({error:'A new route is available. Reload Parcel Float.'},409);
    if(path==='/start'){
      if(run && !run.state.finished){await this.payout(run,userId);return json({run,balance:run.balance});}
      if(await this.store.get('launched:'+input.id))return json({error:'This flight already ended.'},409);
      if(run)await this.payout(run,userId);
      if(run && run.paid<Math.floor(run.state.cleared/5))return json({error:'Your previous reward is still processing.'},503);
      const result=await wallet(this.env,'entry',{userId,runId:input.id});
      if(!result.ok)return json({error:result.status===402?'You need 5 Balagan tokens.':'Wallet unavailable.'},result.status===402?402:503);
      run={id:input.id,clock:Date.now(),paid:0,earned:0,capped:false,state:newFlight(crypto.getRandomValues(new Uint32Array(1))[0])};
      await this.store.put({flight:run,['launched:'+input.id]:true});
      return json({run,balance:(await result.json()).balance});
    }
    if(!run||run.id!==input.id)return json({error:'Flight has ended.'},409);
    const end=path==='/end';
    if(run.state.finished){await this.payout(run,userId);return json({run,balance:run.balance});}
    if(!Number.isSafeInteger(input.from)||input.from<0||input.from>run.state.step||
      !Array.isArray(input.frames)||input.frames.length>60||
      input.frames.some(mask=>!Number.isInteger(mask)||mask<0||mask>CONTROL_MASK))return json({error:'Invalid flight controls.'},400);
    const frames=input.frames.slice(run.state.step-input.from);
    const now=Date.now(), due=run.clock+frames.length*STEP_MS;
    if(frames.length && due>now+200)return json({wait:Math.ceil(due-now)},429);
    if(frames.length)run.clock=Math.max(now-2200,due);
    let stage=run.state.round,route=routeFor(run.state.seed,stage);
    for(const move of frames){
      tick(run.state,move,route);
      if(run.state.round!==stage){stage=run.state.round;route=routeFor(run.state.seed,stage);}
    }
    if(end)run.state.finished=true;
    await this.store.put('flight',run);
    await this.payout(run,userId);
    return json({run,balance:run.balance});
  }
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(/^\/practice(?:\/index\.html|\/)?$/.test(url.pathname))return Response.redirect(url.origin+'/#practice',302);
    if(url.pathname==='/api/health')return json({ok:true,game});
    if(url.pathname.startsWith('/auth/'))return await gameAuth(request,env,game)??json({error:'Unknown sign-in page'},404);
    const method={ '/api/profile':'GET','/api/run':'GET','/api/start':'POST','/api/step':'POST','/api/end':'POST' }[url.pathname];
    if(!method)return env.ASSETS.fetch(request);
    if(request.method!==method)return json({error:'Method not allowed'},405);
    if(method==='POST' && request.headers.get('Origin')!==url.origin)return json({error:'Wrong origin'},403);
    try{
      const user=await gameUser(request,env,game);
      if(url.pathname==='/api/profile'){
        if(!user)return json({user:null});
        const funds=await wallet(env,'balance',{userId:user.id});
        return json({user:{username:user.username},balance:funds.ok?(await funds.json()).balance:null});
      }
      if(!user)return json({error:'Sign in to Balagan.'},401);
      const body=method==='POST'?await request.text():undefined;
      if(body?.length>1300)return json({error:'Control input too large.'},413);
      return env.FLIGHTS.get(env.FLIGHTS.idFromName(user.id)).fetch(new Request('https://flight.internal'+url.pathname.slice(4),{
        method,headers:{'X-Flight-User':user.id},body
      }));
    }catch{return json({error:'Flight service unavailable. Try again.'},503);}
  }
};
