// Boot, render loop, garage / drive modes.
import { THREE, G, Q, TX, setQuality, ease, load, save, expect, progress, loadTex, setAniso, fetchBuf, clamp, damp, lerp, smooth, texFile, loadGLB } from './core.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { MANIFEST } from './manifest.js';
import { Post } from './post.js';
import { Sky, TIMES, DAY } from './sky.js';
import { Garage } from './garage.js';
import { Car, loadCars } from './car.js';
import { DEFAULT, PACKS } from './catalog.js';
import { loadWorld } from './world.js';
import { SunLightShadow } from './sunshadow.js';
import { Arms, loadArms } from './hands.js';
import { LiveEnv } from './env.js';
import { Intro } from './intro.js';
import { Drive, SPOTS } from './drive.js';
import { Input } from './input.js';
import { Engine } from './sim/engine.js';
import { CARS } from './sim/specs.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { desk, link } from './desktop.js';
import { Pace, GpuClock, ladder, refresh } from './pace.js';

const params = new URLSearchParams(location.search), TEST = params.has('test'); const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, alpha: false, stencil: false });
renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false; setAniso(renderer.capabilities.getMaxAnisotropy());
// First visit: pick a tier from the graphics chip. The player's own choice always wins afterwards.
const gpuName = (() => { try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { return ''; } })();
const guess = () => matchMedia('(pointer:coarse)').matches ? 'low' : /RTX|RX (6[6-9]|7|9)\d\d|Apple M\d+ (Pro|Max|Ultra)|Radeon Pro W/i.test(gpuName) ? 'ultra' : /Intel.*(UHD|HD Graphics|Iris)|SwiftShader|llvmpipe|Mali|Adreno/i.test(gpuName) ? 'medium' : 'high';
setQuality(params.get('q') || load('quality2', guess()));
if (!TEST) renderer.debug.checkShaderErrors = false;
export const app = window.app = { renderer, THREE, Q, G, TX, mode: 'load', ready: false, paused: false, TIMES, SPOTS, PACKS };
const scene = app.scene = new THREE.Scene(), camera = app.camera = new THREE.PerspectiveCamera(38, 1, .06, 16000), post = app.post = new Post(renderer), sky = app.sky = new Sky(); scene.add(sky.dome);
const sun = app.sun = new SunLight(0xffffff, 1); sun.shadow = new SunLightShadow(); scene.add(sun); const input = app.input = new Input(), audio = app.audio = new Audio(), V3 = THREE.Vector3;
export const GP = new V3(1976, 0, -834); // villa terrace 260 m above the harbour
app.cfg = { rs6: { ...DEFAULT.rs6, ...load('cfg.rs6', {}) }, svj: { ...DEFAULT.svj, ...load('cfg.svj', {}) } }; app.pilot = load('pilot', { outfit: 'noir', skin: 'clair', watch: true }); app.time = params.get('t') || load('time', 'gold'); if (!TIMES[app.time] && app.time !== 'cycle') app.time = 'gold'; app.wet = 0;

async function boot(hot) {
  expect(MANIFEST); progress.cb = (k) => ui.loading(k); const ui = app.ui = new UI(app); app.intro = new Intro(app);
  const t = (n, f, o) => loadTex(`assets/tex/${f}.webp`, o).then((x) => { TX[n] = x; }), pbr = (n, f) => Promise.all([['_d', 'diff', { srgb: true }], ['_n', 'nor'], ['_r', 'rough']].map(([k, m, o]) => loadTex(texFile(f, m), o).then((x) => { TX[n + k] = x; }))); let kit;
  const world = loadWorld(renderer, (s) => ui.loading(null, s), GP); // starts its downloads right away
  await Promise.all([t('leatherN', 'leather_white_nor'), t('leatherR', 'leather_white_rough'), t('tyre', 'tyre'), t('fabric', 'fabric_pattern_05_nor').then(() => TX.fabric.repeat.set(7, 7)), pbr('wood', 'wood_floor_deck'), pbr('oak', 'oak_veneer_01'), loadGLB('assets/models/garage.glb').then((g) => { kit = g; }), pbr('floor', 'concrete_floor_worn_001'), Promise.all([t('svjInt', 'svj_interior', { srgb: true, flipY: false, max: Q.out > 8 ? 4096 : 2048 }), t('svjEng', 'svj_engine', { srgb: true, flipY: false, max: 2048 })]).then(loadCars), loadArms(), audio.preload(), document.fonts?.load('600 30px "Barlow Semi Condensed"').catch((e) => console.warn('Font not ready', e))]);
  const w = app.world = await world; scene.add(w.group); ui.loading(1, 'Garage');
  await sky.set(app.time === 'cycle' ? 'gold' : app.time, renderer, scene, sun, app.wet); sun.castShadow = true; sun.shadow.camera.far = 220; sun.shadow.normalBias = .04; sun.shadow.bias = -.0004; sun.shadow.mapSize.setScalar(Q.shadow);
  GP.y = garageHeight(w.terrain); const garage = app.garage = new Garage(kit); garage.group.position.copy(GP); garage.key.target.updateMatrixWorld(); scene.add(garage.group); garage.group.updateMatrixWorld(true);
  app.cars = { rs6: new Car('rs6'), svj: new Car('svj') }; app.arms = new Arms(); app.arms.makeWatch(); app.arms.makeSleeves(); app.live = new LiveEnv(renderer, scene, sky.pmrem, sky); app.drive = new Drive(app); app.live.mark(w.group, sky.dome, [sun]); app.live.mark(app.drive.group, sky.dome, [sun, app.drive.spot]); /* the same lights in every view, or three.js changes programs between the reflections and the road at each picture */ garage.group.traverse((o) => { if (o.isMesh && o !== garage.floor) o.layers.enable(1); }); for (const k in app.cars) app.cars[k].cluster.route = app.drive.route; for (const k in app.cars) splitMats(app.cars[k]);
  app.setPilot(app.pilot); app.setCar(hot?.car || params.get('car') || load('car', 'rs6'), true); lamps(); bakeRoom(); resize(); enterGarage(); ui.loading(1, 'Moteur graphique'); await new Promise((r) => setTimeout(r, 30));
  if (!TEST) await app.warm();
  link(app).catch((e) => console.warn('Desktop application not answering', e)); app.ready = true; ui.ready(); last = performance.now(); if (!TEST) requestAnimationFrame(loop);
}
function garageHeight(T) { let m = -1e9; for (let x = -10; x <= 14; x += 2) for (let z = -8; z <= 14; z += 2) m = Math.max(m, T.h(GP.x + x, GP.z + z)); return m + .35; }
// Interior surfaces receive less ambient light because the live reflections do not know about the roof.
const INT = ['seat', 'dash', 'dash2', 'wheel', 'plastic', 'gloss', 'head', 'belt', 'ichrome', 'trim', 'carpet', 'panel', 'seatM', 'dashM', 'wheelM', 'screen', 'print', 'printr', 'amb', 'metalp', 'stitch', 'perf', 'icrest', 'ibadge'];
function splitMats(car) { car.intMats = INT.map((k) => car.mats[k]).filter(Boolean); for (const m of car.intMats) { const u = m.userData.u; if (u?.uIn) u.uIn.value = 1; } const s = new Set(car.intMats); car.extMats = [...new Set(Object.values(car.mats))].filter((m) => m && m.isMeshStandardMaterial && !s.has(m)); }
function envFor(tex, kExt, kInt, kArm) { const kI = app.mode === 'drive' ? kInt * (1 + G.uNight.value * .5 + 8.5 * Math.max(0, G.uNight.value * 5 - 4)) : kInt; /* cabin contour lighting keeps wheel and hands readable at night */ const f = (m, k) => { if (m.envMap !== tex) { if (!m.envMap) m.needsUpdate = true; m.envMap = tex; } m.envMapIntensity = k; }; for (const c of Object.values(app.cars)) { c.extMats.forEach((m) => f(m, kExt)); c.intMats.forEach((m) => f(m, kI)); } for (const m of [app.arms.mat, app.arms.cloth, ...app.arms.wmats]) f(m, kI / kInt * kArm); }
const cubeRT = new THREE.WebGLCubeRenderTarget(Q.cube >= 256 ? 1024 : 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cubeCam = new THREE.CubeCamera(.3, 8000, cubeRT);
function bakeRoom() { const vis = [app.car.root.visible, app.world.group.visible, app.garage.group.visible]; app.car.root.visible = false; app.world.group.visible = true; app.garage.group.visible = true; app.garage.fu.uRefK.value = 0; const n = G.uNight.value; app.garage.setEnv(sky.env.texture, lerp(.5, .12, n)); cubeCam.position.copy(GP).add(new V3(0, 1, 0)); const f = new THREE.PerspectiveCamera(170, 1, 1, 9000); f.position.copy(cubeCam.position); app.world.terrain.update(f, .5); for (let bounce = 0; bounce < 2; bounce++) { renderer.shadowMap.needsUpdate = true; cubeCam.update(renderer, scene); app.roomEnv = sky.pmrem.fromCubemap(cubeRT.texture, app.roomEnv || null); app.garage.setEnv(app.roomEnv.texture, .8); } [app.car.root.visible, app.world.group.visible, app.garage.group.visible] = vis; }
function lamps() { const n = G.uNight.value; const b = app.world.lamps.userData.bulb; b.color.setRGB(22 * n, 14 * n, 7 * n); }
app.fx = { mblur: 1, dof: 1, grain: 0, lens: 1, ...load('fx2', {}) }; Object.assign(post.opt, app.fx); app.setFx = (k, v) => { app.fx[k] = v ? 1 : 0; post.opt[k] = app.fx[k]; save('fx2', app.fx); };
app.setPilot = (p) => { app.pilot = { ...app.pilot, ...p }; save('pilot', app.pilot); app.arms.setOutfit(app.pilot.outfit, app.pilot.skin); app.arms.watch.visible = app.pilot.watch; };
app.setCar = (id, quiet) => { if (app.car) { if (app.car.type === id && !quiet) return; scene.remove(app.car.root); } const c = app.car = app.cars[id]; app.carId = id; save('car', id); c.root.position.copy(GP); c.root.rotation.set(0, 0, 0); c.apply(app.cfg[id]); scene.add(c.root); c.setSteer(0); c.updateLights(G.uNight.value); c.root.updateMatrixWorld(true); app.arms.attach(c); app.arms.update(.016, 0); contact(); audio.setCar(id, app.cfg[id].pack, app.cfg[id].exh); makeEngine(); if (!quiet) app.ui.sync(); snapCam = true; };
/** The engine of the car on show: the same simulation as on the road. A new preparation keeps the engine turning. */
function makeEngine(old) { const P = app.car.power, e = new Engine(CARS[app.carId].engine, P, P.id === 'gintani'); if (old?.live) { e.state = old.state; e.w = old.w; e.idleI = 20; } wake(e); }
function wake(e) { e.ignition(true); e.ev.length = 0; app.eng = e; app.engT = 0; app.pops = 0; audio.setEngine(e); }
function contact() { app.garage.bakeContact(renderer, app.car, post); app.car.root.updateMatrixWorld(true); app.garage.placeContact(app.car.root); app.drive.fx.cu.t.value = app.garage.conTex; }
app.setCfg = (k, v) => { const c = app.cfg[app.carId]; if (k === 'paint') { c.custom = null; c.finish = null; } c[k] = v; save('cfg.' + app.carId, c); app.car.apply(c); if (/pack|height|rim$/.test(k)) contact(); if (k === 'pack') { audio.setCar(app.carId, c.pack, c.exh); makeEngine(app.eng); } };
app.resetCfg = () => { app.cfg[app.carId] = { ...DEFAULT[app.carId] }; save('cfg.' + app.carId, app.cfg[app.carId]); app.car.apply(app.cfg[app.carId]); contact(); };
app.setTime = async (id) => { const on = id === 'cycle', going = on && app.time === 'cycle' && sky.day !== null; if (on && !going) app.dayT = Math.max(0, DAY.findIndex((d) => d[0] === sky.id)) + .1; app.time = id; save('time', id); if (!going || !sky.pass(app.dayT, renderer, scene, sun, app.wet, true)) await sky.set(on ? sky.id : id, renderer, scene, sun, app.wet); lamps(); if (app.mode === 'drive') { bakeRoomLater = true; app.live.setup(Q.cube || 64); liveAll(); app.drive.v.wet = app.wet ? 1 : 0; } else { bakeRoom(); envFor(app.roomEnv.texture, .74, 1.35, 1.1); app.car.updateLights(G.uNight.value); } };
/** The hours go by while driving: about ten minutes for a full day. Light and shadows move every frame, the ambient light is baked again every second or so. */
let bakeT = 0; function dayStep(dt) { if (app.time !== 'cycle') return; app.dayT = (app.dayT || 0) + dt / 75; bakeT += dt; const k0 = app.dayT % 1, bake = k0 > .30 && bakeT > 1.1; if (k0 < .30 && sky.day !== null && k0 > .02) return; if (sky.pass(app.dayT, renderer, scene, sun, app.wet, bake)) { if (bake) bakeT = 0; lamps(); } }
app.setWet = (w) => { app.wet = w ? 1 : 0; return app.setTime(app.time); };
app.setQuality = (id) => { const ortho = Q.ortho, hd = Q.hd; setQuality(id); eased = 0; shadows(); resize(true); if (app.mode === 'drive') { app.live.setup(Q.cube || 64); liveAll(); } if (ortho !== Q.ortho || hd !== Q.hd) app.ui.toast('Modèles et textures de ce niveau chargés à la prochaine ouverture'); };
/** Prepares every shader program before the picture shows. They depend on the target they draw into, so it has to be the one of the frame. */
app.warm = async () => { const was = renderer.getRenderTarget(); if (app.mode === 'drive') app.car.sideMode(true, camera.position); /* the mirror glass of the cabin too; the next frame puts back what the view needs */ let p = null; try { renderer.setRenderTarget(post.rt); p = renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(was); } await p.catch((e) => console.warn('Shader precompilation skipped, first frame will compile', e)); };
let bakeRoomLater = false, snapCam = true, last = 0;
function liveAll() { const p = app.car.root.position; const v = app.car.root.visible; app.car.root.visible = false; let tex = app.live.step(p.x, p.y + 1.0, p.z, app.world.terrain, true); app.car.root.visible = v; if (tex) envFor(tex, 1, app.carId === 'svj' ? 1.5 : 1.6, app.carId === 'svj' ? 1.3 : .95); }
function enterGarage() { app.mode = 'garage'; resize(); app.garage.group.visible = true; app.garage.door(0); app.drive.group.visible = false; const c = app.car; c.root.position.copy(GP); c.root.rotation.set(0, 0, 0); c.root.updateMatrixWorld(true); app.garage.placeContact(c.root); app.arms.update(.016, 0); if (bakeRoomLater) { bakeRoomLater = false; bakeRoom(); } envFor(app.roomEnv.texture, .74, 1.35, 1.1); c.updateLights(G.uNight.value); makeEngine(app.drive.v.engine?.running ? app.drive.v.engine : null); snapCam = true; const cam = camera; cam.position.copy(GP).add(new V3(4, 1.5, 6)); cam.updateMatrixWorld(true); app.world.veg.update(cam.position, true); app.world.boats.userData.update(cam.position); G.uCarPos.value.set(0, -1e4, 0); }
/** film: the car is already rolling, `back` metres before the start point, filmed by the given shots. */
app.toDrive = async (spotId, film) => { if (app.mode !== 'garage') return; const sp = SPOTS.find((s) => s.id === spotId) || SPOTS[0]; app.spot = sp.id; save('spot', sp.id); if (!film) app.ui.busy(true); await audio.start().catch((e) => console.warn('Audio could not start', e)); await app.ui.fade(1); app.mode = 'drive'; resize(); app.paused = false; app.garage.group.visible = false; app.garage.door(0); app.drive.begin(app.car, sp.s + (film ? (sp.f - film.back) * (sp.d || 1) : 0), sp.d || 1, app.eng.running || film ? app.eng : null); if (film) app.drive.play(film); app.live.setup(Q.cube || 64); app.world.veg.update(camera.position, true); app.world.boats.userData.update(camera.position); liveAll(); app.ui.setMode('drive'); if (!TEST) await app.warm(); post.first = true; last = performance.now(); app.ui.busy(false); film?.go(); await app.ui.fade(0); };
app.leave = (spotId) => app.intro.leave(spotId || app.spot || load('spot', 'port'));
app.toGarage = async () => { if (app.mode !== 'drive') return; await app.ui.fade(1); app.drive.end(); app.paused = false; enterGarage(); app.ui.setMode('garage'); post.first = true; await app.ui.fade(0); };
app.jump = async (id) => { const sp = SPOTS.find((s) => s.id === id); await app.ui.fade(1); app.spot = id; app.drive.move(sp.s, sp.d || 1); app.world.veg.update(camera.position, true); app.world.boats.userData.update(camera.position); liveAll(); app.paused = false; app.ui.setMode('drive'); await app.ui.fade(0); };

// ---------------------------------------------------------------- garage camera
export const VIEWS = {
  front: { az: .62, el: .13, d: 6.6, t: [0, .55, .2], fov: 38 }, side: { az: 1.571, el: .10, d: 6.9, t: [0, .55, 0], fov: 38 }, rear: { az: 2.52, el: .15, d: 6.6, t: [0, .6, -.2], fov: 38 }, exh: { az: 2.95, el: .05, d: 3.9, t: [0, .5, -2.0], fov: 36 }, wheel: { az: 1.18, el: .06, d: 2.3, t: [.98, .37, 'fz'], fov: 34 }, nose: { az: .28, el: .10, d: 4.6, t: [0, .5, 1.9], fov: 36 }, roof: { az: .9, el: .62, d: 6.0, t: [0, .7, 0], fov: 36 },
  cockpit: { in: 1, p: 'eye', yaw: 0, pit: -.12, fov: 66 }, seats: { in: 1, p: 'seat', yaw: 2.72, pit: -.34, fov: 68 }, hands: { in: 1, p: 'eye', yaw: .10, pit: -.33, fov: 52 },
};
app.view = 'front'; const cam = { az: .62, el: .13, d: 6.6, t: new V3(), yaw: 0, pit: 0, idle: 0, inn: 0, fov: 38, p: new V3() }, goal = { az: .62, el: .13, d: 6.6, t: new V3(), yaw: 0, pit: 0, fov: 38, p: new V3() };
app.setView = (id) => { const v = VIEWS[id]; if (!v) return; const was = VIEWS[app.view]; app.view = id; const c = app.car, s = c.spec; if (v.in) { goal.p.set(...(v.p === 'eye' ? s.eye : [s.eye[0] - .36, s.eye[1] - .10, s.eye[2] + .52])); goal.yaw = v.yaw; goal.pit = v.pit; } else { let a = v.az; while (a - cam.az > Math.PI) a -= Math.PI * 2; while (a - cam.az < -Math.PI) a += Math.PI * 2; goal.az = a; goal.el = v.el; goal.d = v.d * (innerWidth < innerHeight ? 1.5 : 1); goal.t.set(v.t[0], v.t[1], v.t[2] === 'fz' ? s.f.z : v.t[2]); } goal.fov = v.fov; cam.idle = 0; mirDirty = true; if (!!was?.in !== !!v.in) { snapCam = true; app.ui?.cut(); } };
app.orbit = (dx, dy) => { cam.idle = 0; if (VIEWS[app.view].in) { goal.yaw += dx * .0032; goal.pit = clamp(goal.pit + dy * .003, -1.2, .7); } else { goal.az -= dx * .006; goal.el = clamp(goal.el + dy * .004, .015, .95); } }; app.zoom = (k) => { cam.idle = 0; if (VIEWS[app.view].in) goal.fov = clamp(goal.fov * k, 28, 80); else goal.d = clamp(goal.d * k, 1.7, 8.2); };
function garageCam(dt) {
  const v = VIEWS[app.view], k = snapCam ? 1e3 : 3.6; cam.idle += dt; if (input.lookX || input.lookY) app.orbit(-input.lookX * dt * 520, input.lookY * dt * 380); if (!v.in && cam.idle > 9 && !app.still) goal.az += dt * .045; for (const q of ['az', 'el', 'd', 'yaw', 'pit', 'fov']) cam[q] = damp(cam[q], goal[q], k, dt || .016); cam.t.lerp(goal.t, snapCam ? 1 : 1 - Math.exp(-k * dt)); cam.p.lerp(goal.p, snapCam ? 1 : 1 - Math.exp(-k * dt)); const p = camera.position; camera.up.set(0, 1, 0);
  if (v.in) { p.copy(cam.p).add(GP); camera.lookAt(p.x + Math.sin(cam.yaw) * Math.cos(cam.pit), p.y + Math.sin(cam.pit), p.z + Math.cos(cam.yaw) * Math.cos(cam.pit)); camera.near = .05; post.fx.dof = 0; }
  else { const sx = Math.sin(cam.az) * Math.cos(cam.el), sz = Math.cos(cam.az) * Math.cos(cam.el); let d = cam.d; const bx = 7.9, bz = 6.0; const lim = (o, s, b) => s > 1e-4 ? (b - o) / s : s < -1e-4 ? (-b - o) / s : 99; d = Math.min(d, lim(cam.t.x, sx, bx), lim(cam.t.z, sz, bz)); p.set(cam.t.x + sx * d, clamp(cam.t.y + Math.sin(cam.el) * d, .22, 3.35), cam.t.z + sz * d).add(GP); camera.lookAt(cam.t.x + GP.x, cam.t.y + GP.y, cam.t.z + GP.z); camera.near = .1; post.fx.dof = app.view === 'wheel' || app.view === 'exh' ? .022 : .009; post.fx.focus = Math.max(.6, d - (d < 3 ? .1 : app.view === 'exh' ? .45 : 1.1)); }
  const pan = app.ui?.shift || [0, 0]; camera.setViewOffset(innerWidth, innerHeight, pan[0], pan[1], innerWidth, innerHeight); camera.fov = innerWidth < innerHeight && !v.in ? Math.min(74, cam.fov * 1.6) : cam.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); snapCam = false; const n = G.uNight.value; post.exposure = lerp(.78, .95, n); post.fx.blur = 0;
  if (app.intro.room && app.intro.lens(camera, post.fx)) { post.first = true; snapCam = true; }
  const e = app.eng, t = app.intro.room ? app.intro.gas : input.throttle, H = 1 / 240; app.engT = Math.min(app.engT + dt, .1); while (app.engT >= H) { e.step(H, t * .55, 0); app.engT -= H; } // out of gear the control unit keeps torque low
  for (const n of e.ev) { audio.event(n); if (n === 'running' || n === 'stop') app.ui.sync(); if (n === 'dark') app.redark = .6; } e.ev.length = 0; if (app.redark > 0 && (app.redark -= dt) <= 0) wake(e); const red = e.S.red; if (e.pt > .4 && t < .15 && e.rpm > red * .45) app.pops = 1; e.pt = t; if (app.pops > 0) { app.pops -= dt; if (e.running && e.rpm > red * .35 && Math.random() < dt * 11) audio.pop(.7); }
  audio.update(dt, { v: null, eng: e, inside: !!v.in, open: false, near: false, cam: camera, car: app.car.root, exh: app.car.exhPos || app.car.spec.exh, cut: snapCam, slip: 0, tunnel: false, garage: true, wall: .8, rough: 0, scrape: 0, wet: false, sea: 0 });
  app.car.cluster.update(dt, { state: e.state === 'ignition' ? 'accessory' : e.state, rpm: e.rpm, speed: 0, gear: app.carId === 'rs6' ? 'P' : 'N', sel: app.carId === 'rs6' ? 'P' : 'N', epb: true, auto: true, redline: red, mode: app.carId === 'rs6' ? 'Auto' : 'Strada', modeId: app.carId === 'rs6' ? 'auto' : 'strada', esc: 'on', launch: 'off', time: sky.T.clock, odo: 0, x: GP.x, z: GP.z, yaw: 0, street: 'Garage', power: Math.max(0, e.torque) * e.rpm / 7023, torque: Math.max(0, e.torque), boost: e.boost * 1.5, pmax: app.car.power.hp, tmax: app.car.power.nm }); if (e.running && t > .05) input.rumble(t * .15, t * .3);
}
app.engine = async () => { await audio.start().catch((e) => console.warn('Audio could not start', e)); const e = app.eng, on = e.state === 'running' || e.state === 'starting'; if (on) e.stop(); else e.start(); app.car.lights.low = on ? 0 : 1; app.car.updateLights(G.uNight.value); app.ui.sync(); };

// ---------------------------------------------------------------- frame
// Output always matches the physical pixels of the screen (tier ceiling: 4K). Only the internal size adapts to the GPU, see pace.js.
const pace = app.pace = new Pace(), clock = new GpuClock(renderer.getContext()); let paceKey = '', eased = 0, screenHz = 60, hz = 60; app.rate = load('rate', 0); app.hz = app.screenHz = 60;
const shadows = () => { sun.shadow.mapSize.setScalar(Q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; };
/** free: pictures are not tied to the screen, so its rate says nothing. */
let free = false; const setScreen = app.setScreen = (v, f = free) => { screenHz = v; free = f; app.setRate(app.rate, true); };
/** Pictures per second to aim at, 0: as many as the screen shows. */
app.setRate = (v, quiet) => { app.rate = +v || 0; if (!quiet) save('rate', app.rate); hz = app.hz = app.rate ? Math.min(app.rate, screenHz) : screenHz; app.screenHz = screenHz; if (app.mode !== 'load') resize(); };
if (!TEST) { const gaps = []; let was = 0; const see = (t) => { if (was) gaps.push(t - was); was = t; if (gaps.length < 30) requestAnimationFrame(see); else setScreen(refresh(gaps)); }; if (!desk) requestAnimationFrame(see); }
function resize(force) {
  const w = innerWidth, h = innerHeight, dpr = devicePixelRatio || 1, o = Math.min(dpr, Math.sqrt(Q.out * 1e6 / (w * h))), W = Math.max(2, Math.round(w * o)), H = Math.max(2, Math.round(h * o));
  const key = `${app.mode === 'drive' ? 'road' : 'garage'} ${Q.id} ${W}x${H} ${hz}`; if (key !== paceKey) { paceKey = key; pace.use(Q.fixed ? [[Q.pix, 0]] : ladder(Q.pix, W * H / 1e6, hz >= 100), hz, load('pace', {})[key]); }
  const [P, e] = pace.step; if (e !== eased) { const s = Q.shadow; ease(e); eased = e; if (Q.shadow !== s) shadows(); } const k = Math.min(1, Math.sqrt(P * 1e6 / (W * H))), iw = Math.round(W * k), ih = Math.round(H * k);
  if (force || canvas.width !== W || canvas.height !== H) { renderer.setPixelRatio(1); renderer.setSize(W, H, false); post.first = true; } post.setSize(W, H, iw, ih); app.res = { W, H, iw, ih };
  camera.aspect = w / h; camera.updateProjectionMatrix(); app.ui?.layout();
}
addEventListener('resize', () => resize());
let aux = 0, auxT = 0, mirDirty = true;
/** Door mirrors on the frames where the interior mirror rests, and only the ones in the picture. */
const mp = new THREE.Vector3();
function sides(car, w) { const hi = Q.cube >= 128 && Q.id !== 'medium', turn = hi ? (aux & 1 ? -1 : (aux >> 1) % 3 === 2 ? 1 : 0) : (aux & 3) === 0 ? 0 : (aux & 7) === 2 ? 1 : -1; if (turn < 0) return; mp.copy(car.sides[turn].c).applyMatrix4(car.body.matrixWorld).project(camera); if (mp.z > 1 || Math.abs(mp.x) > 1.12 || Math.abs(mp.y) > 1.12) return; app.arms.root.visible = false; car.sideMesh.visible = false; app.live.side(car, turn, w.terrain); car.sideMesh.visible = true; app.arms.root.visible = true; }
export function frame(dt) {
  const real = dt; input.simple = app.mode === 'drive' && app.drive.easy && app.drive.rig.id !== 'free'; input.poll(dt, app.mode === 'drive' && !app.paused ? app.drive.v.speed : 0); app.ui.input(input, dt); dt = app.intro.step(dt, input); G.uTime.value += dt; G.uFrame.value = (G.uFrame.value + 1) % 64; const w = app.world, drv = app.mode === 'drive';
  if (drv) { if (camera.view) { camera.clearViewOffset(); } if (!app.paused) { app.drive.update(dt, input); if (!app.drive.rig.frozen) dayStep(dt); if (app.drive.rig.cutNow) post.first = true; } } else garageCam(dt);
  if (app.blind) { app.ui.hud(dt); return; } // tests: run the car without drawing
  sun.intensity = sky.si * (drv ? 1 : .27); const p = camera.position; G.uCam.value.copy(p); w.sea.position.set(p.x, 0, p.z); w.sea.updateMatrix(); sky.dome.position.copy(p); w.veg.update(p); if (drv) w.city.update(p); auxT += real; const turn = auxT > 1 / 66; if (turn) { auxT = Math.min(auxT - 1 / 66, 1 / 66); aux++; } /* mirrors and reflections: one of them per picture, up to 66 times a second */ if (turn && (aux & 15) === 1) { w.boats.userData.update(p); w.lamps.userData.update(p); }
  renderer.info.reset(); const car = app.car; car.root.updateMatrixWorld(true); G.uCarInv.value.copy(car.body.matrixWorld).invert();
  car.sideMode(drv && app.drive.rig.inside && Q.cube > 0, p); car.seat(0); if (turn && drv && app.drive.rig.inside && Q.cube && car.sides && !app.paused) sides(car, w);
  if (turn && drv && !app.paused) { const c = car.root.position; if (app.drive.rig.inside && (aux & 1)) { app.arms.root.visible = false; car.root.visible = false; app.live.mirror(car, w.terrain); car.root.visible = true; app.arms.root.visible = true; } else if (Q.cube || (aux & 7) === 0) { car.root.visible = false; const t = app.live.step(c.x, c.y + 1.0, c.z, w.terrain, false); car.root.visible = true; void t; } }
  w.terrain.update(camera, drv ? 1 : .8);
  app.arms.root.visible = drv || app.view !== 'seats';
  if (!drv && VIEWS[app.view].in && (turn && (aux & 15) === 1 || mirDirty)) { mirDirty = false; app.arms.root.visible = car.root.visible = false; app.live.mirror(car, null); car.root.visible = true; app.arms.root.visible = app.view !== 'seats'; }
  if (!drv) { const wv = w.group.visible, off = w.group.children.filter((c) => c.visible && !/^(sea|terrain|ring)$/.test(c.name)); w.group.visible = !!Q.hd; /* high tiers mirror the sea and hills in the floor, never the city or trees */ for (const c of off) c.visible = false; app.garage.renderReflection(renderer, scene, camera, post.w, post.h); for (const c of off) c.visible = true; w.group.visible = wv; }
  renderer.shadowMap.needsUpdate = true; post.world = drv ? app.drive.lens() : null; post.fx.cut = drv ? app.drive.rig.cutNow : app.intro.room && snapCam; post.jitter(camera); car.seat(drv ? app.drive.rig.inside : VIEWS[app.view].in); renderer.setRenderTarget(post.rt); renderer.clear(); renderer.render(scene, camera); post.run(camera, Math.max(real, .002), G.uTime.value, drv ? app.drive.box : null); if (app.shoot) { app.shoot = false; snapshot(); } app.ui.hud(dt);
}
/** Saves the picture on screen, at the resolution of the screen, without the interface. */
app.photo = () => { app.shoot = true; };
function snapshot() { renderer.domElement.toBlob((b) => { if (!b) { app.ui.toast('Photo impossible dans ce navigateur'); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `corniche-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); app.lastPhoto = b.size; app.ui.toast('Photo enregistrée'); }, 'image/png'); }
let acc = 0, cnt = 0; app.fps = 60;
function loop(t) {
  requestAnimationFrame(loop); if (document.hidden) { last = t; pace.rest(); return; } if (hz < screenHz * .9 && t - last < 1000 / hz - 500 / screenHz) return; /* slower than the screen on purpose: one picture out of so many */
  const dt = (t - last) / 1000; last = t; if (dt <= 0) return; acc += dt; cnt++; if (acc > .5) { app.fps = cnt / acc; acc = 0; cnt = 0; app.ui.rate(); if (!free && app.fps > screenHz * 1.08) setScreen(refresh(Array(9).fill(1000 / app.fps))); }
  const on = app.auto !== false && !Q.fixed, a = performance.now(); if (on) clock.begin(); frame(Math.min(dt, .05)); if (!on) return; clock.end(); clock.read((ms) => pace.sample(ms));
  if (pace.tick(dt, performance.now() - a)) { const k = load('pace', {}); k[paceKey] = pace.i; save('pace', k); resize(); }
}
app.frame = frame; app.resize = resize; app.G = G; app.GP = GP; app.goal = goal; app.camS = cam;
const go = (d) => boot(d || {}).catch((e) => { console.error(e); document.title = 'ERR ' + e.message; app.ui?.fail(e); }); const H = window.claude?.hot; H?.snapshot?.(() => ({ car: app.carId, time: app.time })); if (H?.ready) H.ready(go); else go(H?.data);
void smooth;
