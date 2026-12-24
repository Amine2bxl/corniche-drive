// The car: joins engine, gearbox, driveline, tyres, brakes and suspension on a fixed clock of 240 steps a second (960 for tyres and driveline).
// `view` holds the pose interpolated for the frame being drawn. Everything the dashboard and the sound need is read from this object.
import { clamp, lerp, damp, smooth } from './core.js';
import { CARS, MODES, RPM, modeFor } from './sim/specs.js';
import { Engine, STATE } from './sim/engine.js';
import { Converter, ISR } from './sim/gearbox.js';
import { ShiftLogic, Launch, Stability } from './sim/control.js';
export { MODES, STATE };
const G0 = 9.81, H = 1 / 240, SUB = 4, AMB = 24, POSE = ['x', 'y', 'z', 'yaw', 'np', 'nr', 'pitch', 'roll', 'heave', 'steer', 'steerR'];

export class Vehicle {
  constructor(road) {
    this.road = road; this.auto = true; this.absOn = true; this.wet = 0; this.custom = {}; this.modeIds = { rs6: 'auto', svj: 'strada' }; this.P = { i: 0 }; this.Q = [{ i: 0 }, { i: 0 }, { i: 0 }, { i: 0 }]; this.ev = []; this.odo = 0;
    this.esp = new Stability(); this.logic = new ShiftLogic(); for (const k of ['w', 'kap', 'ta', 'fx', 'fy', 'slip', 'slipA', 'load', 'wh', 'dev', 'temp', 'vs']) this[k] = [0, 0, 0, 0]; this.view = { w: [0, 0, 0, 0] }; this.prev = { w: [0, 0, 0, 0] }; this.zero();
  }
  zero() { this.vx = this.vy = this.r = 0; for (const k of ['w', 'kap', 'ta', 'fx', 'fy', 'slip', 'slipA', 'dev', 'vs']) this[k].fill(0); this.steer = this.steerR = 0; this.ax = this.ay = this.gx = this.gz = 0; this.pitch = this.roll = this.heave = this.pitchV = this.rollV = this.heaveV = 0; this.throttle = this.brake = this.press = 0; this.acc = 0; this.vyw = this.ag = 0; this.hit = 0; this.scrape = 0; this.rough = 0; this.surf = 1; this.offDrag = 0; this.demand = 0; this.ala = 0; this.manT = 0; this.ref = 0; }
  setCar(type, pack, spec) {
    this.type = type; this.pack = pack; this.spec = spec; const C = this.C = CARS[type]; this.m = pack.kg + 85 + (C.body.fluids || 0); this.Iz = this.m * C.body.J * C.body.L * C.body.L / 4 * .92;
    this.engine = new Engine(C.engine, pack, pack.id === 'gintani'); this.box = new (C.gearbox.type === 'isr' ? ISR : Converter)({ ...C.gearbox, clutch: (C.gearbox.clutch || 0) * Math.max(1, pack.nm / C.engine.nm) }, this.engine); this.box.radius = spec.r.T; this.lc = new Launch(type, C);
    this.D = { L: C.body.L, a: C.body.a, tw: C.body.tw, red: C.engine.red, limit: C.engine.limit, idle: C.engine.idle, str: C.steer.ratio }; this.temp.fill(60); this.epb = true; this.esc = 'on'; this.setMode(this.modeIds[type], true); this.box.sel = C.limits.park ? 'P' : 'N'; this.box.gear = 0; this.logic.reset(); this.esp.reset(); this.auto = !this.mode.manual;
  }
  // ---- driver commands that are not pedals
  setMode(id, quiet) { const m = this.mode = this.box.mode = modeFor(this.type, id, this.custom[this.type]); this.modeIds[this.type] = id; if (!quiet || this.esc !== 'off') this.esc = m.esc; if (m.manual) this.auto = false; else if (this.wasManual) this.auto = true; this.wasManual = !!m.manual; if (!quiet) this.ev.push('mode'); return m; }
  nextMode(d = 1) { const L = MODES[this.type], i = L.findIndex((m) => m.id === this.mode.id); return this.setMode(L[(i + d + L.length) % L.length].id); }
  /** Stability control: on, sport, off. */
  setEsc(id) { this.esc = id; this.ev.push('esc'); }
  nextEsc() { this.setEsc({ on: 'sport', sport: 'off', off: 'on' }[this.esc]); }
  /** Start button: with the brake it starts the engine, without it only wakes the ignition, on a running engine it stops it. */
  button(brake = this.brake) {
    const e = this.engine; if (e.state === STATE.running || e.state === STATE.starting) { if (this.speed > 1.5) return 'Arrête la voiture'; e.stop(); if (this.C.limits.park) this.box.sel = 'P'; else this.box.sel = 'N'; this.box.engage(0); this.epb = true; return ''; }
    if (this.box.sel === 'D' || this.box.sel === 'R') this.box.select('N', 0, 0, 1); if (brake > .15) { e.start(); return ''; } e.ignition(e.state === STATE.off); return e.state === STATE.ignition ? 'Appuie sur le frein pour démarrer' : '';
  }
  /** Ready to drive at once: used by tests and by jumps to another place. */
  warm(sel = 'D') { const e = this.engine; e.state = STATE.running; e.w = e.S.idle / RPM; e.idleI = 20; this.box.sel = sel; this.box.engage(sel === 'D' ? 1 : sel === 'R' ? -1 : 0); this.epb = false; e.ev.length = 0; }
  /** Already on its way at v0 (m/s) in D, wheels, gearbox and engine turning at the matching speeds: the player takes over a car that was driving itself. */
  moving(v0) {
    this.warm('D'); this.vx = v0; this.vy = this.r = 0; const b = this.box, S = this.spec; for (let i = 0; i < 4; i++) { this.w[i] = v0 / (i < 2 ? S.f.T : S.r.T); this.slip[i] = this.slipA[i] = this.kap[i] = 0; }
    if (v0 > .5) { const ws = this.shaft; let g = 1; while (g < b.n && b.rpmIn(g + 1, ws) > this.D.idle * 1.75) g++; b.engage(g); this.engine.w = Math.max(b.rpmIn(g, ws), this.D.idle) / RPM; if ('wt' in b) { b.wt = this.engine.w; b.k = 1; } else b.closed = true; } this.logic.reset(); this.keep(this.prev); this.keep(this.view);
  }
  select(to) { const b = this.box; if (to === 'P' && !this.C.limits.park) { if (this.speed < .6) { b.select('N', 0, 0, 1); this.epb = true; this.ev.push('select'); return true; } return b.deny('Arrête la voiture'); } const ok = b.select(to, this.shaft, this.vx, this.brake); if (ok) this.epb = to === 'P'; return ok; }
  /** Selector moved by the car itself in simple driving: the brake interlock is taken care of. */
  shiftTo(to) { const b = this.box; if (b.sel === to) return true; const ok = b.select(to, this.shaft, this.vx, 1); if (ok) this.epb = false; return ok; }
  /** Paddles. At a standstill they also move the selector: right for drive, left for neutral then reverse. */
  paddle(d) { const b = this.box; if (b.sel !== 'D') { if (d > 0) return this.select('D'); return this.select(b.sel === 'N' ? 'R' : 'N'); } if (d < 0 && b.gear === 1 && this.speed < .9) return this.select('N'); if (this.auto) { this.auto = false; this.manT = 7; } else if (this.manT > 0) this.manT = 7; if (b.busy) { this.queue = { d, t: .5 }; return false; } /* pulled during a shift: kept until the gear is in */ this.queue = null; return b.request(d, this.shaft); }
  setAuto(on) { if (on && this.mode.manual) { this.box.deny('Corsa : boîte manuelle uniquement'); return false; } this.auto = on; this.manT = 0; this.ev.push('select'); return true; }
  // ---- state the instruments and the sound read
  get speed() { return Math.hypot(this.vx, this.vy); }
  get kmh() { return Math.abs(this.vx) * 3.6; }
  get rpm() { return this.engine.rpm; }
  get gear() { return this.box.gear; }
  get sel() { return this.box.sel; }
  get boost() { return this.engine.boost; }
  get limiter() { return !!this.engine.cutoff; }
  get tcs() { return this.esp.tc; }
  get abs() { return this.esp.abs; }
  get escOn() { return this.esp.esc; }
  get launch() { return this.lc.state; }
  get shaft() { const w = this.w, S = this.spec; return this.type === 'svj' ? (w[2] + w[3]) / 2 : this.C.drive.front * (w[0] + w[1]) / 2 * S.f.T / S.r.T + (1 - this.C.drive.front) * (w[2] + w[3]) / 2; }
  /** What the instruments show: P, R, N, D3, M3, or the bare number on the Lamborghini. */
  get gearLabel() { const b = this.box; if (b.sel !== 'D') return !this.C.limits.park && this.epb && b.sel === 'N' ? 'N' : b.sel; const g = b.gear || b.from || 1; return this.type === 'rs6' ? (this.auto ? 'D' : 'M') + g : String(g); }

  place(s, lat = 2, dir = 1) {
    const R = this.road, i = R.i(Math.round(s / 2)); this.zero(); this.x = R.x[i] - R.tz[i] * lat * dir; this.z = R.z[i] + R.tx[i] * lat * dir; this.yaw = Math.atan2(R.tx[i] * dir, R.tz[i] * dir); if (this.box?.sel === 'D' || this.box?.sel === 'R') { this.box.phase = null; this.box.engage(this.box.sel === 'D' ? 1 : -1); }
    R.project(this.x, this.z, i, this.P); for (const q of this.Q) q.i = i; this.y = undefined; this.np = this.nr = 0; for (let k = 0; k < 40; k++) this.ground(.05, true); this.vyw = this.ag = 0; this.ev.length = 0; this.loads(); this.keep(this.prev); this.keep(this.view);
  }
  keep(o) { for (const k of POSE) o[k] = this[k]; for (let i = 0; i < 4; i++) o.w[i] = this.w[i]; }
  /** Advance by a frame of any length. The simulation itself always moves by the same small step. */
  step(dt, inp) {
    this.acc = Math.min(this.acc + dt, .12); while (this.acc >= H - 1e-9) { this.keep(this.prev); this.tick(H, inp); this.acc -= H; }
    const k = clamp(this.acc / H, 0, 1), o = this.view, a = this.prev; for (const n of POSE) o[n] = a[n] + (this[n] - a[n]) * k; if (Math.abs(this.yaw - a.yaw) > 3) o.yaw = this.yaw; for (let i = 0; i < 4; i++) o.w[i] = this.w[i];
    const wall = this.engine.ev, bx = this.box.ev; for (const e of wall) this.ev.push(e); for (const e of bx) this.ev.push(e); wall.length = bx.length = 0;
  }
  tick(h, inp) {
    const C = this.C, S = this.spec, E = this.engine, B = this.box, M = this.mode, v = this.speed; const pedal = clamp(inp.throttle, 0, 1), brk = clamp(inp.brake, 0, 1); this.throttle = pedal; this.brake = brk; this.hand = inp.hand ? 1 : 0;
    if (this.manT > 0 && !M.manual && (this.manT -= h) <= 0) this.auto = true;
    // hydraulic pressure follows the foot in a few hundredths of a second, never at once
    this.press += (brk ** 1.35 - this.press) * (1 - Math.exp(-h / (brk ** 1.35 > this.press ? .045 : .030)));
    // steering: available lock shrinks with speed, then a mild help towards the direction of travel
    const max = lerp(C.steer.max, .055, smooth(0, 62, v) ** .52) * M.steer, beta = this.vx > 4 ? Math.atan2(this.vy, this.vx) : 0, help = { on: .60, sport: .45, off: .32 }[this.esc]; const tgt = clamp(inp.steer * max + clamp(beta, -.45, .45) * help * smooth(5, 16, v), -C.steer.max, C.steer.max), rate = (inp.analog ? 3.6 : 2.6) * M.steer; this.steer += clamp(tgt - this.steer, -rate * h, rate * h);
    const kr = lerp(-C.steer.rear * 1.0, C.steer.rear * .55, smooth(C.steer.low, C.steer.high, this.kmh)); this.steerR = clamp(this.steer * kr / C.steer.max * 1.9, -C.steer.rear, C.steer.rear);
    // launch, gear choice, demand
    if (this.queue && ((this.queue.t -= h) < 0 || B.sel !== 'D')) this.queue = null; if (this.queue && !B.busy) { const d = this.queue.d; this.queue = null; if (B.gear + d > 0) B.request(d, this.shaft); }
    const lc = this.lc.update(h, { engine: E, box: B, mode: M, esc: this.esc, v: this.vx, steer: this.steer, pedal, brake: brk, ev: this.ev }); this.logic.update(h, B, { pedal, brake: brk, ws: this.shaft, v, ay: this.ay, manual: !this.auto || lc !== 'off' && this.type === 'rs6' && this.kmh < 30 });
    let d = pedal ** M.thr; if (brk > .12 && lc === 'off' && B.sel !== 'N' && B.sel !== 'P') d *= 1 - smooth(.12, .40, brk) * (v > 2 ? 1 : .72); /* brake beats throttle, out of gear the control unit keeps torque low */ if (B.sel === 'P' || B.sel === 'N') d *= .55; this.demand = d; B.held = this.hand && v > 1 || (this.epb && this.type === 'svj') || this.lc.holding;
    // stability and traction
    const T = [S.f.T, S.f.T, S.r.T, S.r.T], mu = C.tyre.mu[0] * this.surf * (this.wet ? .72 : 1); const cut = this.esp.update(h, { mode: this.esc, vx: this.vx, vy: this.vy, r: this.r, steer: this.steer - this.steerR, wheels: this.vs, driven: [1, 1, 1, 1], mu, L: C.body.L, tw: C.body.tw, m: this.m, T: S.f.T, launch: lc === 'go' ? .105 : 0, brake: brk, kus: this.type === 'svj' ? .0024 : .0032 }); this.esp.antilock(h, this.absOn, this.press, this.vx, this.kap);
    const hold = lc === 'armed' || lc === 'ready' ? this.lc.rpm : 0; if (lc === 'go' && this.type === 'svj') { B.launch = Math.max(this.lc.rpm, 0); B.limitT = 900 - 700 * cut; } else { B.launch = 0; B.limitT = undefined; }
    this.ala = damp(this.ala, this.type === 'svj' && pedal > .6 && Math.abs(this.ay) < 3.5 && brk < .05 ? 1 : 0, 6, h); this.kcut = cut; this.loads();
    const hh = h / SUB; for (let k = 0; k < SUB; k++) this.sub(hh, d, cut, hold, T);
    this.chassis(h); this.odo += v * h / 1000; this.ground(h); this.walls();
    for (let i = 0; i < 4; i++) { const ax = i < 2 ? 0 : 1; this.temp[i] += -(this.temp[i] - AMB) * (.0045 + .00042 * v) * C.brake.area[ax] / .05 * h * 1.6; }
  }
  /** Vertical load on each wheel: static weight, springs and dampers, geometry, downforce, road shape. */
  loads() {
    const C = this.C, { L, a, h, tw } = C.body, m = this.m, b = L - a, q = this.load, U = C.susp, v = this.vx, df = .5 * 1.2 * C.aero.area * v * v, al = C.aero.ala ? 1 - .55 * this.ala : 1; const sg = clamp(1 + this.ag / G0, .25, 2.2), c = Math.cos(this.np) * sg; const st = this.ks || this.springs();
    const F = m * G0 * b / L * c + df * C.aero.cl[0] * al, Rr = m * G0 * a / L * c + df * C.aero.cl[1] * al, sp = (st.kp * this.pitch + st.cp * this.pitchV) / L - m * this.ax * h * U.dive / L, sr = (st.kr * this.roll + st.cr * this.rollV) / tw + m * this.ay * h * U.roll / tw, hv = -(st.kz * this.heave + st.cz * this.heaveV) / 4; const rf = this.type === 'rs6' ? .56 : .50;
    for (let i = 0; i < 4; i++) { const f = i < 2, left = i % 2 === 0; q[i] = Math.max(0, (f ? F : Rr) / 2 + (f ? sp : -sp) / 2 + (left ? -1 : 1) * sr * (f ? rf : 1 - rf) + hv + clamp(this.dev[i], -.05, .05) * st.kc); }
  }
  springs() { const C = this.C, U = C.susp, M = this.mode, B = C.body, ms = this.m - B.unsprung, w = 2 * Math.PI * (U.f[0] + U.f[1]) / 2, kz = ms * w * w * M.spring, z = U.z * M.damp, kp = kz * (B.L / 2) ** 2, kr = kz * (B.tw / 2) ** 2 * (1 + U.arb), Ip = ms * 1.55, Ir = ms * .36; this.kn = M.id; return this.ks = { ms, kz, cz: 2 * z * Math.sqrt(kz * ms), kp, cp: 2 * z * Math.sqrt(kp * Ip), kr, cr: 2 * z * Math.sqrt(kr * Ir), Ip, Ir, kc: kz / 4 }; }
  /** Sprung mass: dives, squats, leans and bounces on its springs. */
  chassis(h) {
    if (this.kn !== this.mode.id) this.ks = null; const s = this.ks || this.springs(), C = this.C, B = C.body, U = C.susp, d = this.dev; const bp = (d[2] + d[3] - d[0] - d[1]) / 2, br = (d[0] + d[2] - d[1] - d[3]) / 2, bz = (d[0] + d[1] + d[2] + d[3]) / 4;
    this.pitchV += ((-s.ms * this.ax * B.h * (1 - U.dive) - s.kp * (this.pitch - clamp(bp, -.06, .06) / B.L) - s.cp * this.pitchV) / s.Ip) * h; this.rollV += ((s.ms * this.ay * B.h * (1 - U.roll) - s.kr * (this.roll - clamp(br, -.06, .06) / B.tw) - s.cr * this.rollV) / s.Ir) * h; this.heaveV += (-(s.kz * (this.heave - clamp(bz, -.05, .05)) + s.cz * this.heaveV) / s.ms - this.ag) * h;
    this.pitch = clamp(this.pitch + this.pitchV * h, -.09, .09); this.roll = clamp(this.roll + this.rollV * h, -.11, .11); this.heave = clamp(this.heave + this.heaveV * h, -.075, .07); if (Math.abs(this.heave) > .069) this.heaveV *= .5;
  }
  /** Tyres, brakes and driveline. */
  sub(h, demand, cut, hold, T) {
    const C = this.C, S = this.spec, B = C.body, m = this.m, b = B.L - B.a, E = this.engine, X = this.box, M = this.mode, D = C.drive, v = Math.hypot(this.vx, this.vy), q = this.load, w = this.w, tr = B.tw / 2, svj = this.type === 'svj';
    // engine and gearbox
    const I = C.tyre.I, J = 2 * I[0] * (svj ? .3 : 1) + 2 * I[1], ws = this.shaft; const { tin, tout } = X.step(h, ws, J, demand, this.vx, this.tl || 0); E.step(h, demand, tin, { cut: Math.max(X.cut, cut), hold, blip: X.blip, drive: X.gear !== 0 }); this.tout = tout;
    // front and rear shares
    const vf = (w[0] + w[1]) / 2 * T[0], vr = (w[2] + w[3]) / 2 * T[2], share = clamp(D.front + M.front, D.min, D.max), at = Math.abs(tout); let Tf = tout * share + clamp((vr - vf) * D.lock * 4, -at * .35 - 120, at * .35 + 120); if (at > 1) Tf = Math.sign(tout) * clamp(Tf * Math.sign(tout), (svj ? 0 : .15) * at, D.max * at); let Tr = tout - Tf; if (svj) Tf *= T[0] / T[2];
    let dr = 0; if (D.rear === 'lsd') dr = clamp((w[2] - w[3]) * 260, -(140 + .38 * Math.abs(Tr)), 140 + .38 * Math.abs(Tr)); else { const want = clamp((this.vx * (this.steer - this.steerR) / (B.L + .0026 * v * v) - this.r) * 2600 + this.steer * 1500 * smooth(4, 14, v), -1300, 1300) * M.vector * (.35 + .65 * clamp(this.throttle * 1.5, 0, 1)); dr = -want + clamp((w[2] - w[3]) * 60, -180, 180); }
    const drv = this._d ||= [0, 0, 0, 0]; drv[0] = drv[1] = Tf / 2; drv[2] = (Tr - dr) / 2; drv[3] = (Tr + dr) / 2; let Fx = 0, Fy = 0, Mz = 0, tl = 0; const mu0 = this.surf * (this.wet ? .72 : 1), park = this.epb || X.sel === 'P', Bm = C.brake.max, tot = q[0] + q[1] + q[2] + q[3] + 1;
    for (let i = 0; i < 4; i++) {
      const f = i < 2, left = i % 2 === 0, ax = f ? 0 : 1, lx = f ? B.a : -b, ly = left ? tr : -tr, Ti = T[i], ang = f ? this.steer * (1 + (left ? 1 : -1) * this.steer * .10) : this.steerR, c = Math.cos(ang), s = Math.sin(ang), ux = this.vx - this.r * ly, uy = this.vy + this.r * lx, wx = ux * c + uy * s, wy = uy * c - ux * s, aw = Math.abs(wx);
      // slip builds up over a short rolling distance: this is also what holds the car still on a slope
      const vs = this.vs[i] = w[i] * Ti - wx; let kap = (this.kap[i] + h * vs / .22) / (1 + h * aw / .22), ta = (this.ta[i] - h * wy / .30) / (1 + h * aw / .30); kap = this.kap[i] = clamp(kap, -1.6, 1.6); ta = this.ta[i] = clamp(ta, -1.6, 1.6); const slow = smooth(3.5, .4, aw), ke = kap + vs * .012 / .22 * slow, al = Math.atan(ta - wy * .02 / .30 * slow); this.slip[i] = kap; this.slipA[i] = al;
      const kp = C.tyre.kp, ap = C.tyre.ap[ax], sg = Math.hypot(ke / kp, al / ap), N = q[i], mu = C.tyre.mu[ax] * mu0 * (1 - C.tyre.sens * (N - 4800)), z = 1.35 * sg, F = mu * N * Math.sin(1.50 * Math.atan(z - .10 * (z - Math.atan(z)))); const fx = sg > 1e-5 ? F * (ke / kp) / sg : 0, fy = sg > 1e-5 ? F * (al / ap) / sg : 0; this.fx[i] = fx; this.fy[i] = fy;
      // brakes: pedal, ABS factor, stability control, parking brake, fade when the discs glow
      const fade = 1 - .38 * smooth(720, 1050, this.temp[i]), ideal = this.absOn ? clamp((q[0] + q[1]) / tot, .55, .80) : C.brake.bias + .10, share = f ? ideal : 1 - ideal; let Bt = (this.press * Bm * share / 2 * this.esp.p[i] * (this.lc.holding ? 1.9 : 1) + this.esp.br[i]) * fade; if (!f && this.hand) Bt = Math.max(Bt, 3600); if (!f && park) Bt = Math.max(Bt, 5200);
      const k = h / I[ax]; let wn = w[i] + (drv[i] - fx * Ti) * k; const db = Bt * k; this.temp[i] += Math.min(Bt, Math.abs(wn) / k) * Math.abs(w[i]) * h / (C.brake.mass[ax] * 900); wn = Math.abs(wn) <= db ? 0 : wn - Math.sign(wn) * db; w[i] = clamp(wn, -330, 330); tl += (fx * Ti + (w[i] ? Math.sign(w[i]) * Bt : 0)) * (svj && f ? T[0] / T[2] : 1);
      const FX = fx * c - fy * s, FY = fx * s + fy * c; Fx += FX; Fy += FY; Mz += lx * FY - ly * FX;
    }
    this.tl = tl; const A = C.aero, cd = A.cd + (A.ala ? A.ala.cd * this.ala : 0), roll = (.0115 + .00009 * v) * m * G0 * clamp(this.vx / .25, -1, 1) * smooth(0, .3, Math.abs(this.vx)); const dragF = .5 * 1.2 * cd * A.area * v * this.vx + roll + this.offDrag * this.vx * m; let ax = (Fx - dragF) / m, ay = Fy / m; if (this.kmh > this.pack.vmax && ax > 0) ax = 0; // factory speed limiter
    const gx = -G0 * Math.sin(this.np), gy = G0 * Math.sin(this.nr) * -1; this.vx += (ax + gx + this.vy * this.r) * h; this.vy += (ay + gy - this.vx * this.r) * h; this.r += Mz / this.Iz * h; this.r *= 1 - .20 * h;
    if (v < .25 && this.brake > .05 && demand < .02) { this.vy *= 1 - 6 * h; this.r *= 1 - 6 * h; }
    const kf = 1 - Math.exp(-62 * h); this.ax += (clamp(ax, -20, 20) - this.ax) * kf; this.ay += (clamp(ay, -20, 20) - this.ay) * kf; this.gx = -this.ay / G0; this.gz = this.ax / G0;
    this.yaw += this.r * h; const s = Math.sin(this.yaw), c = Math.cos(this.yaw); this.x += (s * this.vx + c * this.vy) * h; this.z += (c * this.vx - s * this.vy) * h; // forward = (sin, cos), left = (cos, -sin)
  }
  /** Height of the road under each wheel, and the plane the car rides on. */
  ground(dt, still) {
    const R = this.road, D = this.D, s = Math.sin(this.yaw), c = Math.cos(this.yaw); let rough = 0, grass = 0; R.project(this.x, this.z, this.P.i, this.P); if (Math.hypot(this.x - R.x[this.P.i], this.z - R.z[this.P.i]) > 40) R.project(this.x, this.z, -1, this.P); const b = D.L - D.a, wh = this.wh;
    for (let i = 0; i < 4; i++) { const lx = i < 2 ? D.a : -b, ly = (i % 2 ? -1 : 1) * D.tw / 2, q = this.Q[i]; q.i = this.P.i; R.project(this.x + s * lx + c * ly, this.z + c * lx - s * ly, q.i, q); const o = Math.abs(q.lat) - q.w / 2; let y = R.hAt(q); if (o > .05) { if (q.urb < .5 && !q.tun) { rough = Math.max(rough, .8); grass++; y += Math.sin(q.s * 5.1 + i) * .012 + Math.sin(q.s * 11.7) * .008; } else rough = Math.max(rough, .25); } else y += (Math.sin(q.s * .9) * .3 + Math.sin(q.s * 2.7 + q.lat) * .22 + Math.sin(q.s * 7.3) * .14) * .006; wh[i] = y; }
    this.rough = rough; this.surf = 1 - grass * .11; this.offDrag = grass * .035; const gf = (wh[0] + wh[1]) / 2, gr = (wh[2] + wh[3]) / 2, gl = (wh[0] + wh[2]) / 2, gR = (wh[1] + wh[3]) / 2, y = (gf * b + gr * D.a) / D.L, k = 1 - Math.exp(-dt * 26); this.np = lerp(this.np, Math.atan2(gf - gr, D.L), k); this.nr = lerp(this.nr, Math.atan2(gl - gR, D.tw), k);
    if (this.y === undefined) this.y = y; const y1 = lerp(this.y, y, 1 - Math.exp(-dt * 40)), vy = (y1 - this.y) / dt; this.y = y1; if (!still) { const v1 = lerp(this.vyw, vy, 1 - Math.exp(-dt * 22)); this.ag = lerp(this.ag, clamp((v1 - this.vyw) / dt, -8, 14), 1 - Math.exp(-dt * 30)); this.vyw = v1; }
    for (let i = 0; i < 4; i++) { const lx = i < 2 ? D.a : -b, ly = (i % 2 ? -1 : 1) * D.tw / 2; this.dev[i] = wh[i] - (this.y + Math.sin(this.np) * lx + Math.sin(this.nr) * ly); }
  }
  walls() { // keep the body inside the road corridor
    const R = this.road, S = this.spec, s = Math.sin(this.yaw), c = Math.cos(this.yaw), hl = S.len / 2 - .12, hw = S.wid / 2 - .03, P = this.P, q = this._q ||= {}; this.scrape = Math.max(0, this.scrape - .06);
    for (const [lx, ly] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) { const x = this.x + s * lx + c * ly, z = this.z + c * lx - s * ly; R.project(x, z, P.i, q); const lim = q.lat < 0 ? q.limL : q.limR, pen = Math.abs(q.lat) - lim; if (pen <= 0) continue; const sg = Math.sign(q.lat), nx = q.tz * sg, nz = -q.tx * sg; /* inward normal */ this.x += nx * pen; this.z += nz * pen; let vX = s * this.vx + c * this.vy, vZ = c * this.vx - s * this.vy; const rx = s * lx + c * ly, rz = c * lx - s * ly; const px = vX + this.r * rz, pz = vZ - this.r * rx; const vn = px * nx + pz * nz; if (vn < 0) { const vt = px * q.tx + pz * q.tz; const rn = rz * nx - rx * nz; const im = -(1.22) * vn / (1 / this.m + rn * rn / this.Iz); const jt = clamp(-vt * this.m * .08, -im * .32, im * .32); const jx = nx * im + q.tx * jt, jz = nz * im + q.tz * jt; vX += jx / this.m; vZ += jz / this.m; this.r += (rz * jx - rx * jz) / this.Iz; this.vx = s * vX + c * vZ; this.vy = c * vX - s * vZ; const e = -vn; if (e > .6) { this.hit = Math.max(this.hit, clamp(e / 9, .05, 1)); this.ev.push('hit'); this.hitP = [x, z, nx, nz, e, vt]; } } const vt = Math.abs(this.vx); if (vt > 2) { this.scrape = Math.min(1, vt / 25); this.hitP = [x, z, nx, nz, 1, this.vx]; } }
  }
}
