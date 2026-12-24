// Driving session: ties input, physics, car animation, cameras, traffic, effects and sound together.
import { THREE, G, Q, clamp, lerp, damp, smooth, load, save } from './core.js';
import { Vehicle } from './physics.js';
import { Traffic } from './traffic.js';
import { FX } from './fx.js';
import { Controls } from './controls.js';
import { Rig, CAMS } from './cameras.js';
import { Easy, laneHelp } from './sim/easy.js';
import { LAMP } from './road.js';
export { CAMS };
const V = THREE.Vector3;
export const SPOTS = [{ id: 'port', n: 'Port Hercule', s: 1440 }, { id: 'casino', n: 'Monte-Carlo', s: 40 }, { id: 'corniche', n: 'Basse Corniche', s: 5250 }, { id: 'eze', n: 'Èze', s: 11950 }, { id: 'grande', n: 'Grande Corniche', s: 13700 }, { id: 'turbie', n: 'La Turbie', s: 15700 }, { id: 'descente', n: 'Descente sur Monaco', s: 20050 }];
export class Drive {
  constructor(app) {
    this.app = app; this.ctl = new Controls(app); const w = app.world; this.R = w.road; this.v = new Vehicle(w.road); this.traffic = new Traffic(w.road, w.props); this.fx = new FX(); this.group = new THREE.Group(); this.group.add(this.traffic.group, this.fx.group); app.scene.add(this.group); this.group.visible = false; this.rig = new Rig(this); this.t = 0; this.wheelA = 0; this.pops = 0; this.auto = load('auto', true); this.lightsOn = null; this.street = ''; this.pd = 1; this.expK = 1; this.dist = 0; this.dash = {}; Object.assign(this.v.modeIds, load('modes', {})); this.v.custom = load('custom', {}); this.ez = new Easy(); this.easy = load('easy', true); this.help = load('help', true);
    this.spot = new THREE.SpotLight(0xf3f0ea, 0, 120, .50, .85, 1.6); this.spot.target.position.set(0, 0, 40); this.spot.name = 'headlight'; this.wm = new THREE.Matrix4(); this.box = { inv: new THREE.Matrix4(), half: new V(1.25, .74, 2.85) }; this.off = new THREE.Matrix4().makeTranslation(0, -.80, 0); this.makeRoute();
  }
  get camId() { return this.rig.id; }
  makeRoute() { const p = new Path2D(), R = this.R; for (let i = 0; i <= R.M; i += 4) { const k = R.i(i); i ? p.lineTo(R.x[k], R.z[k]) : p.moveTo(R.x[k], R.z[k]); } this.route = p; }
  /** Put the car on the road. The engine comes as the garage left it: running, or off with the driver to start it. */
  begin(car, s, dir = 1, eng) {
    const a = this.app, v = this.v; this.car = car; this.ez.reset(); car.cluster.route = this.route; v.setCar(car.type, car.power, car.spec); if (!this.auto) v.auto = false; if (eng?.live) { v.engine = v.box.E = eng; eng.ev.length = 0; } a.audio.setEngine(v.engine); this.group.visible = true; car.body.add(this.spot, this.spot.target); const f = car.spec.f; this.spot.position.set(0, .66, f.z + .75); this.spot.target.position.set(-.4, -.6, f.z + 32); this.fx.cu.t.value = a.garage.conTex; this.fx.cu.m.value.copy(a.garage.conVP); car.root.add(this.fx.decal); this.fx.decal.position.y = .012; this.t = 0; this.lightsOn = null; this.move(s, dir);
  }
  /** Same car, same engine state, another place. */
  move(s, dir = 1) { const v = this.v, u = this.app.world.terrain.u; v.wet = G.uWet.value > .3 ? 1 : 0; this.dir = this.pd = dir; v.place(s, 1.9, dir); this.traffic.reset(s); this.fx.clear(); this.wheelA = 0; this.rig.snap = true; u.uTc.value = this.R.tunnelPath(v.P.i, this.pd, u.uTn.value); this.sync(0); this.camera(0, true); }
  end() { this.group.visible = false; for (const a of G.uLamps.value) a.w = 0; G.uTail.value = 0; this.app.world.terrain.u.uTc.value = 0; const c = this.car; if (!c) return; c.body.remove(this.spot, this.spot.target); c.root.remove(this.fx.decal); c.body.rotation.set(0, 0, 0); c.body.position.y = -(c.cfg.height || 0) / 100; c.setSteer(0); c.wheels.forEach((w) => { w.hub.position.y = w.a.y; w.steer.rotation.y = 0; }); Object.assign(c.lights, { low: 0, brake: 0, left: 0, right: 0, rev: 0, high: 0, drl: 1 }); this.ctl.reset(); }
  say(t, ms) { this.app.ui?.toast(t, ms); }
  /** Buttons and paddles. Every refusal says why. */
  commands(inp) {
    const v = this.v, arms = this.app.arms; const ez = this.easy; if (inp.start && !ez) { const why = v.button(inp.brake); if (why) this.say(why); }
    if (inp.up || inp.down) { arms.flick(!!inp.up); this.app.audio.event('paddle', inp.up ? 1 : -1); if (!ez || (v.sel === 'D' && !(inp.down && v.gear === 1 && v.speed < 2))) v.paddle(inp.up ? 1 : -1); } if (!ez) for (const k of ['D', 'N', 'R', 'P']) if (inp['sel' + k]) v.select(k);
    if (inp.auto && v.setAuto(!v.auto)) { this.auto = v.auto; save('auto', this.auto); this.say(v.auto ? 'Boîte automatique' : 'Boîte manuelle, palettes'); } if (inp.mode) this.setMode(); if (inp.esc) { v.nextEsc(); this.say({ on: 'ESC actif', sport: 'ESC Sport', off: 'ESC désactivé' }[v.esc]); }
    if (inp.cam) { this.rig.next(); this.say('Caméra : ' + this.rig.name); } if (inp.cine) { this.rig.cinema(); this.say('Caméra : ' + this.rig.name); }
    if (inp.lights) { const on = this.lightsOn ?? this.autoLight; if (on && !this.ctl.high && inp.last === 'pad') this.ctl.high = true; else { this.lightsOn = !on; this.ctl.high = false; } } this.ctl.read(inp, this.wheelA); if (inp.reset) { v.place(v.P.s, 1.9, this.pd); this.rig.snap = true; this.say('Véhicule replacé'); }
  }
  setEasy(on) { this.easy = on; save('easy', on); this.ez.reset(); }
  setHelp(on) { this.help = on; save('help', on); }
  setMode(id) { const v = this.v, m = id ? v.setMode(id) : v.nextMode(); save('modes', v.modeIds); this.say('Mode ' + m.n); return m; }
  setCam(id) { this.rig.use(id); }
  update(dt, inp) {
    const v = this.v, a = this.app; this.t += dt; this.commands(inp); let go = inp; v.lc.easy = this.easy; if (this.easy) { go = this.ez.update(dt, inp, v); if (this.help && v.launch === 'off') go.steer = laneHelp(v, this.R, this.pd, go.steer, .8); } v.step(dt, go); this.dist += v.speed * dt;
    const P = v.P, fw = Math.sin(v.yaw) * P.tx + Math.cos(v.yaw) * P.tz; if (v.speed > 2) this.pd = fw > 0 ? 1 : -1; this.traffic.update(dt, { s: P.s, lat: P.lat, v: v.speed, x: v.x, z: v.z }, this.pd); this.traffic.collide(v);
    { const u = a.world.terrain.u; u.uTc.value = this.R.tunnelPath(P.i, this.pd, u.uTn.value); } this.sync(dt); this.effects(dt, inp); this.camera(dt, false, inp); this.sound(dt, inp);
  }
  /** One reading of the car, shared by the cluster, the head-up display and the sound. */
  instruments(dt) {
    const v = this.v, c = this.car, e = v.engine, L = c.lights, d = this.dash, t = Math.max(0, e.torque), low = this.ctl.fuel < .12; this.torqueNow = damp(this.torqueNow || 0, e.running ? t : 0, 12, dt); this.powerNow = this.torqueNow * v.rpm / 7023;
    return Object.assign(d, { state: e.state, since: e.t, rpm: v.rpm, speed: v.kmh, gear: v.gearLabel, sel: v.sel, auto: v.auto, shifting: v.box.shifting, redline: v.D.red, idle: v.D.idle, mode: v.mode.n, modeId: v.mode.id, esc: v.esc, abs: v.abs, tc: v.tcs, esp: v.escOn, launch: v.launch, launchRpm: v.lc.rpm, epb: v.epb, belt: false, power: this.powerNow, torque: this.torqueNow, gx: v.gx, gz: v.gz, boost: v.boost * (c.type === 'rs6' ? 1.5 : 0), time: this.app.sky.T.clock, odo: v.odo, x: v.x, z: v.z, yaw: v.yaw, street: this.street, left: L.left, right: L.right, low: L.low > .5, high: L.high > .5, hazard: this.ctl.hazard, oil: this.ctl.oil, cool: this.ctl.cool, fuel: this.ctl.fuel, amb: this.ctl.amb, pmax: c.power.hp, tmax: c.power.nm, warn: this.ctl.cool > 118 ? 'Eau trop chaude' : this.ctl.oil > 138 ? 'Huile trop chaude' : low ? 'Carburant bas' : v.temp[0] > 760 ? 'Freins surchauffés' : '' });
  }
  /** What the driver should do next, in words, or nothing once the car is under way. */
  coach(n) {
    const v = this.v, e = v.engine, L = v.launch; if (this.easy) { if (L === 'armed') return 'Launch Control : régime en montée'; if (L === 'ready') return `Launch Control prêt : lâche ${n('brake')}`; if (L === 'go') return 'Launch Control actif'; if (this.app.ui?.demo?.on) return ''; if (e.state === 'stalled') return `Moteur calé : appuie sur ${n('gas')}`; if (e.state === 'off' || e.state === 'ignition') return `Appuie sur ${n('gas')} pour partir`; return ''; } if (L === 'armed') return 'Launch Control : régime en montée'; if (L === 'ready') return 'Launch Control prêt : lâche le frein'; if (L === 'go') return 'Launch Control actif'; if (v.lc.why && v.speed < .4 && v.brake > .45 && v.throttle > .88) return 'Launch Control : ' + v.lc.why;
    if (e.state === 'stalled') return `Moteur calé. Frein (${n('brake')}) et démarrage (${n('start')})`; if (e.state === 'off' || e.state === 'ignition') return `Maintiens le frein (${n('brake')}) et démarre (${n('start')})`; if (e.state === 'starting') return ''; if (e.state === 'stopping') return '';
    if ((v.sel === 'P' || v.sel === 'N') && v.speed < 1) return `Maintiens le frein, palette droite (${n('up')}) pour D, gauche (${n('down')}) pour R`; if (v.sel === 'D' && v.speed < .5 && v.throttle < .05 && this.t > 4 && v.odo < .02) return `Accélère (${n('gas')})`; return '';
  }
  sync(dt) {
    const v = this.v, o3 = v.view, c = this.car, s = c.spec, D = v.D, r = c.root; const o = s.f.z - D.a, sn = Math.sin(o3.yaw), cs = Math.cos(o3.yaw); r.rotation.order = 'YXZ'; r.position.set(o3.x - sn * o, o3.y + Math.sin(o3.np) * -o, o3.z - cs * o); r.rotation.set(-o3.np, o3.yaw, o3.nr); const b = c.body; b.rotation.set(o3.pitch, 0, o3.roll);
    const n = this.t, buzz = smooth(2, 40, v.speed) * .0009 + (v.rough > .2 ? v.rough * .006 * smooth(1, 14, v.speed) : 0), shiver = v.engine.live && v.rpm > 60 ? .0004 * smooth(1800, 300, v.rpm) * (v.engine.running ? 1 : 3) : 0; b.position.y = -(c.cfg.height || 0) / 100 + o3.heave + Math.sin(n * 71) * (buzz + shiver) + Math.sin(n * 47.3) * buzz; b.rotation.z += Math.sin(n * 63) * shiver * 1.6;
    c.wheels.forEach((w, i) => { const lx = i < 2 ? D.a : -(D.L - D.a), ly = (i % 2 ? -1 : 1) * D.tw / 2; const pl = o3.y + Math.sin(o3.np) * lx + Math.sin(o3.nr) * ly; w.hub.position.y = damp(w.hub.position.y, w.a.y + clamp(v.wh[i] - pl, -.06, .06), 40, dt); w.steer.rotation.y = i < 2 ? o3.steer : o3.steerR; w.spin.rotation.x = (w.spin.rotation.x + o3.w[i] * dt) % (Math.PI * 2); });
    const tgt = 2.9 * Math.tanh(o3.steer * D.str / 2.9); this.wheelA = damp(this.wheelA, tgt, 15, dt || 1); /* true ratio around the centre, held under half a turn at full lock: a stick goes from side to side far faster than two hands */ c.setSteer(this.wheelA); r.updateMatrixWorld(true); this.app.arms.update(dt || .016, this.wheelA); this.box.inv.copy(c.body.matrixWorld).invert().premultiply(this.off); G.uCarPos.value.copy(r.position); G.uCarDir.value.set(sn, 0, cs);
    const night = G.uNight.value, live = v.engine.live; this.autoLight = live && (night > .3 || !!v.P.tun || G.uWet.value > .3); const on = this.lightsOn ?? this.autoLight; const L = c.lights; L.drl = damp(L.drl, live ? 1 : 0, 9, dt || 1); L.low = damp(L.low, on ? 1 : 0, 12, dt || 1); this.ctl.step(dt, L, { kw: v.engine.running ? (this.powerNow || 0) * .7355 : 0, speed: v.speed, on: L.low, tank: c.type === 'rs6' ? 73 : 85 }); L.brake = v.brake > .03 || v.lc.holding ? 1 : 0; L.rev = v.sel === 'R' && live ? 1 : 0; c.updateLights(Math.max(night, v.P.tun ? .6 : 0)); this.spot.intensity = L.low * (night > .3 || v.P.tun ? 1350 : 160) * (1 + L.high * 1.9); this.spot.angle = .50 + L.high * .08; this.spot.distance = 120 + L.high * 170; this.spot.target.position.y = -.6 + L.high * .75; this.spot.visible = true;
    this.lamps(night, L);
    if (this.t - (this.st ?? -9) > .5 || this.t < (this.st || 0)) { this.st = this.t; this.street = this.R.place(v.P.i); } c.cluster.update(dt, this.instruments(dt));
  }
  /** The six lamps nearest to the car, where the road draws them: posts alternate sides every 26 m, tunnel lights hang in two rows every 8 m. */
  lamps(night, L) {
    const R = this.R, v = this.v, P = v.P, A = G.uLamps.value, tun = !!P.tun, q = this._lp ||= new V(); G.uTail.value = (L.low * .10 * Math.max(night, tun ? .6 : 0) + L.brake * .9) * lerp(.35, 1, Math.max(night, G.uWet.value * .5, tun ? .8 : 0)); G.uLampCol.value.setRGB(1, tun ? .80 : .72, tun ? .55 : .42);
    for (let i = 0; i < 6; i++) { const a = A[i]; if (tun) { const n = Math.floor(P.s / 8) + (i >> 1) - 1; R.pos(n * 8 + 4, i & 1 ? 2.4 : -2.4, q); a.set(q.x, q.y + 4.6, q.z, 40); } else { const n = Math.floor(P.s / LAMP + .5) + i - 3 + (this.pd > 0 ? 1 : 0), j = R.i(Math.round(n * LAMP / 2)); R.pos(n * LAMP, (((n % 2) + 2) % 2 ? 1 : -1) * (R.w[j] / 2 + .6), q); a.set(q.x, q.y + 3.75, q.z, night > .3 && !R.tun[j] ? 107 * G.uNight.value * R.urb[j] : 0); } }
    const m = this.car.mats.plate; m.emissive.setRGB(1, .96, .9); if (m.map && m.emissiveMap !== m.map) { m.emissiveMap = m.map; m.needsUpdate = true; } m.emissiveIntensity = L.low * .10 * night;
  }
  effects(dt, inp) {
    const v = this.v, c = this.car, fx = this.fx, r = c.root; const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw); let mx = 0; const p = this._p ||= new V(); const wet = G.uWet.value;
    c.wheels.forEach((w, i) => { const sl = Math.max(Math.abs(v.slip[i]) - .10, 0) * 2.4 + Math.max(Math.abs(v.slipA[i]) - .13, 0) * 3.2; const k = clamp(sl * smooth(1.5, 7, Math.max(v.speed, Math.abs(v.w[i]) * w.a.T)), 0, 1); mx = Math.max(mx, k); const y = v.wh[i]; p.set(w.a.x * (w.left ? 1 : -1), 0, w.a.z).applyMatrix4(r.matrixWorld); if (v.rough < .5) fx.skidAt(i, p.x, y, p.z, rx, rz, k * .62 * (wet > .3 ? .15 : 1)); else fx.kl[i] = null; this.sm ||= [0, 0, 0, 0]; if (k > .22 && wet < .3 && v.rough < .5) { this.sm[i] += dt * 34 * k; while (this.sm[i] > 1) { this.sm[i]--; fx.puff(p.x + (Math.random() - .5) * .2, y + .12, p.z + (Math.random() - .5) * .2, Math.sin(v.yaw) * v.vx * .25, Math.cos(v.yaw) * v.vx * .25, .26 * k); } } else if (v.rough >= .5 && v.speed > 5) { this.sm[i] += dt * 12; if (this.sm[i] > 1) { this.sm[i] = 0; fx.puff(p.x, y + .05, p.z, 0, 0, .12, .8); } } else if (wet > .3 && v.speed > 12) { this.sm[i] += dt * v.speed * .5; if (this.sm[i] > 1) { this.sm[i] = 0; fx.puff(p.x, y + .15, p.z, Math.sin(v.yaw) * v.vx * .55, Math.cos(v.yaw) * v.vx * .55, .10, .8); } } });
    this.slip = mx; const night = G.uNight.value; const sc = G.uSunCol.value; fx.ru.uVel.value.set(Math.sin(v.yaw) * v.vx, 0, Math.cos(v.yaw) * v.vx); fx.ru.uLit.value = lerp(.5, .10, night); fx.rain.visible = wet > .3 && !v.P.tun;
    // unburnt fuel on the overrun, and the cut of a fast upshift, light up in the exhaust. How much depends on the driving mode.
    const e = v.engine, red = v.D.red, X = v.mode.exh, hot = e.running && v.rpm > red * .45; if (this.pt > .5 && v.throttle < .12 && hot && X > .3) this.pops = .5 + X * .7; this.pt = v.throttle; if (this.pops > 0) { this.pops -= dt; if (v.throttle > .3 || !hot) this.pops = 0; else if (Math.random() < dt * 13 * X * smooth(red * .42, red * .8, v.rpm)) this.bang(.4 + Math.random() * .5 * X); }
    for (const n of v.ev) { this.app.audio.event(n, n === 'hit' ? v.hit : v.throttle); if (n === 'up') { if (v.throttle > .7 && v.rpm > red * .6 && X > .5) this.bang(.7 + .4 * X); this.app.input.rumble(.5 * v.mode.sharp, .4, 70); } else if (n === 'down') { if (hot && Math.random() < X * .6) this.bang(.6); } else if (n === 'hit') { this.rig.shake = Math.max(this.rig.shake, v.hit); this.app.input.rumble(v.hit, v.hit, 160); } else if (n === 'deny') this.say(v.box.why); else if (n === 'stall') this.say('Moteur calé'); else if (n === 'fire') this.app.input.rumble(.5, .7, 220); } v.ev.length = 0; v.hit = 0;
    if (v.hitP && (v.scrape > 0 || this.rig.shake > .3)) { const h = v.hitP; if (Math.random() < .8) fx.spark(h[0], v.y + .35 + Math.random() * .3, h[1], h[2] * 2 + Math.sin(v.yaw) * v.vx * .6, 1, h[3] * 2 + Math.cos(v.yaw) * v.vx * .6, this.rig.shake > .5 ? 8 : 3); if (v.scrape <= 0) v.hitP = null; }
    const lit = lerp(.55, .05, night); fx.update(dt, [sc.r * .05 + lit, sc.g * .05 + lit, sc.b * .05 + lit]);
   
    this.app.input.rumble(clamp(mx * .5 + v.rough * .25 * smooth(2, 15, v.speed) + v.scrape * .7, 0, 1), clamp(mx * .6 + (v.abs ? .5 : 0) + (v.limiter ? .5 : 0) + inp.throttle * .06, 0, 1));
  }
  /** What the image needs to know about the car: lamps in body space, hot gas at the tips, spin of each wheel. */
  lens() {
    const c = this.car, v = this.v, L = c.lights, o = this.lx ||= { inv: new THREE.Matrix4(), lamp: new V(), lampC: new V(1, .98, .93), heat: [new THREE.Vector4(), new THREE.Vector4()], wheels: [0, 1, 2, 3].map(() => ({ m: new THREE.Matrix4(), w: 0, R: 0, W: 0 })) }, night = Math.max(G.uNight.value, v.P.tun ? .55 : 0);
    o.inv.copy(c.body.matrixWorld).invert(); o.lamp.set(c.type === 'rs6' ? .70 : .76, c.type === 'rs6' ? .70 : .60, c.spec.f.z + .62); o.low = L.low; o.high = L.high; o.tun = !!v.P.tun; o.haze = night * (.55 + 2.4 * G.uWet.value + (v.P.tun ? .3 : 0)); const e = v.engine, hot = e.running ? clamp(.22 + v.rpm / v.D.red * .5 + v.throttle * .55, 0, 1) * smooth(26, 3, v.speed) : 0;
    const x = c.exhPos || c.spec.exh; o.heat.forEach((h, i) => { const p = x[i === 0 ? 0 : x.length - 1]; const q = this._hp ||= new V(); q.set(p[0], p[1] + .05, p[2] - .22).applyMatrix4(c.body.matrixWorld); h.set(q.x, q.y, q.z, hot); }); c.wheels.forEach((w, i) => { const q = o.wheels[i]; q.m.copy(w.steer.matrixWorld); q.w = v.view.w[i]; q.R = w.a.T * 1.01; q.W = w.a.W * .62; }); return o;
  }
  bang(k) { this.app.audio.pop(k); const c = this.car, p = new V(), d = new V(0, .12, -1).transformDirection(c.body.matrixWorld); if (!this.rig.inside && this.camId !== 'hood') for (const e of c.exhPos || c.spec.exh) { if (Math.random() < .75) { p.set(...e).applyMatrix4(c.body.matrixWorld); this.fx.fire(p, d, k); } } }
  sound(dt, inp) {
    const v = this.v, a = this.app.audio, open = this.car.cfg.pack === 'roadster', id = this.camId; a.hornOn(inp.horn && v.engine.live); a.update(dt, { v, eng: v.engine, inside: this.rig.inside && !open, open, near: id === 'hood' || id === 'front' || id === 'rear', cam: this.app.camera, car: this.car.root, exh: this.car.exhPos || this.car.spec.exh, cut: this.rig.cutNow, slip: this.slip * .4, tunnel: !!v.P.tun, wall: clamp(1 - Math.min(v.P.limL + v.P.lat, v.P.limR - v.P.lat) / 9, 0, 1), rough: v.rough, scrape: v.scrape || 0, wet: G.uWet.value > .3 && !v.P.tun, sea: smooth(60, 4, v.y) * (v.P.tun ? 0 : 1) });
  }
  camera(dt, snap, inp) { this.rig.update(dt, snap, inp); const v = this.v, T = this.app.sky.T, te = v.P.tun ? lerp(1.55, .85, T.night) : 1, ce = this.camId === 'cockpit' ? 1.06 : 1; this.expK = snap ? te * ce : damp(this.expK, te * ce, v.P.tun ? 1.7 : 2.6, dt); this.app.post.exposure = T.exp * this.expK; this.app.post.fx.warm = 0; }
}
void Q;
