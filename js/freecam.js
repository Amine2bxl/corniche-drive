// Free camera: flies anywhere along the route while time is frozen, or follows the car, which then drives itself.
import { THREE, clamp, damp } from './core.js';
const V = THREE.Vector3, UP = new V(0, 1, 0);
export class FreeCam {
  constructor(rig) { this.rig = rig; this.p = new V(); this.v = new V(); this.car = new V(); this.w = new V(); this.f = new V(); this.r = new V(); this.yaw = this.pit = 0; this.fov = 45; this.frozen = true; this.q = {}; }
  /** Starts from where the current view is. */
  enter() { const c = this.rig.d.app.camera, d = c.getWorldDirection(this.w); this.p.copy(c.position); if (this.rig.inside || this.p.distanceTo(this.rig.d.car.root.position) < 3) { const o = this.rig.d.car.root.position, y = this.rig.d.v.view.yaw + 2.5; this.p.set(o.x + Math.sin(y) * 6, o.y + 1.5, o.z + Math.cos(y) * 6); d.copy(o).sub(this.p); d.y += .6; d.normalize(); } this.yaw = Math.atan2(d.x, d.z); this.pit = Math.asin(clamp(d.y, -1, 1)); this.v.set(0, 0, 0); this.fov = 45; this.frozen = true; this.car.copy(this.rig.d.car.root.position); }
  update(dt, inp, p, l) {
    const D = this.rig.d, S = this.rig.set, o = D.car.root.position; if (!this.frozen) this.p.add(this.w.copy(o).sub(this.car)); this.car.copy(o);
    const f = S.invert ? -1 : 1, z = this.fov / 45; this.yaw -= ((inp?.dragX || 0) * .0032 * S.sens + (inp?.lookX || 0) * dt * 1.9) * z; this.pit = clamp(this.pit - ((inp?.dragY || 0) * .0028 * S.sens + (inp?.lookY || 0) * dt * 1.5) * f * z, -1.5, 1.5); if (inp?.zoom) this.fov = clamp(this.fov * Math.exp(inp.zoom * .0009), 8, 95); if (inp?.fly?.zoom) this.fov = clamp(this.fov * Math.exp(-inp.fly.zoom * dt * 1.2), 8, 95);
    const cp = Math.cos(this.pit), F = this.f.set(Math.sin(this.yaw) * cp, Math.sin(this.pit), Math.cos(this.yaw) * cp), R = this.r.crossVectors(F, UP).normalize(), m = inp?.fly || { x: 0, y: 0, z: 0 }, sp = 7 * (m.fast ? 4 : 1); this.w.set(0, 0, 0).addScaledVector(F, m.z * sp).addScaledVector(R, m.x * sp); this.w.y += m.y * sp; for (const k of ['x', 'y', 'z']) this.v[k] = damp(this.v[k], this.w[k], 7, dt); this.p.addScaledVector(this.v, dt); this.hold();
    p.copy(this.p); l.copy(this.p).add(F); return this.fov;
  }
  /** Above the ground, inside a corridor around the road where the scenery is modelled, under a tunnel's vault. */
  hold() { const R = this.rig.d.R, v = this.rig.d.v, q = this.q, P = this.p; R.project(P.x, P.z, this.hi ?? v.P.i, q); this.hi = q.i; const L = q.tun ? Math.max(.6, (q.lat < 0 ? q.limL : q.limR) - .3) : 45, a = Math.abs(q.lat); if (a > L) { const k = (a - L) * Math.sign(q.lat); P.x += q.tz * k; P.z -= q.tx * k; R.project(P.x, P.z, q.i, q); } const g = R.surf(q); P.y = clamp(P.y, g + .12, q.tun ? q.y + 4.2 : g + 120); }
}
/** Holds the lane and a calm pace, slows for bends and for the car ahead. Used while the player is busy with the free camera. */
export function autopilot(v, R, dir, traffic, steer, top = 22) {
  let k = 0; for (let j = 2; j < 36; j += 3) k = Math.max(k, Math.abs(R.k[R.i(v.P.i + j * dir)])); let to = Math.min(top, Math.sqrt(4.2 / Math.max(k, .003))); const L = R.M * 2, s = Math.sin(v.yaw), c = Math.cos(v.yaw); void L; for (const o of traffic) { if (!o.on) continue; const dx = o.x - v.x, dz = o.z - v.z, a = dx * s + dz * c, b = Math.abs(dx * c - dz * s); if (a > 0 && a < 45 && b < 2.2) to = Math.min(to, Math.max(0, (a - 9) * .6)); } const e = to - v.vx;
  return { steer, throttle: clamp(e * .16, 0, .55), brake: clamp(-e * .10 - .05, 0, .8), hand: 0 };
}
