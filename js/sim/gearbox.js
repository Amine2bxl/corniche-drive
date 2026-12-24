// Two gearboxes behind one interface. Both take the engine speed and the output shaft speed and answer with two torques:
// `tin`, taken from the engine, and `tout`, given to the drive shaft.
import { RPM } from './specs.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Torque a friction clutch passes in one step: what makes both sides turn together, given the engine torque `te` and the road resistance `tl`, limited by its capacity. */
const grab = (we, wi, je, ji, te, tl, h, cap) => clamp(.4 * (we - wi) / h * (je * ji) / (je + ji) + (te * ji + tl * je) / (je + ji), -cap, cap);

class Box {
  constructor(spec, engine) { this.S = spec; this.E = engine; this.sel = 'N'; this.gear = 0; this.want = 0; this.phase = null; this.t = 0; this.dur = 0; this.since = 9; this.ev = []; this.cut = 0; this.blip = 0; this.denied = 0; this.lockup = 0; this.auto = true; }
  get n() { return this.S.gears.length; }
  /** Overall ratio of a gear, negative in reverse. */
  ratio(g = this.gear) { return g === 0 ? 0 : (g < 0 ? -this.S.reverse : this.S.gears[g - 1]) * this.S.final; }
  get shifting() { return this.phase !== null; }
  /** Engine speed (rpm) that gear g would give at this shaft speed. */
  rpmIn(g, ws) { return Math.abs(ws * this.ratio(g)) * RPM; }
  /** A shift is under way, or the last one has only just ended. */
  get busy() { return !!this.phase || this.since < this.cool; }
  deny(why) { this.denied = .8; this.why = why; this.ev.push('deny'); return false; }
  /** Paddle request, with the protections of the real units: one shift at a time, no over-rev, no lugging. */
  request(d, ws) {
    if (this.sel !== 'D') return false; if (this.busy) return false; const g = this.gear + d; if (g < 1) return false; if (g > this.n) return this.deny('Dernier rapport');
    const r = this.rpmIn(g, ws); if (d < 0 && r > this.E.S.limit * .985) return this.deny('Régime trop haut'); if (d > 0 && r < this.E.S.idle * 1.05) return this.deny('Régime trop bas'); this.begin(g); return true;
  }
  /** Selector lever. Reverse and park need a standstill, and leaving park or neutral needs the brake. */
  select(to, ws, v, brake) {
    if (to === this.sel) return true; if (to === 'P' && !this.S.park) return false; const slow = Math.abs(v) < .9; if (to === 'P' && Math.abs(v) > .6) return this.deny('Arrête la voiture'); if (to === 'R' && v > .9) return this.deny('Arrête la voiture'); if (to === 'D' && v < -1.4) return this.deny('Arrête la voiture');
    if ((this.sel === 'P' || (this.sel === 'N' && slow)) && to !== 'P' && to !== 'N' && brake < .15) return this.deny('Appuie sur le frein'); if ((to === 'D' || to === 'R') && !this.E.running) return this.deny('Moteur coupé');
    this.sel = to; this.phase = null; this.cut = this.blip = 0; let g = to === 'R' ? -1 : 0; if (to === 'D') { g = 1; while (g < this.n && this.rpmIn(g, ws) > this.E.S.red * .55) g++; } this.engage(g); this.ev.push('select'); return true;
  }
  engage(g) { this.gear = g; this.since = 0; this.k = 0; }
}

/** Audi: torque converter with lock-up clutch and eight clutch-to-clutch ratios. Drive never stops during a shift. */
export class Converter extends Box {
  constructor(spec, engine) { super({ ...spec, park: true }, engine); this.cool = .10; this.wt = 0; this.k = 0; this.r = 0; }
  begin(g) { this.from = this.gear; this.to = g; this.phase = 'overlap'; this.t = 0; this.dur = this.mode.shift * (1 + .12 * (Math.abs(g - this.gear) - 1)); this.moved = false; this.ev.push(g > this.gear ? 'upstart' : 'downstart'); }
  step(h, ws, ji, thr, v = 0, tl = 0) {
    const S = this.S, E = this.E; this.since += h; this.denied = Math.max(0, this.denied - h); let r = this.ratio(); this.cut = this.blip = 0;
    if (this.phase) { this.t += h; const p = clamp(this.t / this.dur, 0, 1), up = this.to > this.from; r = this.ratio(this.from) + (this.ratio(this.to) - this.ratio(this.from)) * smooth(.18, .94, p); // speed phase: the turbine follows a sliding ratio
      this.cut = up ? .38 * smooth(.10, .30, p) * (1 - smooth(.72, 1, p)) : 0; if (!up && p < .8) this.blip = thr < .5 ? this.rpmIn(this.to, ws) * 1.01 : 0; if (!this.moved && p > .5) { this.moved = true; this.gear = this.to; this.ev.push(up ? 'up' : 'down'); } if (p >= 1) { this.phase = null; this.since = 0; } }
    if (this.gear === 0) { this.wt += (E.w * .97 - this.wt) * (1 - Math.exp(-h * 9)); this.k = this.lockup = 0; return { tin: S.stall * .02 * E.w * E.w * .1, tout: 0 }; }
    this.k = Math.min(1, this.k + h / .28); const wt = this.wt = ws * r, nu = E.w > 5 ? clamp(wt / E.w, -1, 2) : 1; // speed ratio
    const f = nu < .7 ? 1 : nu < 1 ? 1 - ((nu - .7) / .3) ** 2 * .0 - ((nu - .7) / .3) ** 1.6 : -clamp((nu - 1) * 5, 0, 1) * .6, mu = nu < .86 ? S.ratio0 + (1 - S.ratio0) * Math.max(0, nu) / .86 : 1;
    const base = S.stall * E.w * E.w * f * this.k * (E.w * RPM < 900 && thr < .05 ? .42 : 1); // softened at idle: gentle creep
    const want = wt * RPM > (this.lockup > .5 ? S.lock * .86 : S.lock + 500 * thr) && this.gear > 0 ? 1 : 0; this.lockup += clamp(want - this.lockup, -h / .06, h / .22);
    const cap = this.lockup * 1500 * (this.phase ? .8 : 1), lc = cap > 1 ? grab(E.w, wt, E.S.inertia, ji / (r * r) + .05, E.torque - base, tl / r - base * mu, h, cap) : 0; return { tin: base + lc, tout: (base * mu + lc) * r * S.eff ** Math.sign(base + lc || 1) };
  }
}

/** Lamborghini: single dry clutch, seven gears on independent shifting rods. Drive stops, the gear changes, the clutch bites. */
export class ISR extends Box {
  constructor(spec, engine) { super(spec, engine); this.cool = .06; this.k = 0; this.launch = 0; }
  begin(g) { this.from = this.gear; this.to = g; this.phase = 'open'; this.t = 0; this.dur = this.mode.shift; this.ev.push(g > this.gear ? 'upstart' : 'downstart'); }
  step(h, ws, ji, thr, v = 0, tl = 0) {
    const S = this.S, E = this.E, M = this.mode; this.since += h; this.denied = Math.max(0, this.denied - h); this.cut = this.blip = 0; let cap = S.clutch;
    if (this.phase) { // open 25 %, change 35 %, then the clutch bites. The rest of the speed difference is burnt in the clutch: that is the kick.
      this.t += h; const p = this.t / this.dur, up = this.to > this.from, tgt = this.rpmIn(this.to, ws); this.cut = up ? 1 : 0; if (!up) this.blip = tgt * 1.015;
      if (this.phase === 'open') { cap *= Math.max(0, 1 - p / .25); if (p >= .25) { this.phase = 'change'; this.gear = 0; this.ev.push('out'); } }
      if (this.phase === 'change') { cap = 0; if (p >= .60) { this.phase = 'bite'; this.gear = this.to; this.ev.push(up ? 'up' : 'down'); } }
      if (this.phase === 'bite') { const q = (p - .60) / .40, near = Math.abs(E.rpm - tgt) < 90; cap = S.clutch * (.16 + .84 * M.sharp) * clamp(q, 0, 1) ** (1.6 - .8 * M.sharp); this.cut = up ? Math.max(1 - smooth(.35, 1, q), clamp((E.rpm - tgt - 60) / 240, 0, 1)) : 0; this.k = cap / S.clutch; if ((q >= 1 && near) || p > 1 + .30 / Math.max(this.dur, .1)) { this.phase = null; this.since = 0; } }
    }
    const r = this.ratio(); if (this.gear === 0) { this.k = 0; this.slip = 0; return { tin: 0, tout: 0 }; }
    const wi = ws * r, ri = wi * RPM, idle = E.S.idle; this.slip = E.w - wi; let tc;
    // pulling away: the clutch slips so that the engine stays at a speed chosen by the pedal
    const away = Math.abs(this.gear) === 1 || this.gear === 2, need = idle * 1.18, rv = Math.min(ri, Math.abs(v * r / this.radius) * RPM * 1.12 + 60); if (this.closed && thr > .3 && rv < need) this.closed = false; if (this.held || (!this.phase && away && !this.closed && (ri < need || thr > .3 || this.launch))) {
      this.closed = false; const go = thr > .015 ? smooth(.0, .12, thr) : 0, goal = (this.launch || idle * 1.12 + thr * E.S.red * .25) / RPM; tc = this.held ? 0 : clamp(Math.max(0, E.torque) * .96 + (E.w - goal) * 9, 0, S.clutch) * go; if (this.limitT !== undefined && this.launch) tc = Math.min(tc, this.limitT); if (E.w < wi && !this.held) tc = 0; this.k = tc / S.clutch; if (E.w - wi < 8 && rv > need * .95) this.closed = true; if (E.rpm < idle * .8) tc = 0;
    } else { if (ri < E.rpm) cap *= smooth(idle * .70, idle * .95, E.rpm) * (this.phase ? smooth(idle * .80, idle * 1.05, ri) : 1); /* the clutch actuator never drags the engine below idle, even in the middle of a shift */ if (!this.phase) { this.closed = true; this.k += clamp(1 - this.k, 0, h / .08); cap *= this.k; } if (ri < idle * .80 && !this.phase) { cap = 0; this.closed = false; this.k = 0; } tc = cap > 0 ? grab(E.w, wi, E.S.inertia, ji / (r * r) + .02, E.torque, tl / r, h, cap) : 0; }
    return { tin: tc, tout: tc * r * S.eff ** Math.sign(tc || 1) };
  }
}
