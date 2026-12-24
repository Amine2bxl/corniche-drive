// Cabin controls that act on the car: indicators, hazards, main beam, and the slow engine quantities the gauges read.
import { clamp, damp } from './core.js';
const AMB = { day: 24, gold: 23, sunset: 21, dusk: 18, night: 15 };
export class Controls {
  constructor(app) { this.app = app; this.reset(); }
  reset() { this.ind = 0; this.hazard = false; this.high = false; this.phase = 0; this.turned = 0; this.was = false; this.oil = 62; this.cool = 71; this.fuel = .82; }
  get amb() { return AMB[this.app.time] ?? 21; }
  /** Read the driver's switches. A stalk indicator cancels itself once the wheel has been turned and comes back. */
  read(inp, wheel) {
    const tick = () => this.app.audio.event('tick', 1); if (inp.hazard) { this.hazard = !this.hazard; this.phase = 0; tick(); }
    for (const [on, d] of [[inp.indL, 1], [inp.indR, -1]]) if (on) { this.ind = this.ind === d ? 0 : d; this.phase = 0; this.turned = 0; tick(); }
    if (inp.high) { this.high = !this.high; tick(); }
    if (this.ind) { const t = wheel * this.ind; if (t > .7) this.turned = 1; else if (this.turned && t < .12) { this.ind = 0; this.turned = 0; tick(); } }
  }
  /** Flash cycle (90 per minute) and thermal / fuel state from the engine load. */
  step(dt, lights, { kw, speed, on, tank }) {
    const act = this.hazard || this.ind !== 0; this.phase = act ? (this.phase + dt * 1.5) % 1 : 0; const lit = act && this.phase < .5; if (lit !== this.was) { this.was = lit; this.app.audio.event('tick', lit ? .8 : .5); }
    lights.sweep = clamp(this.phase / .16, 0, 1); lights.left = lit && (this.hazard || this.ind === 1) ? 1 : 0; lights.right = lit && (this.hazard || this.ind === -1) ? 1 : 0; lights.high = damp(lights.high || 0, this.high && on > .5 ? 1 : 0, 16, dt);
    const flow = 1 + speed * .035; this.oil += ((kw * .055 + 4.6) - (this.oil - this.amb) * .062 * flow ** .55) * dt * .30; this.cool += ((kw * .075 + 7) - Math.max(0, this.cool - this.amb) * (.085 + Math.max(0, this.cool - 88) * .02) * flow ** .4) * dt * .22; this.oil = clamp(this.oil, this.amb, 152); this.cool = clamp(this.cool, this.amb, 122);
    this.fuel = Math.max(0, this.fuel - (Math.max(kw, 9) * .27 / 3600 / .745) * dt / tank);
  }
}
