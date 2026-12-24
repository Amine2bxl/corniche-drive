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
