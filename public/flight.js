export const STEP_MS = 1000 / 30;
export const RULES = 5;
export const CONTROL = Object.freeze({ left: 1, right: 2, forward: 4, back: 8, jump: 16, glide: 32, use: 64 });
export const CONTROL_MASK = 127;

const delta = STEP_MS / 1000;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const approach = (value, target, change) => value + clamp(target - value, -change, change);
const TAU = Math.PI * 2;

export function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function stonesBetween(a, b, output) {
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const gap = distance - a.r - b.r;
  if (gap < 2) return;
  const count = Math.max(1, Math.ceil((gap - 1.55) / 3.9));
  for (let i = 1; i <= count; i++) {
    const t = (a.r + (gap * i) / (count + 1)) / distance;
    output.push({
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
      y: a.y + (b.y - a.y) * t, r: 1.25, kind: 'stone'
    });
  }
}

export function routeFor(seed, round) {
  const rng = random(seed ^ Math.imul(round, 0x7feb352d));
  const tier = Math.min(round - 1, 16);
  const count = 3 + tier;
  const islands = [{ x: 0, z: 0, y: 0, r: 5, kind: 'depot' }];
  const stones = [];
  const drones = [];
  for (let i = 1; i <= count; i++) {
    const prev = islands.at(-1);
    const summit = i === count && round > 1;
    const heading = summit ? 0 : Math.sin(i * 1.07 + (seed % 7)) * .96;
    const stride = 9.65 + tier * .30 + rng() * .95;
    const island = {
      x: prev.x + (summit ? 8.6 : Math.cos(heading) * stride),
      z: summit ? prev.z - .5 : prev.z + Math.sin(heading) * stride,
      y: prev.y + (summit ? 1.25 : .25 + rng() * .32 + Math.min(.25,tier*.035)),
      r: summit ? 3.4 : Math.max(3.05,4.35-Math.max(0,tier-4)*.085) + rng() * .6,
      kind: i === count ? 'summit' : 'waypoint'
    };
    islands.push(island);
    if (!summit) stonesBetween(prev, island, stones);
    if (round >= 3 && i < count && (round>=7 || i % 2 === 0)) {
      drones.push({ x: island.x, z: island.z - (round < 6 ? 2.1 : .5), y: island.y + 1.55, phase: rng() * TAU, r: 1.72 + rng()*.8 });
    }
  }
  const platforms = [...islands, ...stones];
  const penultimate = islands.at(-2);
  const summit = islands.at(-1);
  let lift = null;
  if (round > 1) {
    lift = {
      x: penultimate.x + penultimate.r + 1.1, z: penultimate.z, y: penultimate.y,
      toX: summit.x - summit.r - 1.05, toZ: summit.z, toY: summit.y, r: 1.64, kind: 'lift'
    };
  }
  return {
    platforms, islands, drones, lift,
    depot: { x: -.3, z: .25, y: 0 },
    mail: { x: summit.x + 1, z: summit.z - .5, y: summit.y },
  };
}

export function liftAt(lift, step) {
  if (!lift) return null;
  const phase = (step % 210) / 210;
  const travel = phase < .24 ? 0 : phase < .46 ? (phase - .24) / .22 :
    phase < .73 ? 1 : 1 - (phase - .73) / .27;
  const t = travel * travel * (3 - 2 * travel);
  return {
    x: lift.x + (lift.toX - lift.x) * t,
    z: lift.z + (lift.toZ - lift.z) * t,
    y: lift.y + (lift.toY - lift.y) * t, r: lift.r, kind: 'lift'
  };
}

export function droneAt(drone, step) {
  const phase = drone.phase + step * .035;
  return {
    x: drone.x + Math.cos(phase) * drone.r,
    z: drone.z + Math.sin(phase) * drone.r,
    y: drone.y + Math.sin(phase * 2) * .2
  };
}

function onPlatform(x, z, platform, padding = .12) {
  return (x - platform.x) ** 2 + (z - platform.z) ** 2 <= (platform.r + padding) ** 2;
}

function spawn(player, x = -2.36, z = 1.05, y = 0, support = 0) {
  Object.assign(player, {
    x, z, y, vx: 0, vz: 0, vy: 0, support, grounded: true,
    coyote: 0, jumpBuffer: 0, gliding: false, impact: 0
  });
}

export function newFlight(seed) {
  const player = {
    version: RULES, seed, round: 1, cleared: 0, step: 0, routeStart: 0, lives: 3, finished: false,
    carrying: false, checkpoint: 0, mask: 0, facing: Math.PI * .5, windX: 0, windZ: 0
  };
  spawn(player);
  return player;
}

export function promoteFlight(previous) {
  if (previous.version === RULES) return previous;
  return {
    ...newFlight(previous.seed), round: previous.round, cleared: previous.cleared,
    step: previous.step, routeStart: previous.step, lives: previous.lives, finished: previous.finished
  };
}

export function goalFor(player, route) {
  if (!player.carrying) return route.depot;
  return route.islands[player.checkpoint + 1]?.kind === 'waypoint'
    ? route.islands[player.checkpoint + 1] : route.mail;
}

export function actionFor(player, route) {
  if (!player.grounded) return null;
  if (!player.carrying && Math.hypot(player.x - route.depot.x, player.z - route.depot.z) < 2.48) return 'pick up';
  if (player.carrying && player.checkpoint === route.islands.length - 2 &&
    Math.hypot(player.x - route.mail.x, player.z - route.mail.z) < 2 &&
    Math.abs(player.y - route.mail.y) < .6) return 'deliver';
  return null;
}

export function tick(player, mask, route = routeFor(player.seed, player.round)) {
  if (player.finished) return;
  const previousTime = player.step - player.routeStart;
  player.step++;
  const time = previousTime + 1;
  const pressed = key => Boolean(mask & key) && !(player.mask & key);
  const has = key => Boolean(mask & key);
  const lift = liftAt(route.lift, time);
  const surfaces = lift ? [...route.platforms, lift] : route.platforms;
  const support = surfaces[player.support];

  if (player.grounded && support?.kind === 'lift') {
    const old = liftAt(route.lift, previousTime);
    player.x += support.x - old.x;
    player.z += support.z - old.z;
    player.y = support.y;
  }

  let x = +has(CONTROL.right) - +has(CONTROL.left);
  let z = +has(CONTROL.back) - +has(CONTROL.forward);
  const magnitude = Math.hypot(x, z);
  if (magnitude) {
    x /= magnitude;
    z /= magnitude;
    player.facing = Math.atan2(x, z);
  }
  const strength = .26 + Math.min(11, player.round - 1) * .105;
  const gust = Math.max(0, Math.sin(time / 60 - .9)) ** 2;
  const heading = player.seed % 31 + Math.floor(time / 270) * 2.4;
  player.windX = Math.cos(heading) * strength * gust;
  player.windZ = Math.sin(heading) * strength * gust;

  player.coyote = player.grounded ? 4 : Math.max(0, player.coyote - 1);
  player.jumpBuffer = pressed(CONTROL.jump) ? 5 : Math.max(0, player.jumpBuffer - 1);
  if (player.jumpBuffer && player.coyote) {
    player.vy = 9.4;
    player.coyote = player.jumpBuffer = 0;
    player.grounded = false;
  }

  player.gliding = !player.grounded && player.vy < 0 && has(CONTROL.glide);
  const speed = player.gliding ? 7.8 : 6.15;
  const response = player.grounded ? 30 : player.gliding ? 18 : 20;
  player.vx = approach(player.vx, x * speed, response * delta);
  player.vz = approach(player.vz, z * speed, response * delta);
  const gustScale = player.grounded ? 0 : player.gliding ? 1.4 : 1;
  player.x += (player.vx + player.windX * gustScale) * delta;
  player.z += (player.vz + player.windZ * gustScale) * delta;

  if (player.grounded && !onPlatform(player.x, player.z, support)) {
    player.grounded = false;
    player.vy = 0;
  }
  if (!player.grounded) {
    const oldY = player.y;
    const gravity = player.gliding ? 3.8 : player.vy > 0 && !has(CONTROL.jump) ? 19 : 16;
    player.vy = Math.max(player.gliding ? -2.6 : -16, player.vy - gravity * delta);
    player.y += player.vy * delta;
    if (player.vy <= 0) {
      let landing = -1;
      for (let i = 0; i < surfaces.length; i++) {
        const p = surfaces[i];
        if (oldY >= p.y - .06 && player.y <= p.y && onPlatform(player.x, player.z, p, .28) &&
          (landing < 0 || p.y > surfaces[landing].y)) landing = i;
      }
      if (landing >= 0) {
        player.grounded = true;
        player.support = landing;
        const surface=surfaces[landing];
        const dx=player.x-surface.x,dz=player.z-surface.z;
        const edge=Math.hypot(dx,dz),safeRadius=surface.r-.13;
        if(edge>safeRadius){
          player.x=surface.x+dx*safeRadius/edge;
          player.z=surface.z+dz*safeRadius/edge;
        }
        player.vx *= .25;
        player.vz *= .25;
        player.y = surfaces[landing].y;
        player.vy = 0;
      }
    }
  }

  const next = player.checkpoint + 1;
  if (player.carrying && player.grounded && route.islands[next]?.kind === 'waypoint' && player.support === next) {
    player.checkpoint = next;
  }

  player.impact = Math.max(0, player.impact - 1);
  if (!player.impact) {
    for (const drone of route.drones) {
      const d = droneAt(drone, time);
      const distance = Math.hypot(player.x - d.x, player.z - d.z);
      if (distance < 1.0 && Math.abs(player.y + .8 - d.y) < 1) {
        player.impact = 48;
        player.lives=Math.max(0,player.lives-.5);
        if(player.lives<=0)player.finished=true;
        player.vx = 4.5 * (player.x - d.x) / Math.max(.1, distance);
        player.vz = 4.5 * (player.z - d.z) / Math.max(.1, distance);
        player.vy = 3.5;
        player.grounded = false;
        break;
      }
    }
  }

  if (player.y < Math.max(-12, route.islands[player.checkpoint].y - 8)) {
    player.lives--;
    if (player.lives <= 0) player.finished = true;
    else {
      const checkpoint = route.islands[player.checkpoint];
      if (player.checkpoint) spawn(player, checkpoint.x, checkpoint.z, checkpoint.y, player.checkpoint);
      else spawn(player);
    }
  }

  if (!player.finished && pressed(CONTROL.use)) {
    const action = actionFor(player, route);
    if (action === 'pick up') player.carrying = true;
    if (action === 'deliver') {
      player.cleared++;
      player.round++;
      player.routeStart = player.step;
      player.checkpoint = 0;
      player.carrying = false;
      spawn(player);
    }
  }
  player.mask = mask;
}
