// What the driver's body feels. The acceleration of the simulated car, its shocks and its gear changes move damped springs;
// cameras add these small offsets to their mount. No input is read here and nothing goes back to the car.
const TAU = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
class Spring {
  constructor(hz, zeta) { this.w = TAU * hz; this.z = zeta; this.x = 0; this.v = 0; }
  step(to, dt) { const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (this.w * this.w * (to - this.x) - 2 * this.z * this.w * this.v) * h; this.x += this.v * h; } }
}
/** How hard each gearbox is felt. A torque converter hides most of a change, rods and a single dry clutch hide nothing. */
export const BITE = { rs6: .26, svj: 1 };
export class Feel {
  constructor() { this.a = new Spring(4.6, .42); this.b = new Spring(6.5, .30); this.c = new Spring(5.2, .30); this.d = new Spring(3.2, .38); this.reset(); }
  reset() { for (const s of [this.a, this.b, this.c, this.d]) s.x = s.v = 0; this.slow = 0; this.hv = 0; this.tq = 0; this.jolt = 0; }
  /** Fore-aft (+ head thrown forwards), up, nod (+ looks down) and roll of the engine on its mounts. Metres and radians. */
  get z() { return this.a.x; } get y() { return this.b.x; } get pitch() { return this.c.x; } get roll() { return this.d.x; }
  /** gz: longitudinal acceleration in g, heaveV: body vertical speed, bump: vertical jolt from the road, torque: engine torque over its peak, -1 to 1. */
  step(dt, { gz = 0, heaveV = 0, bump = 0, torque = 0 }) {
    if (!(dt > 0)) return; this.slow += (gz - this.slow) * (1 - Math.exp(-3.2 * dt)); const fast = clamp(gz - this.slow, -1.6, 1.6), jv = clamp((heaveV - this.hv) / dt, -18, 18); this.hv = heaveV; this.jolt = jv;
    this.a.step(-fast * .020, dt); this.b.step(clamp(-jv * .0011 - bump * .006, -.02, .02), dt); this.c.step(-fast * .0105 + clamp(jv * .00018, -.004, .004), dt); this.d.step(torque * .0042, dt);
  }
  /** Events of the gearbox. k: throttle, 0 to 1. sharp: how brutal the driving mode asks changes to be. */
  shift(kind, type, k = 1, sharp = .5) {
    const B = BITE[type] ?? .5, g = B * (.35 + .65 * sharp) * (.30 + .70 * k);
    if (kind === 'out') { this.a.v += .20 * g; this.c.v += .075 * g; } else if (kind === 'up') { this.a.v -= .42 * g; this.c.v -= .16 * g; this.b.v += .12 * g; } else if (kind === 'down') { this.a.v += .22 * g; this.c.v += .085 * g; }
  }
  hit(k) { this.a.v += .9 * k; this.b.v += .5 * k; this.c.v += .30 * k; }
}
