export const STEP_MS = 1000/30;
export const CONTROL = { left:1, right:2, jump:4, glide:8, use:16 };
const dt = STEP_MS / 1000;
const graceFrames = 3;
const clamp = (value, low, high) => Math.max(low,Math.min(high,value));
const approach = (value,target,change) => value<target ? Math.min(value+change,target) : Math.max(value-change,target);

function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15),1 | seed);
    t ^= t+Math.imul(t^(t>>>7),61 | t);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
export function routeFor(seed,round) {
  const rng=random(seed ^ Math.imul(round,0x7feb352d));
  const tier=Math.min(14,round-1);
  const platforms=[{x:0,y:365,w:260}];
  for(let i=0;i<5+tier;i++){
    const prev=platforms.at(-1);
    platforms.push({
      x:prev.x+prev.w+Math.round(61+tier*3+rng()*28),
      y:clamp(prev.y+Math.round((rng()-.47)*65),225,399),
      w:i===4+tier?220:Math.round(145+rng()*42-tier*2)
    });
  }
  const landing=platforms.at(-1);
  return {platforms, mailX:landing.x+140, mailY:landing.y, depotX:109, extent:landing.x+landing.w};
}

export function newFlight(seed) {
  return {seed,round:1,cleared:0,step:0,x:70,y:365,vx:0,vy:0,ground:true,coyote:0,jumpBuffer:0,facing:1,mask:0,carrying:false,lives:3,wind:0,finished:false};
}
export function tick(player,mask,route=routeFor(player.seed,player.round)) {
  if(player.finished)return;
  player.step++;
  const held=code=>(mask & code)!==0;
  const pressed=code=>held(code) && !(player.mask & code);
  const move=Number(held(CONTROL.right))-Number(held(CONTROL.left));
  const gust=Math.sin(player.step/143+player.seed%29);
  player.wind=(Math.sin(player.step/47 + player.round)+gust*.73) * Math.min(1,.32+player.round*.06) / 1.73;
  if(move)player.facing=move;
  player.vx=approach(player.vx,move*198,dt*(player.ground?1180:900));
  // Keep the demo's forgiving jump timing on the small stepping stones.
  player.coyote=player.ground ? graceFrames : Math.max(0,(player.coyote || 0)-1);
  player.jumpBuffer=pressed(CONTROL.jump) ? graceFrames : Math.max(0,(player.jumpBuffer || 0)-1);
  if(player.jumpBuffer && player.coyote){
    player.vy=-375;player.ground=false;player.coyote=0;player.jumpBuffer=0;
  }
  const gliding=held(CONTROL.glide) && player.vy>0 && !player.ground;
  if(!player.ground)player.vy=Math.min(gliding?105:520,player.vy+(gliding?175:745)*dt);
  const oldY=player.y;
  player.x=clamp(player.x + (player.vx + player.wind*(player.ground?8:gliding?42:24))*dt,11,route.extent+60);
  player.y+=player.vy*dt;
  player.ground=false;
  for(const p of route.platforms){
    if(player.vy>=0 && player.x>p.x+3 && player.x<p.x+p.w-3 && oldY<=p.y+.1 && player.y>=p.y){
      player.ground=true;player.y=p.y;player.vy=0;break;
    }
  }
  if(pressed(CONTROL.use) && player.ground){
    if(!player.carrying && Math.abs(player.x-route.depotX)<47 && player.x<200)player.carrying=true;
    else if(player.carrying && Math.abs(player.x-route.mailX)<50 && Math.abs(player.y-route.mailY)<6){
      player.cleared++;
      player.round++;
      Object.assign(player,{x:70,y:365,vx:0,vy:0,ground:true,coyote:0,jumpBuffer:0,carrying:false});
    }
  }
  if(player.y>540){
    player.lives--;
    if(player.lives===0)player.finished=true;
    else Object.assign(player,{x:70,y:365,vx:0,vy:0,ground:true,coyote:0,jumpBuffer:0,carrying:false});
  }
  player.mask=mask;
}
