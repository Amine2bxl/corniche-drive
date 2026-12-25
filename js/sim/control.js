// Electronics: automatic gear choice, launch control, ABS, traction and stability control. They only ask: the engine, gearbox and brakes do the work.
import { RPM } from './specs.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Automatic gear choice from pedal, speed, brake, mode, lateral load and kickdown. */
export class ShiftLogic {
  constructor() { this.reset(); }
  reset() { this.hold = 0; this.pp = 0; this.kick = false; this.lp = 0; }
  update(h, box, { pedal, brake, ws, v, ay, manual }) {
    const E = box.E, M = box.mode, red = E.S.red, idle = E.S.idle, isr = box.S.type === 'isr'; this.hold = Math.max(0, this.hold - h); const rate = (pedal - this.pp) / h; this.pp = pedal; this.lp += (pedal - this.lp) * (1 - Math.exp(-h / (pedal > this.lp ? .06 : .55))); // the map forgets a lifted pedal slowly
    if (rate < -3 && M.map > .5 && v > 12) this.hold = 1.6; if (box.sel !== 'D' || box.shifting) return; const g = box.gear, now = box.rpmIn(g, ws); if (g < 1) return;
    if (g > 1 && now < idle * (isr ? 1.35 : 1.25) && box.since > .15) { let t = g - 1; while (!isr && t > 1 && box.rpmIn(t, ws) < idle * 1.6) t--; box.begin(t); return; } // never lug, even in manual
    this.kick = pedal > .94; if (manual) return; const l = smooth(.10, .88, this.lp), low = lerp(isr ? 2500 : 1650, isr ? 5200 : 3300, M.map), up = lerp(low, red * (M.map > .5 ? .985 : .965), l ** lerp(1.25, .8, M.map)), lead = E.torque > 0 && !isr ? Math.max(0, this.dr || 0) * M.shift * .30 : 0;
    this.dr = this.dr === undefined ? 0 : this.dr + ((now - (this.last ?? now)) / h - this.dr) * (1 - Math.exp(-h * 12)); this.last = now; const dn = Math.max(lerp(isr ? 1500 : 1080, isr ? 2700 : 1900, M.map), lerp(0, red * .52, l * (.45 + .4 * M.map)), brake > .1 ? lerp(0, red * .60, M.map * smooth(.1, .8, brake)) : 0);
    if (box.since < (isr ? .22 : .16) + (this.kick ? 0 : .20)) return;
    if (this.kick && g > 1) { let t = g; while (t > 1 && box.rpmIn(t - 1, ws) < red * .84) t--; if (t < g && box.since > .3) { box.begin(isr ? g - 1 : t); this.hold = .4; return; } }
    if (g < box.n && Math.max(now, E.rpm * (box.closed === false ? 0 : 1)) + lead > up && now > up * .80 && brake < .25) { const far = now > red * .96; if (far || (this.hold <= 0 && Math.abs(ay) < lerp(8, 4.5, M.map) && box.rpmIn(g + 1, ws) > dn * 1.12)) { box.begin(g + 1); return; } }
    if (g > 1 && now < dn && box.rpmIn(g - 1, ws) < Math.min(red * .88, up * .97)) box.begin(g - 1);
  }
}

/** Launch control. The driver holds the brake and floors the throttle; the system holds the engine speed, then manages wheel slip. */
export class Launch {
  constructor(type, spec) { this.type = type; this.rpm = spec.limits.launch; this.reset(); }
  reset() { this.state = 'off'; this.t = 0; this.why = ''; this.left = 9; }
  /** Why the system refuses, in the order the driver would fix it. */
  check({ engine, box, mode, esc, v, steer, manual }) {
    if (!engine.running) return 'Moteur coupé'; if (Math.abs(v) > .4) return 'Arrête la voiture'; if (this.easy) return box.sel === 'D' && box.gear === 1 ? '' : 'Engage la première'; if (this.type === 'svj') { if (mode.id !== 'corsa' && !(mode.id === 'ego' && mode.map > .9)) return 'Mode Corsa requis'; if (esc !== 'off') return 'ESC à couper'; } else { if (mode.map < .55) return 'Mode Dynamic ou RS requis'; if (esc === 'on') return 'ESC Sport ou OFF requis'; }
    if (box.sel !== 'D' || box.gear !== 1) return 'Engage la première'; if (Math.abs(steer) > .12) return 'Roues droites'; void manual; return '';
  }
  update(h, c) {
    this.t += h; const { pedal, brake, v } = c;
    if (this.state === 'off') { if (brake > .45 && pedal > .88 && Math.abs(v) < .4) { this.why = this.check(c); if (!this.why) { this.state = 'armed'; this.t = 0; c.ev.push('lcarm'); } } else this.why = ''; }
    else if (this.state === 'armed' || this.state === 'ready') { this.why = this.check(c); if (this.why || pedal < .75) { this.state = 'off'; c.ev.push('lcoff'); } else if (brake < .12) { if (this.state === 'ready' || (this.easy && this.t > .25)) { this.state = 'go'; this.t = 0; c.ev.push('lcgo'); } else this.state = 'off'; } else if (this.state === 'armed' && this.t > .7 && c.engine.rpm > this.rpm * .90) { this.state = 'ready'; c.ev.push('lcready'); } }
    else if (this.state === 'go' && (pedal < .7 || brake > .1 || v > 36 || this.t > 9)) { this.state = 'off'; c.ev.push('lcend'); }
    return this.state;
  }
  get holding() { return this.state === 'armed' || this.state === 'ready'; }
}

/** Slip and yaw control. abs: pressure factor per wheel. cut: engine torque removed. br: extra brake torque per wheel. */
export class Stability {
  constructor() { this.K = [.11, .10, 2, 22, .006, 7, 2.5]; this.reset(); }
  reset() { this.p = [1, 1, 1, 1]; this.hold = [0, 0, 0, 0]; this.br = [0, 0, 0, 0]; this.cut = 0; this.abs = this.tc = this.esc = false; this.ta = this.tt = this.te = 0; }
  /** Pressure is dropped when a wheel slips too much, held, then rebuilt: about eight cycles a second, as in a real unit. */
  antilock(h, on, pressure, v, kap) {
    const K = this.K; let act = false; for (let i = 0; i < 4; i++) {
      if (!on || Math.abs(v) < 1.6 || pressure < .05) { this.p[i] = Math.min(1, this.p[i] + h * 14); continue; } const s = -kap[i] * Math.sign(v), lim = i < 2 ? K[0] : K[1];
      if (s > lim) { this.p[i] = Math.max(.08, this.p[i] - h * (K[2] + K[3] * (s - lim))); this.hold[i] = K[4]; act = true; } else if (this.hold[i] > 0) { this.hold[i] -= h; act = true; } else { this.p[i] = Math.min(1, this.p[i] + h * (s < lim * .6 ? K[5] : K[6])); if (this.p[i] < .96) act = true; }
    }
    this.ta = act ? .12 : Math.max(0, this.ta - h); this.abs = this.ta > 0 && Math.abs(v) > 1.6;
  }
  /** mode: on, sport or off. launch: wheel-slip target of the launch system, or 0. */
  update(h, { mode, vx, vy, r, steer, wheels, driven, mu, L, tw, m, T, launch, brake, kus }) {
    const v = Math.abs(vx); this.br.fill(0); let cut = 0; const on = mode === 'on', off = mode === 'off';
    // traction: keep the driven wheels near the slip where the tyre pulls hardest
    if (!off || launch) { const lim = launch || (on ? .065 : .125); let worst = 0; for (let i = 0; i < 4; i++) { if (!driven[i]) continue; const over = wheels[i] - lim * Math.max(v, 3.2); if (over > worst) worst = over; if (!off && over > 1.2) this.br[i] = clamp((over - 1.2) * 420, 0, 1500); } cut = clamp(worst / (launch ? 2.6 : on ? 1.5 : 2.4), 0, launch ? .85 : .96); }
    this.tt = cut > .06 && !launch ? .15 : Math.max(0, this.tt - h); this.tc = this.tt > 0;
    // stability: compare the yaw rate with what the steering asks for, then brake one wheel
    let act = false; if (!off && vx > 6) {
      const ref = clamp(vx * steer / (L + kus * vx * vx), -mu * 9.4 / vx, mu * 9.4 / vx), e = r - ref, beta = Math.atan2(vy, vx), tol = (on ? .075 : .20) + .5 / Math.max(vx, 8), over = Math.abs(r) > Math.abs(ref) || r * ref < 0 || Math.abs(beta) > (on ? .10 : .22);
      if (Math.abs(e) > tol) { const M = (Math.abs(e) - tol) * m * (on ? 3.6 : 2.6) * Math.min(1, vx / 18), s = Math.sign(e), F = clamp(M / (tw / 2) * T, 0, 3600); if (over && s * r >= 0) { const i = s > 0 ? 1 : 0; /* turning in too much to the left: brake the right front */ this.br[i] += F; cut = Math.max(cut, clamp((Math.abs(e) - tol) * 3.2, 0, .9)); } else { const i = s > 0 ? 3 : 2; this.br[i] += F * .6; cut = Math.max(cut, clamp((Math.abs(e) - tol) * 1.6, 0, .5)); } act = F > 90; }
      void brake; }
    this.te = act ? .2 : Math.max(0, this.te - h); this.esc = this.te > 0; this.cut += (cut - this.cut) * (1 - Math.exp(-h / (cut > this.cut ? .012 : .07))); return this.cut;
  }
}
export { RPM };
