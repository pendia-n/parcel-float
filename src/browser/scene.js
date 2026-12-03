import {
  ACESFilmicToneMapping, AnimationMixer, Box3, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry,
  Color, ConeGeometry, CylinderGeometry, DataTexture, DirectionalLight, DoubleSide, DodecahedronGeometry,
  Float32BufferAttribute, Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, MeshToonMaterial,
  NearestFilter, OrthographicCamera, PCFSoftShadowMap, RGBAFormat, Scene, SphereGeometry, Sprite, SpriteMaterial,
  Vector3, WebGLRenderer
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { actionFor, droneAt, goalFor, liftAt, random } from '../../public/flight.js';

const colors = {
  stone: '#bd986e', rock: '#6a637c', rockLight: '#8c7892', grass: '#1b943b',
  grassDark: '#4e8255', cyan: '#dceced', burgundy: '#974d4e', amber: '#f9c470'
};
const toonRamp = new DataTexture(new Uint8Array([48, 48, 48, 255, 112, 112, 112, 255, 188, 188, 188, 255, 255, 255, 255, 255]), 4, 1, RGBAFormat);
toonRamp.magFilter = NearestFilter; toonRamp.minFilter = NearestFilter; toonRamp.generateMipmaps = false; toonRamp.needsUpdate = true;
const materialCache = new Map();
function material(color) {
  if (!materialCache.has(color)) materialCache.set(color, new MeshToonMaterial({ color, gradientMap: toonRamp }));
  return materialCache.get(color);
}
function mesh(group, geometry, color, x, y, z) {
  const object = new Mesh(geometry, material(color));
  object.position.set(x, y, z);
  object.castShadow = true; object.receiveShadow = true;
  group.add(object);
  return object;
}
const box = (g, w, h, d, c, x, y, z) => mesh(g, new RoundedBoxGeometry(w, h, d, 4, Math.min(w, h, d) * .12), c, x, y, z);
const drum = (g, r1, r2, h, n, c, x, y, z) => mesh(g, new CylinderGeometry(r1, r2, h, n), c, x, y, z);
const cone = (g, r, h, n, c, x, y, z) => mesh(g, new ConeGeometry(r, h, n), c, x, y, z);

function sign(label, color = '#30465a') {
  const art = document.createElement('canvas');
  art.width = 320; art.height = 84;
  const pen = art.getContext('2d');
  pen.fillStyle = color; pen.beginPath(); pen.roundRect(3, 3, 314, 78, 20); pen.fill();
  pen.strokeStyle = '#ffefcf'; pen.lineWidth = 3; pen.stroke();
  pen.fillStyle = '#fff4d5'; pen.font = '700 36px system-ui'; pen.textAlign = 'center';
  pen.fillText(label, 160, 55, 288);
  const tag = new Sprite(new SpriteMaterial({ map: new CanvasTexture(art), depthTest: false }));
  tag.scale.set(4.2, 1.1, 1); tag.renderOrder = 3;
  return tag;
}

function island(scene, p, rng, index) {
  const group = new Group();
  scene.add(group);
  group.position.set(p.x, p.y, p.z);
  const r = p.r;
  if (p.kind === 'stone') {
    drum(group, r, r * .74, .44, 10, colors.stone, 0, -.21, 0);
    drum(group, r * .74, r * .28, .85, 8, colors.rockLight, 0, -.82, 0);
    return group;
  }
  const profile = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
  const rims = [[1, 0], [1.035, -.41], [.83, -1.7], [.62, -3.1], [.18, -5.2]];
  const levels = rims.map(([factor, y], j) => profile.map(([u, v], i) => {
    const cut = j === 0 ? 1 : (.89 + .18 * rng());
    return [u * r * cut * factor + .11 * j, y + (j === 0 ? 0 : (rng() - .5) * .55), v * r * cut * factor];
  }));
  const rock = [colors.rock, '#a08187', '#766d84', colors.rockLight].map(c => new Color(c));
  const vertices = [], palette = [];
  const triangle = (a, b, c, color) => { vertices.push(...a, ...b, ...c); for (let i = 0; i < 3; i++)palette.push(color.r, color.g, color.b); };
  for (let j = 1; j < levels.length; j++) {
    for (let i = 0; i < profile.length; i++) {
      const k = (i + 1) % profile.length, upper = levels[j - 1], lower = levels[j];
      const tint = rock[Math.floor(rng() * rock.length)].clone().multiplyScalar(.84 + rng() * .28);
      triangle(upper[i], upper[k], lower[k], tint);
      triangle(upper[i], lower[k], lower[i], tint.clone().multiplyScalar(.89 + rng() * .16));
    }
  }
  const strata = new BufferGeometry();
  strata.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  strata.setAttribute('color', new Float32BufferAttribute(palette, 3));
  strata.computeVertexNormals();
  group.add(new Mesh(strata, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 1 })));
  drum(group, r, r, .36, 32, index % 2 ? '#83b975' : '#8abd77', 0, -.18, 0);
  for (let i = 0; i < 13; i++) {
    const angle = rng() * Math.PI * 2;
    const inset = r * (.65 + rng() * .25);
    const x = Math.cos(angle) * inset, z = Math.sin(angle) * inset;
    if (Math.abs(z) < .66) continue;
    const tuft = mesh(group, new DodecahedronGeometry(.12 + rng() * .17, 0), i % 3 ? '#5c9b66' : '#c3d97d', x, .12, z);
    tuft.scale.set(1.4, .64, 1);
  }
  for (let i = 0; i < 2; i++) {
    const x = (i ? -.53 : .62) * r, z = -r * (.48 + .09 * rng());
    drum(group, .11, .19, 1.02, 7, '#78565d', x, .5, z);
    if (index % 3 === 1) {
      mesh(group, new DodecahedronGeometry(.83, 0), '#d88d87', x, 1.24, z).scale.y = .82;
      mesh(group, new DodecahedronGeometry(.56, 0), '#f0adaa', x - .22, 1.63, z + .16);
      mesh(group, new DodecahedronGeometry(.48, 0), '#edb497', x + .37, 1.12, z + .22);
    } else {
      cone(group, 1.02, 1.7, 7, i ? '#4d8d68' : '#5d9b60', x, 1.35, z);
      cone(group, .73, 1.25, 7, '#82b770', x, 1.91, z);
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * r * .132;
    const z = (rng() - .5) * .64 + Math.sin(i * .31) * .46 + .21;
    const pebble = drum(group, .16 + rng() * .23, .21, .038, 7, '#d6cf9d', x, .046, z);
    pebble.scale.z = .78;
  }
  if (p.kind === 'waypoint' && index % 3 !== 1) {
    const g = new Group(); group.add(g); g.position.set(.58, 0, -2.1);
    for (const x of [-.8, .8]) {
      box(g, .32, 1.56, .45, '#ac9b8d', x, .77, 0);
      box(g, .39, .18, .52, '#ddcaaa', x, 1.56, 0);
      box(g, .52, .14, .6, '#d3bb94', x, .08, 0);
    }
    box(g, 2, .25, .5, '#c3af93', 0, 1.72, 0);
    box(g, 1.68, .12, .59, '#e4caa0', 0, 1.89, 0);
    for (let i = 0; i < 3; i++)drum(g, .095, .07, .23, 6, '#d9a17c', -.74 + i * .36, 1.91, 0);
  }
  if (p.kind === 'waypoint' && index % 2 === 1) {
    for (let i = 0; i < 5; i++) {
      const x = -r * .43 + i * .62, z = r * .58;
      box(group, .11, .75, .12, '#9b694f', x, .38, z);
      if (i < 4) box(group, .61, .10, .105, '#c59162', x + .31, .58, z);
      if (i % 2 === 0) box(group, .18, .17, .18, '#f2d180', x, .82, z);
    }
  }
  return group;
}

function buildDepot(scene, depot) {
  const g = new Group();
  scene.add(g);
  g.position.set(depot.x, depot.y, depot.z);
  box(g, 2.4, 1.7, 1.36, '#eed7a5', -.62, .87, -2.4);
  const roof = cone(g, 1.75, 1.12, 4, colors.burgundy, -.62, 2.17, -2.4);
  roof.rotation.y = Math.PI / 4; roof.scale.z = .77;
  box(g, .62, 1, .07, '#6a7b81', -.58, .52, -1.69);
  box(g, .3, .34, .07, '#ffde8a', -.58, 1.19, -1.69);
  for (let i = 0; i < 3; i++) box(g, .48, .37, .38, i === 1 ? '#c19059' : '#e0b96a', .48 + i * .3, .19, -.79 - i * .12);
  box(g, .72, .65, .54, '#cc9d60', 0, .32, 0);
  box(g, .14, .66, .55, '#fff0c3', 0, .33, .01);
  const tag = sign('POST OFFICE');
  tag.position.set(-.65, 3, -2.1); g.add(tag);
}

function buildMailbox(scene, mail) {
  const g = new Group();
  scene.add(g); g.position.set(mail.x, mail.y, mail.z);
  drum(g, .53, .65, .16, 12, '#d4bb92', 0, .06, 0);
  box(g, .18, 1.21, .18, '#edf0d8', 0, .66, 0);
  box(g, 1.12, .69, .84, '#d7594c', 0, 1.43, 0);
  const arch = drum(g, .42, .42, 1.13, 18, '#ef7563', 0, 1.77, 0);
  arch.rotation.z = Math.PI / 2;
  box(g, .027, .11, .41, '#5b394a', .563, 1.65, 0);
  box(g, .13, .41, .052, '#ffe97b', -.38, 1.78, .44);
  box(g, .43, .17, .052, '#ffe97b', -.25, 1.98, .44);
  const tag = sign('MAILBOX', '#92495a'); tag.position.set(0, 3, 0); g.add(tag);
}

function buildParaglider(rig) {
  const wing = new Group();
  rig.add(wing);
  const coords = [];
  const tones = [new Color('#da6256'), new Color('#f2a06b'), new Color('#f5d6a3')];
  const values = [];
  for (let i = 0; i < 8; i++) {
    const a = (i - 4) * .58, b = a + .58;
    const outline = x => [x, 2.63 - Math.abs(x) * .2, .48 + Math.abs(x) * .22];
    const tail = x => [x, 2.72 - Math.abs(x) * .21, -.53 + Math.abs(x) * .16];
    coords.push(...outline(a), ...tail(a), ...outline(b), ...tail(a), ...tail(b), ...outline(b));
    const tone = tones[i % 3];
    for (let j = 0; j < 6; j++)values.push(tone.r, tone.g, tone.b);
  }
  const cloth = new BufferGeometry();
  cloth.setAttribute('position', new Float32BufferAttribute(coords, 3));
  cloth.setAttribute('color', new Float32BufferAttribute(values, 3));
  cloth.computeVertexNormals();
  wing.add(new Mesh(cloth, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide })));
  for (const side of [-1, 1]) {
    const thread = box(wing, .018, 1.57, .018, '#eee2b6', side * .65, 1.85, .2);
    thread.rotation.z = -side * .54;
  }
  return wing;
}

export async function createScene(stage) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Fixed-angle view of the cloud islands');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0, 0);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  stage.prepend(canvas);
  const scene = new Scene();
  scene.fog = new Fog('#bad7df', 74, 146);
  const camera = new OrthographicCamera();
  const target = new Vector3();
  const main = new Group(); scene.add(main);
  scene.add(new HemisphereLight('#fff2d6', '#6d8398', 1.45));
  const sun = new DirectionalLight('#fff1c6', 2.1); sun.position.set(-15, 22, 11); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -38; sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 42; sun.shadow.camera.bottom = -42; sun.shadow.camera.far = 120; scene.add(sun);
  const rim = new DirectionalLight('#b9f4f1', .48); rim.position.set(17, 9, -18); scene.add(rim);

  const distant = new Group(); scene.add(distant);
  const rng = random(2219);
  const cloudShape = new SphereGeometry(1, 14, 8);
  const cloudMat = new MeshBasicMaterial({ color: '#fffff1', transparent: true, opacity: .52, depthWrite: false });
  const clouds = [];
  for (let i = 0; i < 18; i++) {
    const clump = new Group(); distant.add(clump);
    for (let j = 0; j < 3; j++) {
      const puff = new Mesh(cloudShape, cloudMat); clump.add(puff);
      puff.position.set(j * 2.15, Math.sin(j) * .6, j * .42);
      puff.scale.set(2.4 + .5 * rng(), .58 + .6 * rng(), 1.7);
    }
    clouds.push({ clump, x: rng() * 95, z: (rng() - .6) * 62, y: -10 - rng() * 13 });
  }
  const landmark = drum(distant, 6, 2, 6, 7, '#96b5d3', 33, -14, -33);
  landmark.rotation.y = .3;

  const rig = new Group(); scene.add(rig);
  const wing = buildParaglider(rig);
  const parcel = box(rig, .56, .69, .36, '#d88e52', 0, 1.08, -.37);
  box(rig, .095, .7, .37, '#ffebbb', 0, 1.08, -.37).name = 'strap';
  const shadow = new Mesh(new CircleGeometry(.55, 24), new MeshBasicMaterial({ color: '#153b49', transparent: true, opacity: .29, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

  const courier = new Group();
  rig.add(courier);
  box(courier, .52, .57, .34, '#457c6c', 0, .86, 0);
  mesh(courier, new SphereGeometry(.23, 24, 18), '#e6b289', 0, 1.34, 0).scale.set(.92, 1, .9);
  mesh(courier, new SphereGeometry(.255, 22, 14), '#3d302e', 0, 1.54, -.015).scale.set(1, .43, 1);
  for (const side of [-1, 1]) {
    const leg = mesh(courier, new CapsuleGeometry(.075, .25, 4, 10), '#354658', side * .14, .29, 0);
    leg.rotation.z = side * .035;
    const arm = mesh(courier, new CapsuleGeometry(.073, .29, 4, 10), '#568a77', side * .34, .86, 0);
    arm.rotation.z = side * -.12;
    mesh(courier, new SphereGeometry(.09, 14, 10), '#e6b289', side * .37, .61, .02);
  }
  let visibleCourier = courier;
  let mixer = new AnimationMixer(courier);
  const actions = {};
  void new GLTFLoader().loadAsync('/assets/courier.glb').then(model => {
    model.scene.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(model.scene);
    const height = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(height) || height < .1) return;
    const scale = 1.73 / height;
    model.scene.scale.multiplyScalar(scale);
    model.scene.position.y -= bounds.min.y * scale;
    model.scene.rotation.y = Math.PI;
    rig.add(model.scene);
    courier.visible = false;
    visibleCourier = model.scene;
    mixer = new AnimationMixer(model.scene);
    for (const clip of model.animations) actions[clip.name.toLowerCase()] = mixer.clipAction(clip);
  }).catch(() => { });
  let activeAction, activeRoute, liftMesh, droneMeshes = [], lastRound = -1, lastX = 0;
  const windFlags = new Group(); scene.add(windFlags);
  drum(windFlags, .024, .042, 2.8, 7, '#f4e0b5', 0, 1.4, 0);
  const pennant = cone(windFlags, .35, 1.32, 12, '#e46e5e', 0, 2.61, 0);
  pennant.rotation.z = -Math.PI / 2; pennant.scale.x = .63;
  const cursor = new Group(); scene.add(cursor);
  const beacon = cone(cursor, .46, .81, 4, '#ffc869', 0, 0, 0);
  beacon.rotation.z = Math.PI;
  const badge = document.getElementById('objective-marker');
  const aimPoint = new Vector3();

  function size() {
    const { width, height } = stage.getBoundingClientRect();
    if (!width || !height) return;
    const vertical = width < height ? 17.2 : 14.4;
    const horizontal = vertical * width / height;
    camera.left = -horizontal / 2; camera.right = horizontal / 2;
    camera.top = vertical / 2; camera.bottom = -vertical / 2; camera.near = .1; camera.far = 160;
    camera.updateProjectionMatrix(); renderer.setSize(width, height, false);
  }
  new ResizeObserver(size).observe(stage); size();

  function layOut(route, seed, round) {
    main.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material?.isSpriteMaterial || o.material?.vertexColors) {
        o.material.map?.dispose(); o.material.dispose();
      }
    });
    main.clear();
    const art = random(seed ^ (round * 911));
    route.platforms.forEach((p, i) => island(main, p, art, i));
    buildDepot(main, route.depot); buildMailbox(main, route.mail);
    liftMesh = null;
    if (route.lift) {
      const l = route.lift;
      liftMesh = new Group(); main.add(liftMesh);
      drum(liftMesh, l.r, l.r * .94, .36, 12, '#cc8a5a', 0, -.17, 0);
      drum(liftMesh, l.r * .82, l.r * .54, .45, 8, '#5b7890', 0, -.51, 0);
      for (const x of [-.87, .87]) box(liftMesh, .14, .55, .14, '#f1c582', x, .26, -.93);
    }
    droneMeshes = route.drones.map(() => {
      const bot = new Group(); main.add(bot);
      drum(bot, .58, .7, .31, 10, '#b76263', 0, 0, 0);
      box(bot, .32, .19, .17, '#fbe47f', 0, .04, .58);
      const blades = box(bot, 1.5, .044, .15, '#35485f', 0, .26, 0);
      blades.name = 'blades';
      return bot;
    });
    windFlags.position.set(route.depot.x - 2.5, route.depot.y, route.depot.z - 1.55);
    activeRoute = route;
  }

  function draw(player, route, elapsed, dt, playing) {
    if (route !== activeRoute) layOut(route, player.seed, player.round);
    const jumped = Math.abs(player.x - lastX) > 5.5 || player.round !== lastRound;
    lastX = player.x; lastRound = player.round;
    const ease = jumped ? 1 : 1 - Math.exp(-Math.max(dt, .001) * 15);
    rig.position.lerp(aimPoint.set(player.x, player.y, player.z), ease);
    rig.rotation.y += Math.atan2(Math.sin(player.facing - rig.rotation.y), Math.cos(player.facing - rig.rotation.y)) * Math.min(1, dt * 14);
    wing.visible = player.gliding;
    parcel.visible = rig.getObjectByName('strap').visible = player.carrying;
    visibleCourier.visible = !player.impact || Math.floor(elapsed * 12) % 2 === 0;
    const clip = actions[!player.grounded ? 'jump' : Math.hypot(player.vx, player.vz) > .55 ? 'run' : 'idle'];
    if (clip && clip !== activeAction) {
      activeAction?.fadeOut(.12);
      clip.reset().fadeIn(.12).play(); activeAction = clip;
    }
    mixer.update(dt);

    const lift = liftAt(route.lift, player.step - player.routeStart);
    if (liftMesh) liftMesh.position.set(lift.x, lift.y, lift.z);
    const under = [...route.platforms, ...(lift ? [lift] : [])].filter(s => s.y <= player.y + .09 && Math.hypot(s.x - player.x, s.z - player.z) < s.r).sort((a, b) => b.y - a.y)[0];
    shadow.visible = Boolean(under);
    if (under) { shadow.position.set(player.x, under.y + .034, player.z); shadow.scale.setScalar(Math.max(.34, 1 - (player.y - under.y) * .17)); }
    for (const [i, bot] of droneMeshes.entries()) {
      const p = droneAt(route.drones[i], player.step - player.routeStart);
      bot.position.set(p.x, p.y, p.z); bot.getObjectByName('blades').rotation.y = elapsed * 12;
    }
    const gust = Math.hypot(player.windX, player.windZ);
    if (gust > .05) windFlags.rotation.y = Math.atan2(-player.windZ, player.windX);
    pennant.position.x = .46 + Math.sin(elapsed * 8) * .025;
    pennant.rotation.z = -1.18 - gust * .24 + Math.sin(elapsed * 12) * .06;
    const direction = goalFor(player, route);
    const wish = playing ? Math.min(stage.clientWidth < stage.clientHeight ? 2.1 : 4, Math.max(0, direction.x - player.x) * .41) : 3;
    aimPoint.set(player.x + wish, Math.max(-1, player.y) * .7 + .18, player.z - .53);
    target.lerp(aimPoint, jumped ? 1 : 1 - Math.exp(-Math.max(.001, dt) * 5));
    camera.position.set(target.x, target.y + 18, target.z + 23);
    camera.lookAt(target);
    camera.updateMatrixWorld();

    clouds.forEach(({ clump, x, y, z }) => {
      clump.position.set(target.x * .23 + (((x - elapsed * .65) % 85 + 85) % 85) - 39, y, z);
    });
    cursor.visible = playing;
    cursor.position.set(direction.x, direction.y + 3.5 + Math.sin(elapsed * 4) * .18, direction.z);
    badge.hidden = !playing;
    if (playing) {
      aimPoint.copy(cursor.position).project(camera);
      const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
      const edge = Math.min(33, 66 * 100 / Math.max(1, stage.clientWidth));
      const screenX = clamp((aimPoint.x * .5 + .5) * 100, edge, 100 - edge);
      const screenY = clamp((.5 - aimPoint.y * .5) * 100, 17, 77);
      badge.style.left = screenX + '%'; badge.style.top = screenY + '%';
      const caption = actionFor(player, route) === 'deliver' ? 'Post parcel' : !player.carrying ? 'Pick up parcel' : direction === route.mail ? 'Mailbox' : 'Next island';
      const text = (aimPoint.x > 1.05 ? '→ ' : aimPoint.x < -1.05 ? '← ' : '') + caption;
      if (badge.textContent !== text) badge.textContent = text;
    }
    renderer.render(scene, camera);
  }

  return { draw };
}
