// Leaving the garage, as a film: the doors slide open, the car rolls out, then crosses Monaco on its own. Time slows down,
// the player picks a speed, and takes the wheel of a car that is really doing that speed.
import { THREE, G, clamp, lerp, damp, smooth, load, html } from './core.js';
const $ = (id) => document.getElementById(id), V = THREE.Vector3;
export const SPEEDS = [{ kmh: 0, n: 'À l’arrêt', d: 'Moteur au ralenti' }, { kmh: 30, n: '30 km/h', d: 'Rythme de ville' }, { kmh: 70, n: '70 km/h', d: 'Déjà lancé' }];
/** Pace of the car while it drives itself (m/s), and speed of time during the question. */
const CRUISE = 15, SLOW = .06;
/** In the garage: metres from where the car was parked (x left, y up, z towards the doors), start and end of each shot. */
const ROOM = [
  { T: 2.1, fov: [31, 27], p: [[2.55, .62, 4.3], [2.15, .50, 3.7]], l: [[.70, .56, 1.9], [.72, .52, 1.75]] },
  { T: 2.2, fov: [50, 46], p: [[-2.5, 1.45, -5.0], [-1.7, 1.12, -4.5]], l: [[0, .85, 3.2], [0, .80, 5.4]] },
  { T: 2.3, fov: [38, 48], p: [[2.75, .62, 13.2], [2.35, .46, 12.7]], car: 1 },
];
const START = 2.9, PULL = 1.7, DOOR = [1.3, 3.2], ROOM_T = ROOM.reduce((a, s) => a + s.T, 0);
/** On the road, in the terms of the film director of cameras.js. The last shot is the one that slows down. */
const LAST = { id: 'choix', T: 14, fov: 36, at: (k, s) => { const a = s * lerp(.42, 1.25, k); return [[Math.sin(a) * 6.4, lerp(.74, 1.05, k), Math.cos(a) * 6.4], [0, .62, .1]]; } };
const ROAD = [
  { id: 'survol', T: 3.4, fov: 46, high: 1, at: (k, s) => [[s * lerp(3.4, 1.4, k), lerp(9.5, 3.0, k), lerp(-17, -8.2, k)], [0, .8, lerp(9, 3, k)]] },
  { id: 'roue', T: 2.2, fov: 42, body: 1, at: (k, s, c) => [[s * lerp(1.72, 1.6, k), lerp(.40, .50, k), c.f.z + lerp(1.7, .9, k)], [s * .88, .36, c.f.z - .15]] },
  { id: 'bord', T: 2.5, road: 1, ahead: 2.9 },
  LAST,
];
const ROAD_T = ROAD.slice(0, -1).reduce((a, s) => a + s.T, 0) + 1.1;

export class Intro {
  constructor(app) {
    this.app = app; this.phase = null; this.t = 0; this.k = 0; this.i = 0; this.gas = 0; this.z = 0; this.p = new V(); this.l = new V(); this.root = $('film'); this.btn = SPEEDS.map((s, i) => { const b = document.createElement('button'); b.innerHTML = `<b>${s.n}</b><span>${s.d}</span>`; b.addEventListener('click', () => this.choose(i)); b.addEventListener('pointermove', (e) => { if (i !== this.i && (e.movementX || e.movementY)) this.point(i); }); /* a mouse at rest under a button that appears is not a choice */ $('ask-l').append(b); return b; });
    $('film-skip').addEventListener('click', () => { (app.advert?.on ? app.advert : this).skip = true; });
  }
  get on() { return this.phase !== null; }
  /** The garage part is playing: main.js leaves the camera and the throttle to the film. */
  get room() { return this.phase === 'room' || (this.phase === 'cut' && this.app.mode === 'garage'); }
  /** Leaves the garage for a place on the road. The film can be turned off in the settings. */
  async leave(spot) {
    const a = this.app; if (this.on || a.advert.on || a.mode !== 'garage' || !a.ready) return; if (!load('intro', true)) return a.toDrive(spot);
    a.audio.start().catch((e) => console.warn('Audio could not start', e)); a.setView('front'); this.spot = spot; this.phase = 'room'; this.t = 0; this.z = 0; this.shot = -1; this.skip = this.lit = false; this.k = 0; document.body.classList.add('film'); this.root.hidden = false; $('ask').hidden = true; $('film-skip').hidden = false; $('film-card').className = ''; document.activeElement?.blur(); this.label();
  }
  /** Advances the film with real time, answers with the time that the game must advance by. */
  step(dt, inp) {
    if (!this.on) return dt; const a = this.app, P = this.phase, f = inp.fresh, yes = inp.nav.includes('ok') || inp.nav.includes('start') || f.has('Enter') || f.has('Space') || f.has('NumpadEnter'); if (inp.last !== this.dev) this.label(); this.t += dt;
    if (P === 'room') { this.pull(dt); if (this.t > .4 && (yes || inp.nav.includes('back') || f.has('Escape'))) this.skip = true; /* not by the very press that started the film */ if (this.skip || this.t > ROOM_T) this.cut(); return dt; }
    if (P === 'cut') { if (yes) this.skip = true; if (a.mode !== 'garage') return 0; /* behind the black: Monaco waits for its first picture */ this.pull(dt); return dt; }
    if (P === 'road') { if (yes || inp.nav.includes('back') || f.has('Escape')) this.skip = true; if (this.t > 3.6) $('film-card').className = ''; if (this.skip) { a.drive.play({ speed: CRUISE, shots: [LAST], to: -12 }); this.ask(); } else if (this.t > ROAD_T) this.ask(); }
    else if (P === 'ask') {
      if (this.t > .35) { const n = SPEEDS.length, go = (d) => this.point((this.i + d + n) % n); for (const q of inp.nav) if (q === 'left' || q === 'up') go(-1); else if (q === 'right' || q === 'down') go(1); if (f.has('ArrowLeft') || f.has('ArrowUp')) go(-1); if (f.has('ArrowRight') || f.has('ArrowDown')) go(1); const trig = (inp.pad?.b[7] || 0) > .6; if (!trig) this.armed = true; for (let i = 0; i < n; i++) if (f.has('Digit' + (i + 1)) || f.has('Numpad' + (i + 1))) return this.choose(i), dt * SLOW; if (yes || (trig && this.armed)) this.choose(this.i); }
    } else if (P === 'out') { a.drive.film = null; if (this.k < .012) this.end(); }
    const to = this.phase === 'ask' ? 1 : 0; this.k = damp(this.k, to, to ? 5.5 : 3.6, dt); a.post.fx.slow = smooth(0, 1, this.k); a.audio.slow(this.k); if (P === 'ask' && a.drive.rig.list) a.drive.rig.k += dt * .16; /* the camera keeps gliding while the world almost stands still */ return dt * lerp(1, SLOW, smooth(0, .8, this.k));
  }
  /** Garage: engine, lights, doors and the car rolling out. */
  pull(dt) {
    const a = this.app, c = a.car, t = this.t, e = a.eng; if (!this.lit && t > .25) { this.lit = true; if (!e.running) e.start(); c.lights.low = 1; c.updateLights(G.uNight.value); }
    const go = Math.max(0, t - START); this.gas = e.running ? (t > 1.35 && t < 1.65 ? .5 : go ? .16 + .10 * smooth(0, 2, go) : 0) : 0; this.z = .5 * PULL * go * go; a.garage.door(smooth(DOOR[0], DOOR[1], t)); if (!this.sound && t > DOOR[0]) { this.sound = true; a.audio.puff?.(240, 420, 1.7, .05, 1.2, a.audio.game); }
    const r = c.root; r.position.set(a.GP.x, a.GP.y, a.GP.z + this.z); c.body.rotation.x = -.006 * smooth(0, .5, go); c.wheels.forEach((w) => { w.spin.rotation.x = this.z / w.a.T; }); r.updateMatrixWorld(true); a.garage.placeContact(r); a.arms.update(dt || .016, 0);
  }
  /** Garage camera. Returns true on the first picture of a shot. */
  lens(cam, fx) {
    let t = this.t, i = 0; while (i < ROOM.length - 1 && t > ROOM[i].T) t -= ROOM[i++].T; const s = ROOM[i], k = smooth(0, 1, clamp(t / s.T, 0, 1)) * .6 + clamp(t / s.T, 0, 1) * .4, o = this.app.GP, mix = (v, q) => v.set(lerp(q[0][0], q[1][0], k) + o.x, lerp(q[0][1], q[1][1], k) + o.y, lerp(q[0][2], q[1][2], k) + o.z), cut = i !== this.shot; this.shot = i;
    mix(this.p, s.p); if (s.car) this.l.set(o.x + .25, o.y + .58, o.z + this.z + 1.2); else mix(this.l, s.l); cam.position.copy(this.p); cam.up.set(0, 1, 0); cam.lookAt(this.l); cam.clearViewOffset(); cam.near = .1; cam.fov = lerp(...s.fov, k) * (innerWidth < innerHeight ? 1.5 : 1); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); fx.dof = s.car ? .009 : .016; fx.focus = Math.max(.6, this.p.distanceTo(this.l) - (s.car ? .7 : .2)); fx.cut = cut; return cut;
  }
  /** Black, then Monaco with the car already on its way. */
  async cut() {
    const a = this.app; this.phase = 'cut'; const hurry = this.skip; this.skip = false; try { await a.toDrive(this.spot, { back: hurry ? 20 : ROAD_T * CRUISE - 12, speed: CRUISE, shots: hurry ? [LAST] : ROAD, go: () => this.roll(hurry) }); } catch (e) { console.error('The film stopped', e); document.body.classList.remove('film'); if (a.mode === 'drive') a.drive.take(0); else a.park(); this.end(); }
  }
  /** First picture of Monaco. */
  roll(hurry) {
    const a = this.app; this.phase = 'road'; this.t = 0; this.dev = null; if (hurry) this.ask(); else { $('film-card').innerHTML = `<b>${html(a.drive.street.split(' · ')[0] || 'Monaco')}</b><span>${html(a.carId === 'rs6' ? 'Audi RS6 Avant' : 'Lamborghini Aventador SVJ')}, ${a.sky.T.clock}</span>`; $('film-card').className = 'on'; }
  }
  ask() { const a = this.app; if (this.phase === 'ask') return; if (a.drive.rig.shotName !== LAST.id) a.drive.rig.play([LAST]); this.phase = 'ask'; this.t = 0; this.armed = false; $('film-card').className = ''; $('film-skip').hidden = true; $('ask').hidden = false; this.point(0, true); this.label(); a.audio.tone(92, 1.1, .30, a.audio.uiBus, .45); a.input.rumble(.5, .2, 160); }
  point(i, quiet) { if (this.phase !== 'ask') return; if (!quiet && i !== this.i) this.app.audio.ui('move'); this.i = i; this.btn.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); this.btn[i].focus({ preventScroll: true }); }
  /** The player has chosen: the car takes that speed and the wheel is theirs. */
  choose(i) {
    if (this.phase !== 'ask') return; const a = this.app; this.i = i; this.phase = 'out'; this.t = 0; $('ask').hidden = true; document.activeElement?.blur(); a.audio.ui('big'); a.audio.tone(70, .5, .22, a.audio.uiBus, 2.2); a.input.rumble(.8, .5, 200); a.drive.take(SPEEDS[i].kmh / 3.6); document.body.classList.remove('film'); a.ui.flash();
  }
  end() { const a = this.app; this.phase = null; this.k = 0; a.post.fx.slow = 0; a.audio.slow(0); this.root.hidden = true; a.ui.hint(); }
  /** What to press, for the device in use. */
  label() { const I = this.app.input, B = I.bind, pad = I.last === 'pad', touch = I.last === 'touch' || this.app.ui?.isTouch; this.dev = I.last; $('film-skip').textContent = touch ? 'Passer' : `Passer (${pad ? B.padName('b0') : 'Entrée'})`; $('ask-h').textContent = touch ? '' : pad ? `Stick gauche pour choisir, ${B.padName('b0')} pour valider` : 'Touches 1, 2, 3, ou flèches puis Entrée'; }
}
