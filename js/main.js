// Boot, render loop, garage / drive modes.
import { THREE, G, Q, TX, shadowKinds, setQuality, ease, load, save, expect, stage, progress, loadTex, setAniso, release, breath, work, clamp, damp, lerp, smooth, texFile, loadGLB } from './core.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { MANIFEST } from './manifest.js';
import { Post } from './post.js';
import { Sky, TIMES, DAY } from './sky.js';
import { Garage } from './garage.js';
import { Car, loadCar } from './car.js';
import { DEFAULT, PACKS, READY } from './catalog.js';
import { Saves } from './saves.js';
import { fetchWorld, buildWorld } from './world.js';
import { SunLightShadow } from './sunshadow.js';
import { Arms, loadArms } from './hands.js';
import { LiveEnv, cubeTarget } from './env.js';
import { Intro } from './intro.js';
import { Advert } from './advert.js';
import { Bench } from './bench.js';
import { Drive, SPOTS } from './drive.js';
import { WEATHER } from './wet.js';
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
export const GP = new V3(1976, 258.59902, -834); // villa terrace above the harbour: 35 cm over the highest ground under the house, measured on the survey (tests/world.test.mjs)
app.saves = new Saves(load, save); app.cfg = {}; for (const k of ['rs6', 'svj']) { // the black cars are the starting point since this version: what the player had is kept under a name
    const old = load('cfg.' + k, null), first = !load('noir.' + k, false); if (first) { if (old) app.saves.add(k, 'Avant la mise à jour', { ...DEFAULT[k], ...old }); save('noir.' + k, true); save('cfg.' + k, { ...DEFAULT[k], ...READY[k][0].c }); } app.cfg[k] = { ...DEFAULT[k], ...load('cfg.' + k, READY[k][0].c) }; } app.pilot = load('pilot', { outfit: 'noir', skin: 'clair', watch: true }); app.time = params.get('t') || load('time', 'gold'); if (!TIMES[app.time] && app.time !== 'cycle') app.time = 'gold'; app.wet = 0;

// ---------------------------------------------------------------- start-up
// The garage opens with only what it shows: the room, one car, its light. The sound, Monaco and the other car follow while the player looks
// at the car, in slices short enough to keep the picture moving, and the driver links the shader programs beside the game.
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms)), picture = () => TEST || document.hidden ? pause() : new Promise((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
async function boot(hot) {
  expect(MANIFEST); stage(); progress.cb = (k) => ui.loading(k); const ui = app.ui = new UI(app); app.intro = new Intro(app); app.advert = new Advert(app); post.warm();
  const t = (n, f, o) => loadTex(`assets/tex/${f}.webp`, o).then((x) => { TX[n] = x; }), pbr = (n, f) => Promise.all([['_d', 'diff', { srgb: true }], ['_n', 'nor'], ['_r', 'rough']].map(([k, m, o]) => loadTex(texFile(f, m), o).then((x) => { TX[n + k] = x; }))); let kit;
  const first = [hot?.car, params.get('car'), load('car')].find((c) => CARS[c]) || 'rs6', hour = app.time === 'cycle' ? 'gold' : app.time;
  await Promise.all([t('leatherN', 'leather_white_nor'), t('leatherR', 'leather_white_rough'), t('tyre', 'tyre'), t('fabric', 'fabric_pattern_05_nor').then(() => TX.fabric.repeat.set(7, 7)), pbr('wood', 'wood_floor_deck'), pbr('oak', 'oak_veneer_01'), loadGLB('assets/models/garage.glb').then((g) => { kit = g; }), pbr('floor', 'concrete_floor_worn_001'), pbr('wall', 'concrete_wall_008'), loadCar(first), loadArms(), sky.load(hour), document.fonts?.load('600 30px "Barlow Semi Condensed"').catch((e) => console.warn('Font not ready', e))]);
  ui.loading(1, 'Garage'); await sky.set(hour, renderer, scene, sun, app.wet); sun.castShadow = true; sun.shadow.camera.far = 220; sun.shadow.normalBias = .04; sun.shadow.bias = -.0004; sun.shadow.mapSize.setScalar(Q.shadow);
  const garage = app.garage = new Garage(kit); garage.group.position.copy(GP); garage.key.target.updateMatrixWorld(); scene.add(garage.group); garage.group.updateMatrixWorld(true); app.arms = new Arms(); app.arms.makeWatch(); app.arms.makeSleeves(); shadowKinds(app.arms.root); shadowKinds(garage.group); app.live = new LiveEnv(renderer, scene, sky.pmrem, sky); sky.dome.layers.enable(1); sun.layers.enable(1); garage.group.traverse((o) => { if (o.isMesh && o !== garage.floor) o.layers.enable(1); });
  ready(first); app.setPilot(app.pilot); app.setCar(first, true); app.mode = 'garage'; resize(); ui.loading(1, 'Moteur graphique');
  const light = sky.light(renderer, cubeRT.width); garage.setEnv(light.texture); envFor(light.texture, .74, 1.35, 1.1); if (!TEST) await linked(programs(scene)); /* the light of the sky in the size of the room's own reflections: the same programs */ bakeRoom(); light.dispose(); enterGarage();
  link(app).catch((e) => console.warn('Desktop application not answering', e)); app.ready = true; app.readyAt = performance.now(); app.bench = new Bench(app); ui.ready(); last = performance.now(); if (!TEST) requestAnimationFrame(loop);
  progress.cb = null; stage(); app.all = app.monaco().then(rehearse).then(() => app.need(first === 'rs6' ? 'svj' : 'rs6')).then(() => { release(renderer); }); app.all.catch((e) => { console.error('The loading stopped', e); ui.toast('Chargement interrompu. Prendre la route réessaie.', 6000); });
}
/** Shader programs of a part of the scene, handed to the driver: compile() does not wait for them. They depend on the target they draw into, so it has to be the one of the frame. */
function programs(root, from = scene) { const was = renderer.getRenderTarget(), out = new Set(); renderer.setRenderTarget(post.rt); try { for (const m of renderer.compile(root, camera, from)) { const p = renderer.properties.get(m).currentProgram; if (p) out.add(p); } } finally { renderer.setRenderTarget(was); } return out; }
/** Waits until the driver has linked them, without blocking the page, then reads their inputs, which the first picture would otherwise do for all of them at once. */
async function linked(set) { for (const p of set) { while (p.program && !p.isReady()) await pause(8); if (p.program) { p.getUniforms(); p.getAttributes(); } await breath(); } }
/** The same for a large part, one kind of mesh at a time. as: how to set the scene meanwhile, for a view other than the current one. */
async function prepare(root, as = (f) => f()) { const seen = new Set(), list = [], out = new Set(); root.traverse((o) => { if (!(o.isMesh || o.isPoints || o.isLine)) return; const k = `${[].concat(o.material).map((m) => m?.id)}|${o.isInstancedMesh}|${o.isSkinnedMesh}|${o.receiveShadow}|${Object.keys(o.geometry.attributes)}`; if (!seen.has(k)) { seen.add(k); list.push(o); } }); for (const o of list) { for (const p of as(() => programs(o))) out.add(p); await breath(); } await linked(out); }
app.cars = {}; const asked = {}, built = {};
function ready(id) { if (app.cars[id]) return app.cars[id]; const c = new Car(id); splitMats(c); if (app.drive) c.cluster.route(app.drive.track); app.cars[id] = c; if (envNow) envFor(...envNow); return c; }
/** A car, read and built the first time it is asked for. */
app.need = (id) => asked[id] ||= loadCar(id).then(async () => { await breath(); const c = ready(id); if (c !== app.car && !TEST) { c.apply(app.cfg[id]); await prepare(c.root); await onTheRoad(c); } return c; }).catch((e) => { delete asked[id]; throw e; });
/** Monaco: read, built, lit, then shown through the haze if the player is already in the garage. */
app.monaco = () => built.world ||= (async () => {
  audio.preload().catch((e) => console.warn('Sounds not loaded', e)); progress.cb = (k) => app.ui.coming(k * .7); const files = await fetchWorld(renderer); progress.cb = null; const w = await buildWorld(files, renderer, GP); app.ui.coming(.85);
  for (const x of worldPictures(w)) { renderer.initTexture(x); await breath(); } if (!TEST) { await upload(w.group); await prepare(w.group); } app.ui.coming(.95); await picture();
  const drive = new Drive(Object.assign(app, { world: w })); for (const k in app.cars) app.cars[k].cluster.route(drive.track); drive.fx.cu.t.value = app.garage.conTex; app.live.mark(w.group, sky.dome, [sun]); app.live.mark(drive.group, sky.dome, [sun, drive.spot]); shadowKinds(w.group); shadowKinds(drive.group); /* the same lights in every view, or three.js changes programs between the reflections and the road at each picture */
  const seen = app.ui.entered && !TEST; if (seen) sky.air(scene, 1); app.drive = drive; scene.add(w.group); lamps(); w.veg.update(camera.position, true); w.boats.userData.update(camera.position); bakeRoom(); envFor(app.roomEnv.texture, .74, 1.35, 1.1); mirDirty = true; app.ui.coming(1);
  return w;
})().catch((e) => { built.world = null; throw e; });
/** Sends the geometry of a part of the scene to the graphics card, piece by piece: each one is prepared as for a picture, with nothing drawn. */
async function upload(root) {
  const seen = new Set(), stub = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()), s = new THREE.Scene(), rt = new THREE.WebGLRenderTarget(1, 1); stub.frustumCulled = false; s.add(stub); root.traverse((o) => { if (o.geometry?.index) seen.add(o.geometry); });
  for (const g of seen) { const { start, count } = g.drawRange, was = renderer.getRenderTarget(), u = renderer.shadowMap.needsUpdate; stub.geometry = g; g.setDrawRange(0, 0); renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(rt); renderer.render(s, camera); renderer.setRenderTarget(was); renderer.shadowMap.needsUpdate = u; g.setDrawRange(start, count); await breath(); }
  rt.dispose(); stub.material.dispose();
}
/** Textures of the world, to be sent to the graphics card one by one instead of all in its first picture. */
function worldPictures(w) { const s = new Set(Object.values(TX)); s.add(w.mats.u.tOrtho?.value); for (const r of [w.group, w.props, w.street]) r.traverse((o) => { for (const m of [].concat(o.material || [])) for (const k in m) if (m[k]?.isTexture) s.add(m[k]); }); return [...s].filter((x) => x?.isTexture && !x.isRenderTargetTexture && x.version > 0 && !renderer.properties.get(x).__webglTexture); }
/** Runs f with the scene set for the road while the garage is on screen. */
function onRoad(f) { const g = app.garage.group, d = app.drive.group, v = [g.visible, d.visible]; g.visible = false; d.visible = true; scene.fog.density = sky.fog; try { return f(); } finally { [g.visible, d.visible] = v; sky.air(scene); } }
/** Prepares the first pictures of the road behind the garage: programs, reflections, geometry on the graphics card. Leaving earlier only means that the black before Monaco lasts longer. */
async function rehearse() {
  if (TEST) return; const here = () => app.mode === 'garage', sp = SPOTS.find((s) => s.id === load('spot', 'port')) || SPOTS[0], at = new V3(); if (!here()) return; await prepare(app.world.group, onRoad); await prepare(app.drive.group, onRoad); if (!here()) return;
  app.live.setup(Q.cube || 64); app.world.road.pos(sp.s, 0, at); let tex = null; for (let k = 0; k < 6 || !tex; k++) { await picture(); if (!here()) return; onRoad(() => { const car = app.car.root, v = car.visible; car.visible = false; app.world.veg.update(at); app.world.boats.userData.update(at); tex = app.live.step(at.x, at.y + 1, at.z, app.world.terrain, false); car.visible = v; }); /* the next picture of the garage puts the trees back around it */ }
  await onTheRoad(app.car); if (here()) await prepare(app.arms.root, (f) => onRoad(() => inLight(f))); release(renderer);
}
/** Runs f with the cars lit by the reflections of the road. */
function inLight(f) { const was = envNow; envFor(app.live.out.texture, 1, 1.5, 1); try { return f(); } finally { envFor(...was); } }
/** Programs of a car as the road shows it: other lights, other reflections, live door mirrors. */
async function onTheRoad(car) { if (app.live.out && app.mode === 'garage') await prepare(car.root, (f) => onRoad(() => { car.sideMode(true, camera.position); try { return inLight(f); } finally { car.sideMode(false, camera.position); } })); }
// Interior surfaces receive less ambient light because the live reflections do not know about the roof.
const INT = ['seat', 'dash', 'dash2', 'wheel', 'plastic', 'gloss', 'head', 'belt', 'ichrome', 'trim', 'carpet', 'panel', 'seatM', 'dashM', 'wheelM', 'screen', 'print', 'printr', 'amb', 'metalp', 'stitch', 'perf', 'icrest', 'ibadge'];
function splitMats(car) { car.intMats = INT.map((k) => car.mats[k]).filter(Boolean); for (const m of car.intMats) { const u = m.userData.u; if (u?.uIn) u.uIn.value = 1; } const s = new Set(car.intMats); car.extMats = [...new Set(Object.values(car.mats))].filter((m) => m && m.isMeshStandardMaterial && !s.has(m)); }
let envNow = null;
function envFor(tex, kExt, kInt, kArm) { envNow = [tex, kExt, kInt, kArm]; const near = tex === app.live.out?.texture || tex === app.roomEnv?.texture ? 1 : 0; /* the sky alone is far away */ const kI = app.mode === 'drive' ? kInt * (1 + G.uNight.value * .5 + .9 * Math.max(0, G.uNight.value * 5 - 4)) : kInt; /* cabin contour lighting keeps wheel and hands readable at night */ const f = (m, k) => { if (m.envMap !== tex) { if (!m.envMap) m.needsUpdate = true; m.envMap = tex; } m.envMapIntensity = k; if (m.userData.envK) m.userData.envK.value = near; }; for (const c of Object.values(app.cars)) { c.extMats.forEach((m) => f(m, kExt)); c.intMats.forEach((m) => f(m, kI)); } for (const m of [app.arms.mat, app.arms.cloth, ...app.arms.wmats]) f(m, kArm * (app.mode === 'drive' ? 1 + G.uNight.value * .5 + 3.2 * Math.max(0, G.uNight.value * 5 - 4) : 1)); }
const cubeRT = cubeTarget(Q.cube >= 256 ? 1024 : 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cubeCam = new THREE.CubeCamera(.3, 8000, cubeRT);
function bakeRoom() { const wd = app.world, vis = [app.car.root.visible, app.garage.group.visible], wv = wd?.group.visible, dens = scene.fog.density; scene.fog.density = sky.fog; app.car.root.visible = false; if (wd) wd.group.visible = true; app.garage.group.visible = true; app.garage.fu.uRefK.value = 0; const n = G.uNight.value, light = sky.light(renderer, cubeRT.width); app.garage.setEnv(light.texture, lerp(.5, .12, n)); cubeCam.position.copy(GP).add(new V3(0, 1, 0)); const f = new THREE.PerspectiveCamera(170, 1, 1, 9000); f.position.copy(cubeCam.position); wd?.terrain.update(f, .5); for (let bounce = 0; bounce < 2; bounce++) { renderer.shadowMap.needsUpdate = true; cubeCam.update(renderer, scene); app.roomEnv = sky.pmrem.fromCubemap(cubeRT.texture, app.roomEnv || null); app.live.sharp(app.roomEnv, cubeRT, .3, 8000); app.garage.setEnv(app.roomEnv.texture, .8); } light.dispose(); [app.car.root.visible, app.garage.group.visible] = vis; if (wd) wd.group.visible = wv; scene.fog.density = dens; }
function lamps() { if (!app.world) return; const n = G.uNight.value; const b = app.world.lamps.userData.bulb; b.color.setRGB(22 * n, 14 * n, 7 * n); }
app.fx = { mblur: 1, dof: 1, grain: 0, lens: 1, ...load('fx2', {}) }; Object.assign(post.opt, app.fx); app.setFx = (k, v) => { app.fx[k] = v ? 1 : 0; post.opt[k] = app.fx[k]; save('fx2', app.fx); };
app.setPilot = (p) => { app.pilot = { ...app.pilot, ...p }; save('pilot', app.pilot); app.arms.setOutfit(app.pilot.outfit, app.pilot.skin); app.arms.watch.visible = app.pilot.watch; };
app.setCar = (id, quiet) => { if (!app.cars[id]) return app.need(id).then(() => app.setCar(id, quiet)); if (app.car) { if (app.car.type === id && !quiet) return; scene.remove(app.car.root); } const c = app.car = app.cars[id]; app.carId = id; save('car', id); c.root.position.copy(GP); c.root.rotation.set(0, 0, 0); c.apply(app.cfg[id]); scene.add(c.root); c.setSteer(0); c.updateLights(G.uNight.value); c.root.updateMatrixWorld(true); app.arms.attach(c); app.arms.update(.016, 0); contact(); audio.setCar(id, app.cfg[id].pack, app.cfg[id].exh); makeEngine(); if (!quiet) app.ui.sync(); snapCam = true; };
/** The engine of the car on show: the same simulation as on the road. A new preparation keeps the engine turning. */
function makeEngine(old) { const P = app.car.power, e = new Engine(CARS[app.carId].engine, P, P.id === 'gintani'); if (old?.live) { e.state = old.state; e.w = old.w; e.idleI = 20; } wake(e); }
function wake(e) { e.ignition(true); e.ev.length = 0; app.eng = e; app.engT = 0; app.pops = 0; audio.setEngine(e); }
function contact() { app.garage.bakeContact(renderer, app.car, post); app.car.root.updateMatrixWorld(true); app.garage.placeContact(app.car.root); if (app.drive) app.drive.fx.cu.t.value = app.garage.conTex; }
app.setCfg = (k, v) => { const c = app.cfg[app.carId]; if (k === 'paint') { c.custom = null; c.finish = null; } if (k === 'ambient') { c.ledC = null; for (const z in c) if (z.startsWith('led_')) c[z] = null; } c[k] = v; save('cfg.' + app.carId, c); app.car.apply(c); if (/pack|kit|height|rim$/.test(k)) contact(); if (k === 'pack') { audio.setCar(app.carId, c.pack, c.exh); makeEngine(app.eng); } };
/** The whole car at once: one of the player's, a ready-made one, or the factory one. */
app.useCfg = (cfg) => { const k = app.carId, c = app.cfg[k] = { ...DEFAULT[k], ...cfg }; save('cfg.' + k, c); app.car.apply(c); contact(); audio.setCar(k, c.pack, c.exh); makeEngine(app.eng); };
app.resetCfg = () => app.useCfg({});
app.setTime = async (id) => { const on = id === 'cycle', going = on && app.time === 'cycle' && sky.day !== null; if (on && !going) app.dayT = Math.max(0, DAY.findIndex((d) => d[0] === sky.id)) + .1; app.time = id; save('time', id); if (!going || !sky.pass(app.dayT, renderer, scene, sun, app.wet, true)) await sky.set(on ? sky.id : id, renderer, scene, sun, app.wet); lamps(); if (app.mode === 'drive') { bakeRoomLater = true; app.live.setup(Q.cube || 64); liveAll(); app.drive.v.wet = app.wet ? 1 : 0; } else { bakeRoom(); envFor(app.roomEnv.texture, .74, 1.35, 1.1); app.car.updateLights(G.uNight.value); } };
/** The hours go by while driving: about ten minutes for a full day. Light and shadows move every frame, the ambient light is baked again every second or so. */
let bakeT = 0; function dayStep(dt) { if (app.time !== 'cycle') return; app.dayT = (app.dayT || 0) + dt / 75; bakeT += dt; const k0 = app.dayT % 1, bake = k0 > .30 && bakeT > 1.1; if (k0 < .30 && sky.day !== null && k0 > .02) return; if (sky.pass(app.dayT, renderer, scene, sun, app.wet, bake)) { if (bake) bakeT = 0; lamps(); } }
/** One of WEATHER in wet.js. setWet: the two basic states, dry or rain. */
app.setWeather = (id) => { app.weather = sky.w = WEATHER[id] ? id : 'dry'; app.wet = WEATHER[app.weather].wet; return app.setTime(app.time); };
/** While the diodes are being chosen in the garage, daylight leaves the cabin so that they can be judged. */
app.showLeds = (on) => { const c = app.car; if (!c || !!c.showLeds === on || (on && app.mode !== 'garage')) return; c.showLeds = on; app.garage.key.intensity = on ? 12 : 120; app.garage.back.intensity = on ? 5 : 46; if (app.mode === 'garage') envFor(app.roomEnv.texture, .74, on ? .16 : 1.35, 1.1); };
app.setWet = (w) => app.setWeather(w ? 'rain' : 'dry');
app.setQuality = (id) => { const ortho = Q.ortho, hd = Q.hd; setQuality(id); eased = 0; shadows(); resize(true); if (app.mode === 'drive') { app.live.setup(Q.cube || 64); liveAll(); } if (ortho !== Q.ortho || hd !== Q.hd) app.ui.toast('Modèles et textures de ce niveau chargés à la prochaine ouverture'); };
/** Prepares every shader program before the picture shows. They depend on the target they draw into, so it has to be the one of the frame. */
app.warm = async () => { if (app.mode === 'drive') app.car.sideMode(true, camera.position); /* the mirror glass of the cabin too; the next frame puts back what the view needs */ await linked(programs(scene)); };
let bakeRoomLater = false, snapCam = true, last = 0;
function liveAll() { const p = app.car.root.position; const v = app.car.root.visible; app.car.root.visible = false; let tex = app.live.step(p.x, p.y + 1.0, p.z, app.world.terrain, true); app.car.root.visible = v; if (tex) envFor(tex, 1, app.carId === 'svj' ? 1.5 : 1.6, app.carId === 'svj' ? 1.3 : .95); }
function enterGarage() { app.mode = 'garage'; G.uRain.value = 0; resize(); app.garage.group.visible = true; app.garage.door(0); if (app.drive) app.drive.group.visible = false; const c = app.car; c.root.position.copy(GP); c.root.rotation.set(0, 0, 0); c.root.updateMatrixWorld(true); app.garage.placeContact(c.root); app.arms.update(.016, 0); if (bakeRoomLater) { bakeRoomLater = false; bakeRoom(); } envFor(app.roomEnv.texture, .74, 1.35, 1.1); c.updateLights(G.uNight.value); const e = app.drive?.v.engine; makeEngine(e?.running ? e : null); snapCam = true; const cam = camera; cam.position.copy(GP).add(new V3(4, 1.5, 6)); cam.updateMatrixWorld(true); app.world?.veg.update(cam.position, true); app.world?.boats.userData.update(cam.position); G.uCarPos.value.set(0, -1e4, 0); }
/** Monaco may still be on its way. The black falls first, then the building work takes the whole thread. */
async function arrive(film) { if (app.drive) return; await app.ui.fade(1); const slice = work.slice; work.slice = 60; app.ui.waiting(true, film); try { await app.monaco(); } catch (e) { app.ui.toast('Monaco n’a pas pu être chargé. Vérifie la connexion puis réessaie.', 6000); await app.ui.fade(0); throw e; } finally { work.slice = slice; app.ui.waiting(false, film); } }
app.roomLight = (k) => { if (app.mode === 'garage') envFor(app.roomEnv.texture, .74 * k, 1.35 * k, 1.1 * k); };
/** A scene of the commercial: place, hour, weather, then the car already on its way. The player's own hour stays the one in the settings. */
app.stage = async (S) => {
  const keep = load('time', app.time), sp = SPOTS.find((s) => s.id === S.spot) || SPOTS[0], film = { speed: S.from, shots: S.shots, back: S.back, go: () => {} }; await app.ui.fade(1); app.time = S.time; if (app.mode === 'garage') { await arrive(true); app.weather = sky.w = S.sky; app.wet = WEATHER[S.sky].wet; app.mode = 'load'; try { await app.setTime(S.time); } finally { app.mode = 'garage'; } save('time', keep); const spot = app.spot; await app.toDrive(S.spot, film); app.spot = spot; if (spot) save('spot', spot); }
  else { await app.setWeather(S.sky); save('time', keep); app.drive.move(sp.s + (sp.f - S.back) * (sp.d || 1), sp.d || 1); app.drive.play(film); app.world.veg.update(camera.position, true); app.world.boats.userData.update(camera.position); liveAll(); if (!TEST) await app.warm(); post.first = true; last = performance.now(); await app.ui.fade(0); }
  film.speed = S.top;
};
app.park = () => { if (app.mode === 'garage') enterGarage(); };
/** film: the car is already rolling, `back` metres before the start point, filmed by the given shots. */
app.toDrive = async (spotId, film) => { if (app.mode !== 'garage') return; const sp = SPOTS.find((s) => s.id === spotId) || SPOTS[0]; app.spot = sp.id; save('spot', sp.id); if (!film) app.ui.busy(true); await arrive(!!film); await audio.start().catch((e) => console.warn('Audio could not start', e)); await app.ui.fade(1); app.mode = 'drive'; sky.air(scene, 0); resize(); app.paused = false; app.garage.group.visible = false; app.garage.door(0); app.drive.begin(app.car, sp.s + (film ? (sp.f - film.back) * (sp.d || 1) : 0), sp.d || 1, app.eng.running || film ? app.eng : null); if (film) app.drive.play(film); app.live.setup(Q.cube || 64); app.world.veg.update(camera.position, true); app.world.boats.userData.update(camera.position); liveAll(); app.ui.setMode('drive'); if (!TEST) await app.warm(); post.first = true; last = performance.now(); app.ui.busy(false); film?.go(); await app.ui.fade(0); release(renderer); };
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
let clT = 0; function garageCam(dt) {
  const v = VIEWS[app.view], k = snapCam ? 1e3 : 3.6; cam.idle += dt; if (input.lookX || input.lookY) app.orbit(-input.lookX * dt * 520, input.lookY * dt * 380); if (!v.in && cam.idle > 9 && !app.still) goal.az += dt * .045; for (const q of ['az', 'el', 'd', 'yaw', 'pit', 'fov']) cam[q] = damp(cam[q], goal[q], k, dt || .016); cam.t.lerp(goal.t, snapCam ? 1 : 1 - Math.exp(-k * dt)); cam.p.lerp(goal.p, snapCam ? 1 : 1 - Math.exp(-k * dt)); const p = camera.position; camera.up.set(0, 1, 0);
  if (v.in) { p.copy(cam.p).add(GP); camera.lookAt(p.x + Math.sin(cam.yaw) * Math.cos(cam.pit), p.y + Math.sin(cam.pit), p.z + Math.cos(cam.yaw) * Math.cos(cam.pit)); camera.near = .05; post.fx.dof = 0; }
  else { const sx = Math.sin(cam.az) * Math.cos(cam.el), sz = Math.cos(cam.az) * Math.cos(cam.el); let d = cam.d; const bx = 7.9, bz = 6.0; const lim = (o, s, b) => s > 1e-4 ? (b - o) / s : s < -1e-4 ? (-b - o) / s : 99; d = Math.min(d, lim(cam.t.x, sx, bx), lim(cam.t.z, sz, bz)); p.set(cam.t.x + sx * d, clamp(cam.t.y + Math.sin(cam.el) * d, .22, 3.35), cam.t.z + sz * d).add(GP); camera.lookAt(cam.t.x + GP.x, cam.t.y + GP.y, cam.t.z + GP.z); camera.near = .1; post.fx.dof = app.view === 'wheel' || app.view === 'exh' ? .022 : .009; post.fx.focus = Math.max(.6, d - (d < 3 ? .1 : app.view === 'exh' ? .45 : 1.1)); }
  const pan = app.ui?.shift || [0, 0]; camera.setViewOffset(innerWidth, innerHeight, pan[0], pan[1], innerWidth, innerHeight); camera.fov = innerWidth < innerHeight && !v.in ? Math.min(74, cam.fov * 1.6) : cam.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); snapCam = false; const n = G.uNight.value; post.exposure = lerp(.78, .95, n); post.fx.blur = 0;
  const film = app.advert.on ? app.advert : app.intro; if (film.room && film.lens(camera, post.fx)) { post.first = true; snapCam = true; }
  const e = app.eng, t = film.room ? film.gas : input.throttle, H = 1 / 240; app.engT = Math.min(app.engT + dt, .1); while (app.engT >= H) { e.step(H, t * .55, 0); app.engT -= H; } // out of gear the control unit keeps torque low
  for (const n of e.ev) { audio.event(n); if (n === 'running' || n === 'stop') app.ui.sync(); if (n === 'dark') app.redark = .6; } e.ev.length = 0; if (app.redark > 0 && (app.redark -= dt) <= 0) wake(e); const red = e.S.red; if (e.pt > .4 && t < .15 && e.rpm > red * .45) app.pops = 1; e.pt = t; if (app.pops > 0) { app.pops -= dt; if (e.running && e.rpm > red * .35 && Math.random() < dt * 11) audio.pop(.7); }
  audio.update(dt, { v: null, eng: e, inside: !!v.in, open: false, near: false, cam: camera, car: app.car.root, exh: app.car.exhPos || app.car.spec.exh, cut: snapCam, slip: 0, tunnel: false, garage: true, wall: .8, rough: 0, scrape: 0, wet: false, sea: 0 });
  clT += dt; if (v.in || clT > .4) app.car.cluster.update(v.in ? dt : clT, { state: e.state === 'ignition' ? 'accessory' : e.state, rpm: e.rpm, speed: 0, gear: app.carId === 'rs6' ? 'P' : 'N', sel: app.carId === 'rs6' ? 'P' : 'N', epb: true, auto: true, redline: red, mode: app.carId === 'rs6' ? 'Auto' : 'Strada', modeId: app.carId === 'rs6' ? 'auto' : 'strada', esc: 'on', launch: 'off', time: sky.T.clock, odo: 0, x: GP.x, z: GP.z, yaw: 0, street: 'Garage', power: Math.max(0, e.torque) * e.rpm / 7023, torque: Math.max(0, e.torque), boost: e.boost * 1.5, pmax: app.car.power.hp, tmax: app.car.power.nm }), clT = 0; /* seen from outside, through the glass, the screens need no more */ if (e.running && t > .05) input.rumble(t * .15, t * .3);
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
addEventListener('resize', () => resize()); canvas.addEventListener('webglcontextrestored', () => location.reload()); // decoded pictures are not kept, see release()
let aux = 0, auxT = 0, mirDirty = true;
/** Door mirrors on the frames where the interior mirror rests, and only the ones in the picture. */
const mp = new THREE.Vector3();
function sides(car, w) { const hi = Q.cube >= 128 && Q.id !== 'medium', turn = hi ? (aux & 1 ? -1 : (aux >> 1) % 3 === 2 ? 1 : 0) : (aux & 3) === 0 ? 0 : (aux & 7) === 2 ? 1 : -1; if (turn < 0) return; mp.copy(car.sides[turn].c).applyMatrix4(car.body.matrixWorld).project(camera); if (mp.z > 1 || Math.abs(mp.x) > 1.12 || Math.abs(mp.y) > 1.12) return; app.arms.root.visible = false; car.sideMesh.visible = false; app.live.side(car, turn, w.terrain); car.sideMesh.visible = true; app.arms.root.visible = true; }
export function frame(dt) {
  const real = dt; input.simple = app.mode === 'drive' && app.drive.easy && app.drive.rig.id !== 'free'; input.poll(dt, app.mode === 'drive' && !app.paused ? app.drive.v.speed : 0); app.ui.input(input, dt); dt = app.advert.on ? app.advert.step(dt, input) : app.intro.step(dt, input); G.uTime.value += dt; G.uFrame.value = (G.uFrame.value + 1) % 64; const w = app.world, drv = app.mode === 'drive';
  if (drv) { if (camera.view) { camera.clearViewOffset(); } if (!app.paused) { app.drive.update(dt, input); if (!app.drive.rig.frozen) dayStep(dt); if (app.drive.rig.cutNow) post.first = true; } } else garageCam(dt);
  if (app.blind) { app.ui.hud(dt); return; } // tests: run the car without drawing
  sun.intensity = sky.si * (drv ? 1 : .27); const p = camera.position; G.uCam.value.copy(p); sky.dome.position.copy(p); sky.tick(post.oh || innerHeight); if (w) { w.sea.position.set(p.x, 0, p.z); w.sea.updateMatrix(); w.veg.update(p); if (drv) w.city.update(p); } if (sky.mist > 0) sky.air(scene, Math.max(0, sky.mist - real / 2.6)); auxT += real; const turn = auxT > 1 / 66; if (turn) { auxT = Math.min(auxT - 1 / 66, 1 / 66); aux++; } /* mirrors and reflections: one of them per picture, up to 66 times a second */ if (w && turn && (aux & 15) === 1) { w.boats.userData.update(p); w.lamps.userData.update(p); }
  renderer.info.reset(); const car = app.car; car.cluster.flush(renderer); { const e = drv ? app.drive.v.engine : app.eng; car.glow(dt, e?.running ? e.rpm / (e.S?.red || 7000) : 0, G.uNight.value); } car.root.updateMatrixWorld(true); G.uCarInv.value.copy(car.body.matrixWorld).invert(); if (drv) { app.drive.beam.matrix.copy(car.body.matrixWorld); G.uEnvAt.value.copy(app.live.at); } else { G.uEnvAt.value.copy(GP); G.uEnvAt.value.y += 1; } G.uLiveW.value = drv && Q.cube && app.live.out ? 1 : 0;
  car.sideMode(drv && app.drive.rig.inside && Q.cube > 0, p); car.seat(0); if (turn && drv && app.drive.rig.inside && Q.cube && car.sides && !app.paused) sides(car, w);
  if (turn && drv && !app.paused) { const c = car.root.position; if (app.drive.rig.inside && (aux & 1)) { app.arms.root.visible = false; car.root.visible = false; app.live.mirror(car, w.terrain); car.root.visible = true; app.arms.root.visible = true; } else if (Q.cube || (aux & 7) === 0) { car.root.visible = false; const t = app.live.step(c.x, c.y + 1.0, c.z, w.terrain, false); car.root.visible = true; void t; } }
  w?.terrain.update(camera, drv ? 1 : .8);
  app.arms.root.visible = drv || app.view !== 'seats';
  if (!drv && VIEWS[app.view].in && (turn && (aux & 15) === 1 || mirDirty)) { mirDirty = false; app.arms.root.visible = car.root.visible = false; app.live.mirror(car, null); car.root.visible = true; app.arms.root.visible = app.view !== 'seats'; }
  if (!drv && !w) app.garage.renderReflection(renderer, scene, camera, post.w, post.h); else if (!drv) { const wv = w.group.visible, off = w.group.children.filter((c) => c.visible && !/^(sea|terrain|ring)$/.test(c.name)); w.group.visible = !!Q.hd; /* high tiers mirror the sea and hills in the floor, never the city or trees */ for (const c of off) c.visible = false; app.garage.renderReflection(renderer, scene, camera, post.w, post.h); for (const c of off) c.visible = true; w.group.visible = wv; }
  renderer.shadowMap.needsUpdate = true; post.world = drv ? app.drive.lens() : null; post.fx.cut = drv ? app.drive.rig.cutNow : (app.intro.room || app.advert.room) && snapCam; post.jitter(camera); car.seat(drv ? app.drive.rig.inside : VIEWS[app.view].in); renderer.setRenderTarget(post.rt); renderer.clear(); renderer.render(scene, camera); post.run(camera, Math.max(real, .002), G.uTime.value, drv ? app.drive.box : null); if (app.shoot) { app.shoot = false; snapshot(); } app.ui.hud(dt);
}
/** Saves the picture on screen, at the resolution of the screen, without the interface. */
app.photo = () => { app.shoot = true; };
function snapshot() { renderer.domElement.toBlob((b) => { if (!b) { app.ui.toast('Photo impossible dans ce navigateur'); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `corniche-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); app.lastPhoto = b.size; app.ui.toast('Photo enregistrée'); }, 'image/png'); }
let acc = 0, cnt = 0, covered = false; app.fps = 60;
function loop(t) {
  requestAnimationFrame(loop); if (document.hidden || (covered && !app.ui.entered)) { last = t; pace.rest(); if (!document.hidden) { input.poll(.016, 0); app.ui.input(input, .016); } return; } covered = true; /* the opening screen hides the garage: after one picture the whole machine works on Monaco */ if (hz < screenHz * .9 && t - last < 1000 / hz - 500 / screenHz) return; /* slower than the screen on purpose: one picture out of so many */
  const dt = (t - last) / 1000; last = t; if (dt <= 0) return; acc += dt; cnt++; if (acc > .5) { app.fps = cnt / acc; acc = 0; cnt = 0; app.ui.rate(); if (!free && app.fps > screenHz * 1.08) setScreen(refresh(Array(9).fill(1000 / app.fps))); }
  const b = app.bench, on = app.auto !== false && !Q.fixed, a = performance.now(); if (on || b.on) clock.begin(); frame(Math.min(dt, .05)); if (b.on) { clock.end(); clock.read((ms) => b.sample(ms)); pace.rest(); b.tick(dt, performance.now() - a); return; } /* the definition does not move during a measure */ if (!on) return; clock.end(); clock.read((ms) => pace.sample(ms));
  if (pace.tick(dt, performance.now() - a)) { const k = load('pace', {}); k[paceKey] = pace.i; save('pace', k); resize(); }
}
app.frame = frame; app.resize = resize; app.G = G; app.GP = GP; app.goal = goal; app.camS = cam;
const go = (d) => boot(d || {}).catch((e) => { console.error(e); document.title = 'ERR ' + e.message; app.ui?.fail(e); }); const H = window.claude?.hot; H?.snapshot?.(() => ({ car: app.carId, time: app.time })); if (H?.ready) H.ready(go); else go(H?.data);
void smooth;
