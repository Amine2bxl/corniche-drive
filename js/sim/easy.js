// Simple driving: one pedal goes, one pedal stops then reverses. The start procedure, the selector and the preparation
// of the launch control are handled here, on top of the same simulation. Nothing in the physics is faked.
import { STATE } from './engine.js';
export class Easy {
  constructor() { this.out = { throttle: 0, brake: 0, steer: 0, hand: 0, analog: true }; this.reset(); }
  reset() { this.dir = 1; this.held = 0; this.lifted = true; this.saved = null; }
  /** Turns the player's pedals into what the car needs. gas and brake are what the player presses, whatever the direction. */
  update(dt, inp, v) {
    const o = this.out, gas = inp.throttle, brk = inp.brake, E = v.engine, B = v.box, vx = v.vx, a = Math.abs(vx); o.steer = inp.steer; o.hand = inp.hand; o.analog = inp.analog; o.throttle = 0; o.brake = brk; const hold = () => { if (a < .8) o.brake = Math.max(o.brake, .45); };
    if (!E.running) { if (E.state !== STATE.starting && E.state !== STATE.stopping && (inp.start || gas > .12)) { if (B.sel === 'D' || B.sel === 'R') B.select('N', 0, 0, 1); E.start(); this.dir = 1; } hold(); return o; }
    if (inp.start) { v.button(1); return o; }
    // both pedals at a standstill: launch control, with the right driving mode for the time of the start
    const lc = v.launch, both = gas > .55 && brk > .55; v.lc.easy = true;
    if (lc === 'armed' || lc === 'ready') { o.steer = 0; o.throttle = gas > .3 ? 1 : 0; o.brake = brk > .35 ? 1 : 0; return o; }
    if (both && a < 3 && lc === 'off') { this.dir = 1; this.lifted = false; o.brake = 1; o.steer = 0; if (B.sel !== 'D') { if (a < .9) v.shiftTo('D'); return o; } if (a < .4) { if (!this.saved) { this.saved = { mode: v.mode.id, esc: v.esc, auto: v.auto }; v.setMode(v.type === 'svj' ? 'sport' : 'dynamic', true); v.esc = 'sport'; v.auto = true; v.manT = 0; } o.throttle = 1; } return o; }
    if (this.saved && lc === 'off' && !both) { const s = this.saved; this.saved = null; v.setMode(s.mode, true); v.esc = s.esc; v.auto = s.auto; }
    // direction of travel
    if (this.dir > 0) {
      if (a > 1.2) this.lifted = false; else if (brk < .08) this.lifted = true; this.held = a < .5 && brk > .3 && gas < .1 ? this.held + dt : 0;
      if (this.held > (this.lifted ? .10 : .75)) { this.dir = -1; this.held = 0; v.shiftTo('R'); } else { if (B.sel !== 'D') { if (vx > -1.2) v.shiftTo('D'); else o.brake = Math.max(brk, gas); } if (B.sel === 'D') o.throttle = gas; if (gas < .03 && brk < .03) hold(); return o; }
    }
    if (gas > .1) { o.brake = Math.max(.2, gas); if (vx > -.6) { this.dir = 1; this.lifted = false; v.shiftTo('D'); o.brake = 0; o.throttle = gas; } return o; }
    o.brake = 0; if (B.sel !== 'R') v.shiftTo('R'); o.throttle = brk * .62 * Math.min(1, Math.max(0, (9 + vx) / 2)); /* about 30 km/h backwards at most */ if (brk < .03) hold(); return o;
  }
}
/** Light help from the steering, as an active lane assist: it follows the bend while the player leaves the wheel alone, and yields at once. */
export function laneHelp(v, R, dir, steer, amount = 1) {
  const P = v.P, sp = v.vx; if (sp < 3 || !amount) return steer; const n = Math.max(3, Math.round((7 + sp * .62) / 2)), i = R.i(P.i + dir * n), lat = Math.max(-P.limL + 1.7, Math.min(P.limR - 1.7, P.lat)), x = R.x[i] - R.tz[i] * lat, z = R.z[i] + R.tx[i] * lat; let a = Math.atan2(x - v.x, z - v.z) - v.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
  const free = 1 - Math.min(1, Math.max(0, Math.abs(steer) - .06) / .5), k = Math.min(1, (sp - 3) / 7); return Math.max(-1, Math.min(1, steer + Math.max(-.5, Math.min(.5, a * 1.7)) * free * k * amount));
}
/** Keeps the car off the walls: looks where it will be over the next second if it goes on turning as it does now. When that is too close to the
 *  edge it steers away. And when a bend can no longer be taken at this speed, it lifts and brakes at the last moment that still allows it.
 *  The player can always push through the steering part. Returns how much it is doing, 0 to 1. */
const Q0 = {}, unit = (x) => Math.max(0, Math.min(1, x)), GRIP = 9.6, LATE = 5.5;
export function wallGuard(v, R, dir, go) {
  const sp = v.vx; if (sp < 5 || go.hand > .5) return 0; let need = 0, side = 0;
  for (const t of [.25, .5, .75, 1]) {
    const d = sp * t, a = v.yaw + v.r * t * .5, x = v.x + Math.sin(a) * d + Math.cos(a) * v.vy * t * .5, z = v.z + Math.cos(a) * d - Math.sin(a) * v.vy * t * .5; R.project(x, z, R.i(v.P.i + dir * Math.round(d / 2)), Q0);
    const over = Math.abs(Q0.lat) - ((Q0.lat < 0 ? Q0.limL : Q0.limR) - 1.45), n = over > 0 ? over * (.34 - .16 * t) : 0; if (n > need) { need = n; side = Math.sign(Q0.lat); }
  }
  let k = 0; if (need) { const away = side * dir; k = Math.min(.55, need) * (go.steer * away < -.5 ? .5 : 1) * unit((sp - 5) / 5); go.steer = Math.max(-1, Math.min(1, go.steer + away * k)); }
  let slow = 0; for (let j = 1, n = Math.ceil(sp * sp / 11 / 2) + 2; j <= n; j++) { const i = v.P.i + dir * j, c = (Math.abs(R.k[R.i(i - 1)]) + Math.abs(R.k[R.i(i)]) + Math.abs(R.k[R.i(i + 1)])) / 3, m = GRIP / Math.max(c, 1e-4); if (sp * sp > m) slow = Math.max(slow, (sp * sp - m) / (2 * Math.max(j * 2, 7))); }
  const b = unit((slow - LATE) / 4); if (b > 0) { go.throttle *= 1 - unit(b * 4); go.brake = Math.max(go.brake, b * .85); } return Math.max(k, b);
}
