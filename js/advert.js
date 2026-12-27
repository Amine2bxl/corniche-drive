// The car as in a commercial: close shots in the garage while the light runs over the bodywork, the engine wakes up, then the road at golden hour, at night and in the rain.
import { THREE, G, clamp, lerp, smooth, html } from './core.js';
import { PAINTS, LEATHER, FINISH, byId } from './catalog.js';
const $ = (id) => document.getElementById(id), V = THREE.Vector3;
/** Garage shots, metres in car space (x left, y up, z front). at(k, spec, wrist): camera, target. lamp: strength and place of the lamp along the car, from start to end. in: from the seats. */
export const STUDIO = [
  { id: 'flanc', T: 3.6, fov: [33, 30], dof: .013, room: .20, lamp: [[80, 4.2], [150, -3.6]], at: (k, c) => [[c.wid / 2 + .92, lerp(1.0, .88, k), lerp(2.7, -1.3, k)], [c.wid / 2 - .08, lerp(.74, .80, k), lerp(1.5, -2.5, k)]] },
  { id: 'jante', T: 2.9, fov: [34, 30], dof: .016, room: .34, lamp: [[110, 2.6], [140, 1.2]], at: (k, c) => [[c.wid / 2 + lerp(.95, .74, k), lerp(.52, .36, k), c.f.z + lerp(.85, .22, k)], [c.wid / 2 - .06, .35, c.f.z]] },
  { id: 'carbone', T: 2.9, fov: [32, 29], dof: .012, room: .85, lamp: [[110, 4.2], [160, 5.0]], at: (k, c) => [[-lerp(1.25, .62, k), lerp(.42, .34, k), c.len / 2 + lerp(.50, .62, k)], [-lerp(.86, .36, k), .14, c.len / 2 - .22]] },
  { id: 'feux', T: 3.0, fov: [36, 32], dof: .014, room: .09, lamp: [[6, 1], [10, 0]], on: [[.7, 'drl'], [1.7, 'low']], at: (k, c) => [[lerp(1.55, 1.15, k), lerp(.80, .70, k), c.len / 2 + lerp(1.55, 1.25, k)], [.66, .64, c.len / 2 - .35]] },
  { id: 'cuir', T: 3.4, in: 1, fov: [54, 47], dof: .010, room: .9, lamp: [[90, 2], [130, 0]], at: (k, c) => [[lerp(.02, .12, k), c.eye[1] - lerp(.02, .10, k), c.eye[2] + lerp(.56, .46, k)], [lerp(-.42, -.30, k), c.eye[1] - lerp(.42, .52, k), c.eye[2] - .30]] },
  { id: 'montre', T: 3.0, in: 1, fov: [50, 42], dof: .004, room: .8, lamp: [[110, 2.5], [130, 1.5]], at: (k, c, w, n) => { const d = lerp(.155, .125, k); const e = [c.eye[0] - .12 - w[0], c.eye[1] - w[1], c.eye[2] - w[2]], m = Math.hypot(...e), v = e.map((x, i) => x / m * .30 + n[i] * .85), q = Math.hypot(...v); return [[w[0] + v[0] / q * d, w[1] + v[1] / q * d, w[2] + v[2] / q * d], w]; } },
  { id: 'demarrage', T: 4.2, in: 1, fov: [44, 38], dof: .006, room: .45, lamp: [[50, 2], [50, 1]], on: [[.45, 'start']], gas: [[2.7, 3.1, .55]], at: (k, c) => [[c.eye[0] - .015, c.eye[1] - .035, c.eye[2] + lerp(.0, .14, k)], [c.pivot[0], c.pivot[1] + .055, c.pivot[2] + .22]] },
  { id: 'echappement', T: 3.0, fov: [36, 32], dof: .010, room: 1.15, lamp: [[130, -3.2], [150, -4.4]], gas: [[.7, 1.15, .6], [1.7, 2.0, .45]], at: (k, c) => [[c.exh[0][0] + lerp(1.05, .55, k), lerp(.42, .50, k), c.exh[0][2] - lerp(1.25, .95, k)], [c.exh[0][0] - .10, c.exh[0][1] + .05, c.exh[0][2] + .1]] },
];
export const STUDIO_T = STUDIO.reduce((a, s) => a + s.T, 0);
const CALM = { id: 'habitacle', T: 3.4, fov: 58, at: (k, s, c) => [[lerp(.02, .10, k), c.eye[1] + .02, lerp(-.16, -.06, k)], [.28, c.look[1] - .07, .80]], body: 1 };
/** Scenes on the road, in the terms of the film director of cameras.js. top: pace the driver aims at (m/s), from: pace at the first picture. */
export const SCENES = [
  { spot: 'corniche', time: 'gold', sky: 'dry', from: 1.2, top: 30, back: 20, shots: [
    { id: 'depart', T: 2.8, fov: 44, body: 1, at: (k, s, c) => [[s * lerp(1.70, 1.62, k), lerp(.34, .44, k), c.r.z - lerp(1.55, 1.05, k)], [s * .90, .36, c.r.z + .35]] },
    { id: 'poursuite', T: 3.4, fov: 38, at: (k, s) => [[s * lerp(2.5, .9, k), lerp(.50, .92, k), lerp(-5.6, -6.6, k)], [0, .66, 2]] },
    { id: 'bord', T: 3.2, road: 1, ahead: 2.6 },
    { id: 'profil', T: 3.4, fov: 34, at: (k, s) => [[s * 5.4, lerp(.70, .95, k), lerp(-1.4, 2.0, k)], [0, .60, lerp(-.3, .4, k)]] } ] },
  { spot: 'casino', time: 'night', sky: 'dry', from: 13, top: 17, back: 40, shots: [
    { id: 'phares', T: 3.4, fov: 32, at: (k, s) => [[-s * lerp(2.3, .7, k), lerp(.62, .80, k), lerp(7.6, 6.2, k)], [0, .60, 0]] }, CALM,
    { id: 'ciel', T: 4.2, fov: 48, at: (k, s) => [[s * lerp(3.4, 2.2, k), lerp(.62, .50, k), lerp(-5.8, -5.0, k)], [0, lerp(1.0, 1.9, smooth(.2, 1, k)), 1.5]] } ] },
  { spot: 'port', time: 'night', sky: 'rain', from: 17, top: 21, back: 300, shots: [
    { id: 'bord', T: 3.0, road: 1, ahead: 2.6 },
    { id: 'gerbe', T: 3.0, fov: 46, body: 1, at: (k, s, c) => [[s * 1.72, .40, c.r.z - lerp(1.6, 1.1, k)], [s * .9, .36, c.r.z + .3]] },
    { id: 'final', T: 7, fov: 40, at: (k, s) => { const a = s * lerp(.35, .85, k); return [[Math.sin(a) * lerp(6.0, 7.2, k), lerp(.80, 1.25, k), Math.cos(a) * lerp(6.0, 7.2, k)], [0, .66, 0]]; }, end: 1 } ] },
];
/** A hand holding the camera, very steady: slow sums of sines, never the same twice. */
const breath = (t, s) => Math.sin(t * 1.13 + s) * .55 + Math.sin(t * 1.87 + s * 2.3) * .30 + Math.sin(t * 3.1 + s * 4.1) * .15;
/** Column of the watch's matrix that points out of its dial. */
const FACE = 1;
export class Advert {
  constructor(app) { this.app = app; this.phase = null; this.p = new V(); this.l = new V(); this.w = new V(.2, .8, .3); this.q = new V(); this.gas = 0; this.z = 0; }
  get on() { return this.phase !== null; }
  /** The garage part is playing. */
  get room() { return this.phase === 'room'; }
  get inside() { return this.room && !!STUDIO[this.shot]?.in; }
  play() {
    const a = this.app; if (this.on || a.intro.on || a.mode !== 'garage' || !a.ready) return; a.showLeds(false); a.audio.start().catch((e) => console.warn('Audio could not start', e)); this.phase = 'room'; this.t = 0; this.shot = -1; this.first = true; this.skip = false; this.done = {}; this.was = { time: a.time, sky: a.weather || 'dry', eng: a.eng.running, view: a.view, spot: a.spot };
    document.body.classList.add('film'); $('film').hidden = false; $('ask').hidden = true; $('film-skip').hidden = false; $('film-skip').textContent = a.input.last === 'touch' ? 'Quitter' : `Quitter (${a.input.last === 'pad' ? a.input.bind.padName('b1') : 'Échap'})`; document.activeElement?.blur(); a.eng.stop(); a.car.lights.low = a.car.lights.drl = 0; a.car.updateLights(G.uNight.value); for (const s of SCENES) a.sky.load(s.time).catch((e) => console.warn('Sky not loaded', e));
    const c = a.cfg[a.carId], paint = byId(PAINTS[a.carId], c.paint); this.note(a.carId === 'rs6' ? 'Audi RS6 Avant' : 'Lamborghini Aventador SVJ', c.custom ? 'Teinte sur mesure' : `${paint.n}${c.finish ? ', ' + (FINISH[c.finish]?.n || '').toLowerCase() : ''}`);
  }
  note(b, s) { $('film-card').innerHTML = `<b>${html(b)}</b><span>${html(s)}</span>`; $('film-card').className = 'on'; this.till = this.t + 2.6; }
  step(dt, inp) {
    if (!this.on) return dt; const f = inp.fresh, a = this.app; this.t += dt; if (this.t > .4 && (inp.nav.includes('back') || inp.nav.includes('start') || f.has('Escape'))) this.skip = true; if (this.till && this.t > this.till) { $('film-card').className = ''; this.till = 0; } if (this.skip && this.phase !== 'load' && this.phase !== 'end') { this.finish(); return dt; }
    if (this.phase === 'room') { if (this.t >= STUDIO_T) { this.scene(0); return dt; } this.studio(dt); } else if (this.phase === 'road') { const S = SCENES[this.i], r = a.drive.rig; if (!r.list) { this.finish(); return dt; } const last = r.shot === S.shots.length - 1, sh = S.shots[r.shot]; if (sh?.end && !this.done.end && r.k > .6) { this.done.end = 1; const P = a.car.power; this.note(a.carId === 'rs6' ? 'RS6 Avant' : 'Aventador SVJ', `${P.hp} ch, ${P.nm} Nm`); this.till = this.t + 5; } if (last && r.k > sh.T - .35) { if (this.i + 1 < SCENES.length) this.scene(this.i + 1); else this.finish(); } }
    return this.phase === 'load' || this.phase === 'end' ? 0 : dt;
  }
  /** Garage: which shot, lamps, engine. */
  studio(dt) {
    const a = this.app, c = a.car, e = a.eng; let t = this.t, i = 0; while (i < STUDIO.length - 1 && t > STUDIO[i].T) t -= STUDIO[i++].T; const s = STUDIO[i], k = clamp(t / s.T, 0, 1); this.st = t; if (i !== this.shot) { this.shot = i; this.cutting = true; this.done = {}; a.view = s.in ? 'cockpit' : 'front'; a.roomLight(s.room); if (s.id === 'cuir') this.note(byId(LEATHER, a.cfg[a.carId].leather).n, 'Cuir cousu main'); }
    const L = a.garage.key, m = smooth(0, 1, k); L.intensity = lerp(s.lamp[0][0], s.lamp[1][0], m); L.position.z = lerp(s.lamp[0][1], s.lamp[1][1], m); L.target.position.z = L.position.z * .55; L.target.updateMatrixWorld(); a.garage.back.intensity = L.intensity * .22;
    for (const [at, what] of s.on || []) if (t > at && !this.done[what]) { this.done[what] = 1; if (what === 'start') { if (!e.running) e.start(); } else { c.lights[what] = 1; c.updateLights(G.uNight.value); a.audio.ui('move'); } } this.gas = 0; for (const [p, q, g] of s.gas || []) if (e.running && t > p && t < q) this.gas = g;
  }
  /** Garage camera: eased at both ends, never still, never abrupt. Returns true on the first picture of a shot. */
  lens(cam, fx) {
    const a = this.app, s = STUDIO[Math.max(0, this.shot)], c = a.car.spec, r = clamp(this.st / s.T, 0, 1), k = lerp(r, smooth(0, 1, r), .45), o = a.GP; if (a.arms.watch) { this.w.setFromMatrixPosition(a.arms.watch.matrixWorld).sub(o); this.q.setFromMatrixColumn(a.arms.watch.matrixWorld, FACE).normalize(); } const [p, l] = s.at(k, c, this.w.toArray(this.wa ||= []), this.q.toArray(this.qa ||= [])), h = s.in ? .0012 : .004, t = this.t; this.p.set(...p).add(o); this.l.set(...l).add(o); this.p.x += breath(t, 1) * h; this.p.y += breath(t, 2) * h; this.p.z += breath(t, 3) * h; this.l.x += breath(t, 4) * h; this.l.y += breath(t, 5) * h;
    cam.position.copy(this.p); cam.up.set(0, 1, 0); cam.lookAt(this.l); cam.clearViewOffset(); cam.near = s.in ? .02 : .08; cam.fov = lerp(...s.fov, k) * (innerWidth < innerHeight ? 1.5 : 1); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); fx.dof = s.dof; fx.focus = Math.max(.12, this.p.distanceTo(this.l)); fx.blur = .4; const cut = !!this.cutting; this.cutting = false; return cut;
  }
  /** Black, another place and hour, then the next scene. */
  async scene(i) {
    const a = this.app, S = SCENES[i]; this.phase = 'load'; this.i = i; $('film-card').className = ''; try { await a.stage(S); if (this.phase !== 'load') return; this.phase = 'road'; this.done = {}; } catch (e) { console.error('The film stopped', e); this.phase = 'road'; await this.finish(); }
  }
  /** Back to the garage, everything as it was. */
  async finish() {
    if (this.phase === 'end' || !this.on) return; this.phase = 'end'; const a = this.app, w = this.was; $('film-card').className = ''; await a.ui.fade(1); const L = a.garage.key; L.intensity = 120; L.position.z = 3.4; L.target.position.z = 0; L.target.updateMatrixWorld(); a.garage.back.intensity = 46; a.car.lights.drl = 1; a.post.fx.blur = 0;
    if (a.mode === 'drive') a.drive.film = null; if (a.time !== w.time || a.weather !== w.sky) { a.time = w.time; await a.setWeather(w.sky); } if (w.spot) a.spot = w.spot; if (a.mode === 'drive') await a.toGarage(); else { a.roomLight(1); a.park(); } a.eng.stop(); a.car.lights.low = 0; a.car.updateLights(G.uNight.value); a.setView('front'); this.phase = null; document.body.classList.remove('film'); $('film').hidden = true; a.ui.sync(); await a.ui.fade(0);
  }
}
