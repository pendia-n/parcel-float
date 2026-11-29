import { CONTROL, newFlight, routeFor, tick, STEP_MS } from './flight.js';

const $=id=>document.getElementById(id);
const canvas=$('flight'), ctx=canvas.getContext('2d');
const keys={ArrowLeft:1,KeyA:1,ArrowRight:2,KeyD:2,Space:4,KeyF:8,KeyE:16};
const held=new Map();
let launchId = null;
let active=false,busy=false,syncing=false,run=null,local=newFlight(81415), queued=[], pulse=0, generatedRoute=0, route, last=0,debt=0,cam=0,retryAt=0;
function world(){if(generatedRoute!==local.round){generatedRoute=local.round;route=routeFor(local.seed,local.round);}return route;}
const request=async(path,body)=>{
 const result=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await result.json();
 if(!result.ok)throw Object.assign(Error(data.error||'Connection interrupted.'),{retry:data.wait||0});
 return data;
};
function label(){
 const magnitude=Math.round(Math.abs(local.wind)*100);
 $('wind').textContent=magnitude<7?'Wind: Calm':`Wind: ${local.wind<0?'←':'→'} ${magnitude}%`;
 $('wind-strength').value=magnitude;
 $('route').textContent=`Route ${local.round} · ${local.cleared} delivered`;
 $('lives').textContent=local.lives+' '+(local.lives===1?'life':'lives');
 $('progress').textContent=local.carrying?'Carry the parcel to the far mailbox.':'Pick up the parcel at the post office.';
}
function polygon(points,color){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);ctx.closePath();ctx.fill();}
function station(x,y,post){
 ctx.fillStyle=post?'#d46657':'#f7d293';ctx.fillRect(x-(post?13:31),y-50,post?26:62,50);
 polygon([[x-(post?17:36),y-50],[x,y-71],[x+(post?17:36),y-50]],post?'#783444':'#52607f');
 ctx.fillStyle='#2c3a4d';ctx.fillRect(x-(post?8:14),y-36,post?16:28,post?5:36);
 ctx.font='bold 12px system-ui';ctx.fillStyle='#20374a';ctx.fillText(post?'MAILBOX':'POST OFFICE',x-(post?27:39),y-76);
}
function draw(time){
 const {platforms,mailX,mailY,depotX}=world();
 const grad=ctx.createLinearGradient(0,0,0,470);grad.addColorStop(0,'#78a6c8');grad.addColorStop(.74,'#f1dbb4');grad.addColorStop(1,'#eaaab0');ctx.fillStyle=grad;ctx.fillRect(0,0,960,470);
 cam+=(Math.max(0,local.x-290)-cam)*.10;
 ctx.fillStyle='#f9e5ac';ctx.beginPath();ctx.arc(750,90,54,0,Math.PI*2);ctx.fill();
 for(let i=0;i<11;i++){
  const x=((i*167-cam*.17+time*.0008)%1100+1100)%1100-80,y=54+(i*57)%215;
  ctx.fillStyle=i%2?'#f8dfc187':'#f9f1d8aa';ctx.beginPath();ctx.ellipse(x,y,60+i%4*8,12+i%3*4,0,0,Math.PI*2);ctx.fill();
 }
 for(const p of platforms){
  const x=p.x-cam,y=p.y;
  if(x+p.w<-50||x>1000)continue;
  polygon([[x,y],[x+11,y+22],[x+p.w*.29,y+65],[x+p.w*.62,y+87],[x+p.w-20,y+26],[x+p.w,y]],'#76667d');
  polygon([[x+p.w*.29,y+65],[x+p.w*.62,y+87],[x+p.w-20,y+26],[x+p.w,y],[x+p.w*.53,y+10]],'#514f71');
  polygon([[x-1,y],[x+11,y-11],[x+p.w-9,y-11],[x+p.w,y]],'#648f78');
  ctx.fillStyle='#9eb784';ctx.fillRect(x,y-3,p.w,5);
 }
 if(depotX-cam>-80)station(depotX-cam,365,false);
 if(mailX-cam<1010)station(mailX-cam,mailY,true);
 if(local.carrying && mailX-cam>980){
  ctx.fillStyle='#273b50';ctx.font='bold 15px system-ui';ctx.textAlign='right';
  ctx.fillText('MAILBOX →',938,37);ctx.textAlign='left';
 }
 for(let i=0;i<17;i++){
  const x=((i*137+time*local.wind*.35)%1040+1040)%1040-40,y=85+(i*47)%350;
  ctx.strokeStyle='#fff2d9aa';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+local.wind*48,y-2);ctx.stroke();
 }
 const x=local.x-cam,y=local.y;
 if((local.mask&CONTROL.glide) && !local.ground && local.vy>0)polygon([[x-31,y-32],[x,y-47],[x+31,y-32],[x+7,y-35],[x,y-31],[x-7,y-35]],'#bc624c');
 ctx.fillStyle='#2e4662';ctx.fillRect(x-7,y-24,14,19);ctx.fillStyle='#f9d599';ctx.fillRect(x-6,y-34,12,11);
 ctx.fillStyle='#ba6c4e';ctx.fillRect(x-8,y-36,15,5);ctx.fillStyle='#283246';ctx.fillRect(x-7,y-8,5,8);ctx.fillRect(x+2,y-8,5,8);
 if(local.carrying){ctx.fillStyle='#dda464';ctx.fillRect(x+local.facing*9-4,y-24,9,12);}
}
function restore(next){
 run=next;local=structuredClone(next.state);generatedRoute=0;
 for(const bits of queued)tick(local,bits,world());
 label();
}
function finished(){
  active=false;queued=[];held.clear();pulse=0;$('controls').hidden=true;$('brief').hidden=false;
  $('start').textContent='New run · 5 tokens';$('start').hidden=false;
  $('notice').textContent=`Run ended · ${run.state.cleared} deliveries · ${run.paid*5} tokens earned`;
}
async function sync(end=false){
 if(syncing || !run || Date.now()<retryAt)return;
 syncing=true;
 const sent=queued.slice(0,60), from=run.state.step;
 try{
  const result=await request(end?'end':'step',{id:run.id,frames:sent,from});
  queued.splice(0,Math.max(0,Math.min(sent.length,result.run.state.step-from)));
  restore(result.run);
  if(result.run.state.finished)finished();
  else $('notice').textContent=result.run.paid*5+' tokens earned this run';
 }catch(error){retryAt=Date.now()+Math.max(400,error.retry||0);if(!error.retry)$('notice').textContent=error.message;}
 finally{syncing=false;}
}
function frame(now){
 if(active&&!document.hidden){
  debt=Math.min(240,debt+Math.min(130,now-(last||now)));
  while(debt>=STEP_MS&&queued.length<60&&!local.finished){
   debt-=STEP_MS;
   const mask=[...held.values()].reduce((a,b)=>a|b,pulse);
   pulse=0;
   queued.push(mask);tick(local,mask,world());
  }
  if(queued.length>=24 || local.finished)void sync();
  label();
 } else debt=0;
 last=now;
 draw(now);requestAnimationFrame(frame);
}
$('start').addEventListener('click',async()=>{
 if(busy)return;
 busy=true;$('start').disabled=true;$('notice').textContent='';
 try{
  launchId ??= crypto.randomUUID();
  const result=await request('start',{id:launchId});
  launchId = null;
  queued=[];restore(result.run);active=true;$('brief').hidden=true;$('controls').hidden=false;cam=0;
 }catch(error){$('notice').textContent=error.message;}
 finally{busy=false;$('start').disabled=false;}
});
$('end').addEventListener('click',()=>{if(!syncing){held.clear();void sync(true);}});
window.addEventListener('keydown',event=>{
 if(!active||!keys[event.code]||(event.target instanceof HTMLButtonElement&&event.code==='Space'))return;
 event.preventDefault();held.set(event.code,keys[event.code]);if(!event.repeat)pulse|=keys[event.code];
});
window.addEventListener('keyup',event=>held.delete(event.code));
window.addEventListener('blur',()=>held.clear());
for(const b of document.querySelectorAll('[data-key]')){
 const clear=event=>{held.delete(event.pointerId);b.classList.remove('held');};
 b.addEventListener('pointerdown',event=>{event.preventDefault();b.setPointerCapture(event.pointerId);held.set(event.pointerId,CONTROL[b.dataset.key]);pulse|=CONTROL[b.dataset.key];b.classList.add('held');});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,clear);
}
label();requestAnimationFrame(frame);
request('profile').then(async profile=>{
 if(!profile.user)return;
 $('account').textContent=profile.user.username+' · '+(profile.balance??'—')+' tokens';
 const saved=await request('run');
 $('signin').hidden=true;
 if(saved.run&&!saved.run.state.finished)$('start').textContent='Resume run';
 $('start').hidden=false;
}).catch(error=>$('notice').textContent=error.message);
