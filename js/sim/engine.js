// Engine: crankshaft speed is a state, integrated from combustion, friction and clutch torque. Nothing here knows about the wheels.
import { RPM, interp } from './specs.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const STATE = { off: 'off', ignition: 'ignition', starting: 'starting', running: 'running', stalled: 'stalled', stopping: 'stopping' };

export class Engine {
  constructor(spec, pack, tuned) {
    this.S = spec; this.state = STATE.off; this.w = 0; this.t = 0; this.air = 0; this.boost = 0; this.cut = 0; this.torque = 0; this.load = 0; this.idleI = 0; this.ev = [];
    this.kNm = pack.nm / spec.nm; this.kHp = pack.hp / spec.hp; this.turbo = spec.turbo || (tuned ? { base: .52, from: 2300, full: 4300, up: .60, down: .28 } : null);
  }
  get rpm() { return this.w * RPM; }
  get running() { return this.state === STATE.running; }
  get live() { return this.state !== STATE.off; }
  /** Full-throttle torque at the crankshaft for a given boost (0 to 1). */
  peak(rpm, boost = 1) {
    const S = this.S, full = interp(S.curve, rpm) * (this.kNm + (this.kHp - this.kNm) * smooth(S.red * .60, S.red * .92, rpm)), T = this.turbo; if (!T) return full;
    return full * (T.base + (1 - T.base) * boost);
  }
  /** Cylinder filling: a small throttle opening is enough at low revs and chokes the engine at high revs. */
  fill(air, rpm) { const n = Math.max(.08, rpm / this.S.red), c = .9; return air * .65 + .35 * (1 - Math.exp(-c * air / n)) / (1 - Math.exp(-c / n)); }
  /** Throttle opening that gives a share `d` of full torque after friction, as a torque-based control unit does. The share refers to what the engine gives once in its range, so low revs open the throttle wider. */
  open(d, rpm) { const top = this.peak(rpm, this.boost), all = top + this.drag(rpm, 1), want = (d * Math.max(top, this.S.nm * this.kNm * .8) + this.drag(rpm, d)) / all; if (want >= 1) return 1; let a = 0, b = 1; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (this.fill(m, rpm) < want) a = m; else b = m; } return b; }
  /** Friction and closed-throttle pumping: what slows the car down on the overrun. */
  drag(rpm, air = 0) { const [a, b, c] = this.S.fric, k = rpm / 1000; return rpm < 1 ? 0 : (a + b * k + c * k * k + this.S.pump * (1 - air)) * Math.min(1, rpm / 250); }
  ignition(on) { if (on && this.state === STATE.off) { this.state = STATE.ignition; this.t = 0; this.ev.push('ignition'); } else if (!on && this.state === STATE.ignition) { this.state = STATE.off; this.ev.push('dark'); } }
  start() { if (this.state === STATE.running || this.state === STATE.starting) return false; this.state = STATE.starting; this.t = 0; this.fired = false; this.ev.push('starter'); return true; }
  stop() { if (this.state !== STATE.running && this.state !== STATE.starting) return false; this.state = STATE.stopping; this.t = 0; this.ev.push('stop'); return true; }
  /**
   * One step. demand: 0 to 1 after the pedal map. req: { drive: true in gear (demand is then a torque request, not a throttle angle), cut: 0..1 torque removed by the gearbox or traction control, hold: rpm ceiling or 0, blip: target rpm or 0 }.
   * load: torque taken by the clutch or converter (Nm, positive = engine drives the car).
   */
  step(h, demand, load, req = {}) {
    const S = this.S, rpm = this.rpm; this.t += h; let T = 0, air = 0;
    if (this.state === STATE.starting) {
      if (!this.fired) { T = clamp((S.start.crank * (1 + .16 * Math.sin(this.t * 58)) / RPM - this.w) * 26, -40, 170); /* starter motor fighting each compression */ if (this.t > S.start.time) { this.fired = true; this.flare = .34; this.ev.push('fire'); } }
      else { this.flare -= h; air = this.flare > 0 ? .85 : 0; T = this.flare > 0 ? 190 : 0; if (rpm > S.start.flare || this.flare <= 0) { this.state = STATE.running; this.idleI = 20; this.t = 0; this.ev.push('running'); } }
    } else if (this.state === STATE.running) {
      // manifold filling, then boost
      const tau = this.turbo ? .055 : .034; let want = clamp(demand, 0, 1); if (req.drive && want > 0) want = Math.max(want, this.open(want, rpm) * smooth(0, .04, want)); if (req.blip) want = clamp((req.blip - rpm) / 500, 0, 1);
      this.air += (want - this.air) * (1 - Math.exp(-h / tau)); air = this.air;
      if (this.turbo) { const X = this.turbo, goal = smooth(X.from * .55, X.full, rpm) * clamp(air * 1.25 - .10, 0, 1), k = goal > this.boost ? X.up / (.45 + rpm / 5000) : X.down; const was = this.boost; this.boost += (goal - this.boost) * (1 - Math.exp(-h / k)); if (was > .42 && air < .25 && !this.vent) { this.ev.push('bov'); this.vent = true; } if (air > .5) this.vent = false; } else this.boost = 0;
      // rev limiter: fuel off above the limit, back on a little below
      const top = req.hold ? Math.min(S.limit, req.hold) : S.limit; if (rpm > top) this.cutoff = true; else if (rpm < top - (req.hold ? 60 : 130)) this.cutoff = false;
      const fuel = this.cutoff ? 0 : 1 - clamp(req.cut || 0, 0, 1), fill = this.fill(air, rpm), drag = this.drag(rpm, air), gross = (this.peak(rpm, this.boost) + this.drag(rpm, 1)) * fill * fuel; this.burn = fill * fuel;
      // idle governor: only adds torque, only near idle. A cold engine idles faster for a few seconds.
      const base = S.idle + (S.start.warm || 0) * Math.exp(-this.t / 3), e = (base - rpm) / S.idle; this.idleI = clamp(this.idleI + e * 260 * h, -12, 60); const idle = rpm < S.idle * 1.5 ? clamp(drag * smooth(S.idle * 1.5, S.idle * .98, rpm) + e * 620 + this.idleI, 0, 260) * (1 - air) : 0; if (rpm > S.idle * 1.5) this.idleI = 0;
      T = gross + idle - drag; this.net = T; this.load = clamp(T >= 0 ? T / Math.max(1, this.peak(rpm, 1)) : T / Math.max(1, this.drag(rpm)), -1, 1); if (rpm < S.idle * .42) { this.stallT = (this.stallT || 0) + h; if (this.stallT > .10) { this.state = STATE.stalled; this.t = 0; this.ev.push('stall'); } } else this.stallT = 0;
    } else { this.air = this.boost = 0; T = -this.drag(rpm) * 1.6 - (rpm > 0 ? 12 : 0); this.load = 0; if (this.state === STATE.stopping && rpm < 8) { this.state = STATE.off; this.w = 0; this.ev.push('dark'); } if (this.state === STATE.stalled && rpm < 8) this.w = 0; }
    if (this.state !== STATE.running) { this.load = air; this.cutoff = false; }
    this.torque = T; this.w = Math.max(0, this.w + (T - load) / S.inertia * h); return T;
  }
}
