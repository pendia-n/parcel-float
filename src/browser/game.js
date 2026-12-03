import { CONTROL, RULES, STEP_MS, actionFor, newFlight, routeFor, tick } from '../../public/flight.js';
import { createScene } from './scene.js';

const byId = id => document.getElementById(id);
const stage = byId('stage');
const viewport = byId('viewport');
const start = byId('start');
const practice = byId('practice');
const retryScene = byId('retry-scene');
const end = byId('end');
const pause = byId('pause');
const notice = byId('notice');
const screen = byId('brief');
const touch = byId('controls');
const prompts = { 'pick up':'Pick up', deliver:'Post parcel' };
const keyboard = {
  ArrowLeft:CONTROL.left, KeyA:CONTROL.left, ArrowRight:CONTROL.right, KeyD:CONTROL.right,
  ArrowUp:CONTROL.forward, KeyW:CONTROL.forward, ArrowDown:CONTROL.back, KeyS:CONTROL.back,
  Space:CONTROL.jump, KeyF:CONTROL.glide, ShiftLeft:CONTROL.glide, KeyE:CONTROL.use
};

let local = newFlight(181415);
let route = routeFor(local.seed,local.round);
let routeSeed=local.seed, routeRound=local.round;
let scene, server, user, balance, pendingId;
let profileReady=false;
let mode='menu', previousMode='practice', queue=[], busy=false, waiting=false, endRequested=false;
let pulse=0, pointerMove=0, previousFrame=0, accumulator=0, retryAt=0, note=notice.textContent;
const held = new Map();

function trackRoute() {
  if(routeSeed===local.seed && routeRound===local.round) return route;
  routeSeed=local.seed;routeRound=local.round;
  route=routeFor(routeSeed,routeRound);
  return route;
}

function playFrame(mask) {
  tick(local,mask,trackRoute());
  trackRoute();
}

function say(message='') {
  if(note!==message){note=message;notice.textContent=message;}
}

async function api(path,data) {
  const response=await fetch('/api/'+path,data?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  }:{cache:'no-store'});
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(result.error||'Connection interrupted. Retry in a moment.'),{delay:result.wait});
  return result;
}

function setMode(next) {
  mode=next;
  const playing=mode==='practice'||mode==='ranked';
  const inRun=playing||mode==='paused';
  viewport.classList.toggle('is-playing',inRun);
  screen.hidden=inRun;
  byId('instruments').hidden=!inRun;
  touch.hidden=!playing;
  byId('run-actions').hidden=!inRun;
  pause.textContent=mode==='paused'?'Resume':'Pause';
  held.clear();
  pulse=pointerMove=0;
  accumulator=0;
  if(playing)stage.focus({preventScroll:true});
}

function status() {
  const wind=Math.hypot(local.windX,local.windZ);
  const arrow=Math.abs(local.windX)>Math.abs(local.windZ)?(local.windX>0?'→':'←'):(local.windZ>0?'↓':'↑');
  byId('route').textContent=(mode==='practice'||mode==='paused'&&previousMode==='practice'?'Practice · ':'')+'Route '+local.round;
  byId('deliveries').textContent=local.cleared+' delivered';
  byId('wind-label').textContent=wind<.12?'Calm':arrow+(wind<.57?' Light':wind<1?' Gusty':' Strong');
  byId('wind').value=wind;
  byId('lives').textContent=local.lives;
  const action=actionFor(local,route);
  const hand=touch.querySelector('[data-key="use"]');
  hand.dataset.ready=String(Boolean(action));
  hand.textContent=prompts[action]??(local.carrying?'Post':'Pick up');
  const hint=byId('hint');
  if(mode==='paused')hint.textContent='Paused. Your courier and the route clock are waiting.';
  else if(local.carrying)hint.textContent=action==='deliver'?'Press E or tap Post parcel.':'Follow the marker. Jump near a ledge and hold F or Glide on the way down.';
  else hint.textContent=action==='pick up'?'Press E or tap Pick up to take the parcel.':'Walk to the crate and press E or tap Pick up.';
}

function finish(scored) {
  const completedRun=server;
  const paid=scored?(completedRun?.earned??(completedRun?.paid??0)*5):0;
  const capped=scored&&Boolean(completedRun?.capped);
  const count=local.cleared;
  setMode('menu');
  endRequested=false;server=null;queue=[];
  start.textContent='Start scored run · 5 tokens';
  byId('description').textContent=count+' '+(count===1?'delivery':'deliveries')+' completed'+(scored?' · '+paid+' tokens earned.':'.');
  say(scored?(capped?(window.balaganText?.('Daily token limit reached. Keep playing without more rewards today.')??'Daily token limit reached. Keep playing without more rewards today.'):'Scored run ended.'):'Practice ended. Try another route or start a scored run.');
}

async function sync() {
  if(waiting||!server||Date.now()<retryAt)return;
  const closing=endRequested&&!queue.length;
  if(!closing&&!queue.length)return;
  waiting=true;
  const frames=queue.slice(0,60);
  const from=server.state.step;
  try {
    const result=await api(closing?'end':'step',{id:server.id,from,frames,rules:RULES});
    const accepted=Math.max(0,result.run.state.step-from);
    if(accepted>frames.length)queue=[];
    else queue.splice(0,accepted);
    server=result.run;
    if(Number.isFinite(result.balance)){balance=result.balance;byId('profile').textContent=user.username+' · '+balance+' tokens';}
    local=structuredClone(server.state);
    for(const mask of queue)playFrame(mask);
    trackRoute();
    if(server.state.finished)finish(true);
    else if(accepted>frames.length)say('Run resumed from the latest saved position.');
    else if(!endRequested)say(server.capped?(window.balaganText?.('Daily token limit reached. Keep playing without more rewards today.')??'Daily token limit reached. Keep playing without more rewards today.'):server.earned?((window.balaganText?.('Earned {count} tokens this run.',{count:server.earned})??('Earned '+server.earned+' tokens this run.'))):local.cleared>=5?'Reward pending. Saving and retrying automatically.':'');
  } catch(error) {
    retryAt=Date.now()+Math.max(500,Number(error.delay)||0);
    if(error.message.includes('Reload Parcel Float'))say(error.message);
    else if(!error.delay)say('Connection interrupted. Saving will retry automatically.');
  } finally {waiting=false;}
}

function frame(now) {
  const elapsed=previousFrame?Math.min(.1,(now-previousFrame)/1000):0;
  previousFrame=now;
  const playing=mode==='practice'||mode==='ranked';
  if(playing&&!document.hidden&&!endRequested){
    accumulator=Math.min(240,accumulator+elapsed*1000);
    while(accumulator>=STEP_MS && queue.length<150&&!local.finished){
      accumulator-=STEP_MS;
      const mask=[...held.values()].reduce((bits,key)=>bits|key,pointerMove|pulse);
      pulse=0;
      playFrame(mask);
      if(mode==='ranked')queue.push(mask);
      else if(local.finished)finish(false);
    }
    if(queue.length>=150)say('Reconnecting before flight can continue…');
  }
  if(server&&(queue.length>=23||endRequested||local.finished||mode==='paused'))void sync();
  if(playing||mode==='paused')status();
  scene.draw(local,route,now/1000,elapsed,playing);
  requestAnimationFrame(frame);
}

practice.addEventListener('click',()=>{
  local=newFlight(181415);server=null;queue=[];endRequested=false;trackRoute();
  setMode('practice');say('Free practice · deliveries in this mode do not award tokens.');
});
start.addEventListener('click',async()=>{
  if(busy||!scene||!user)return;
  if(!profileReady){await loadProfile();return;}
  busy=true;start.disabled=practice.disabled=true; say('Contacting your Balagan wallet…');
  try{
    pendingId??=crypto.randomUUID();
    const data=await api('start',{id:pendingId,rules:RULES});
    pendingId=null;server=data.run;queue=[];endRequested=false;retryAt=0;local=structuredClone(server.state);
    if(Number.isFinite(data.balance))balance=data.balance;
    byId('profile').textContent=user.username+' · '+(balance??'—')+' tokens';
    trackRoute();setMode('ranked');say('');
  }catch(error){say(error.message);}
  finally {busy=false;start.disabled=practice.disabled=false;}
});
pause.addEventListener('click',()=>{
  if(mode==='paused')setMode(previousMode);
  else {previousMode=mode;setMode('paused');}
});
end.addEventListener('click',()=>{
  if(mode==='practice'||mode==='paused'&&previousMode==='practice')finish(false);
  else if(server){endRequested=true;setMode('paused');say('Saving your run…');void sync();}
});
stage.addEventListener('keydown',event=>{
  if((mode!=='practice'&&mode!=='ranked')||event.altKey||event.metaKey||event.ctrlKey)return;
  if(event.code==='Escape'){event.preventDefault();pause.click();return;}
  const action=keyboard[event.code];
  if(!action)return;
  event.preventDefault();
  held.set(event.code,action);
  if(!event.repeat)pulse|=action;
});
window.addEventListener('keyup',event=>held.delete(event.code));
window.addEventListener('blur',()=>{held.clear();pointerMove=pulse=0;});

const stick=byId('stick'), knob=stick.firstElementChild;
let pointer=null;
function setStick(event){
  const rect=stick.getBoundingClientRect();
  const x=event.clientX-rect.left-rect.width/2, y=event.clientY-rect.top-rect.height/2;
  const scale=Math.min(1,26/(Math.hypot(x,y)||1));
  knob.style.transform='translate('+x*scale+'px,'+y*scale+'px)';
  pointerMove=(x<-10?CONTROL.left:x>10?CONTROL.right:0)|(y<-10?CONTROL.forward:y>10?CONTROL.back:0);
}
stick.addEventListener('pointerdown',event=>{
  if(pointer!==null)return;
  pointer=event.pointerId;stick.setPointerCapture(pointer);setStick(event);
});
stick.addEventListener('pointermove',event=>{if(event.pointerId===pointer)setStick(event);});
for(const type of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(type,event=>{
  if(event.pointerId!==pointer)return;
  pointer=null;pointerMove=0;knob.style.transform='';
});
for(const button of touch.querySelectorAll('button[data-key]')){
  const action=CONTROL[button.dataset.key];
  button.addEventListener('pointerdown',event=>{
    event.preventDefault();button.setPointerCapture(event.pointerId);held.set(event.pointerId,action);pulse|=action;
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,event=>held.delete(event.pointerId));
  button.addEventListener('click',event=>{if(!event.detail)pulse|=action;});
}

async function loadProfile(){
  try {
    const account=await api('profile');
    user=account.user;balance=account.balance;
    if(!user){byId('signin').hidden=false;return;}
    byId('profile').textContent=user.username+' · '+(balance??'—')+' tokens';
    const result=await api('run');
    profileReady=true;
    start.textContent=result.run&&!result.run.state.finished?'Resume scored run':'Start scored run · 5 tokens';
    start.hidden=false;start.disabled=!scene;
  }catch {
    if(user){start.textContent='Check saved run';start.hidden=false;start.disabled=!scene;}
    else byId('signin').hidden=false;
  }
}

async function loadScene() {
  retryScene.hidden = true;
  say('Loading the courier and islands…');
  try {
    scene = await createScene(stage);
    practice.disabled = start.disabled = false;
    say('');
    requestAnimationFrame(frame);
  } catch {
    stage.querySelector('canvas')?.remove();
    retryScene.hidden = false;
    say('The scene could not open. Retry, or enable hardware acceleration in your browser.');
  }
}

retryScene.addEventListener('click', loadScene);
void loadScene();
void loadProfile();
