// Player input: gamepad (analogue), keyboard with progressive pedals, mouse for the camera, touch. Nothing here knows about the car.
import { clamp, damp } from './core.js';
import { Bindings } from './bindings.js';
const HOLD = .42;
export class Input {
  constructor() {
    this.bind = new Bindings(); this.keys = new Set(); this.edge = new Set(); this.steer = 0; this.throttle = 0; this.brake = 0; this.hand = 0; this.lookX = 0; this.lookY = 0; this.pad = null; this.prev = []; this.held = []; this.nav = []; this.last = 'keyboard'; this.kSteer = 0; this.kGas = 0; this.kBrake = 0; this.capture = null; this.mouse = { x: 0, y: 0, z: 0, drag: false }; this.virt = new Set();
    addEventListener('keydown', (e) => {
      if (this.capture?.kind === 'k') { e.preventDefault(); e.stopImmediatePropagation(); const c = this.capture; this.capture = null; this.bind.learn(e); c.done(e.code === 'Escape' ? null : Bindings.token(e)); return; }
      if (e.target.matches?.('input')) return; if (/^(Arrow|Space|Tab|Backspace)/.test(e.code)) e.preventDefault(); if (e.ctrlKey || e.metaKey) return; this.bind.learn(e); const ch = '=' + e.key.toLowerCase(); if (!this.keys.has(e.code)) { this.edge.add(e.code); this.edge.add(ch); } this.keys.add(e.code); this.keys.add(ch); (this.pairs ||= {})[e.code] = ch; this.last = 'keyboard';
    }, true);
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.keys.delete(this.pairs?.[e.code]); }); addEventListener('blur', () => { this.keys.clear(); this.mouse.drag = false; });
    addEventListener('gamepadconnected', (e) => { this.onpad?.(e.gamepad); }); addEventListener('gamepaddisconnected', () => { this.pad = null; this.onpad?.(null); });
  }
  /** Mouse, trackpad and touch drags on the picture while driving. */
  drag(dx, dy) { this.mouse.x += dx; this.mouse.y += dy; } wheel(d) { this.mouse.z += d; }
  /** On-screen buttons press an action for one frame. */
  tap(id) { this.virt.add(id); this.last = 'touch'; }
  poll(dt, speed) {
    let p = null; try { for (const g of navigator.getGamepads?.() || []) if (g && g.connected && g.buttons.length > 6 && (!p || g.timestamp > p.timestamp)) p = g; } catch { /* gamepad access refused by the embedding page */ }
    this.pad = p; const B = this.bind, val = (i) => p?.buttons[i]?.value || 0, pr = p ? p.buttons.map((x) => x.pressed || x.value > .5) : [], hit = (i) => pr[i] && !this.prev[i], ax = (i) => { const v = p?.axes[i] || 0, d = .09; return Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d); };
    if (this.capture?.kind === 'p') { const i = pr.findIndex((_, k) => hit(k)); if (i >= 0) { const c = this.capture; this.capture = null; this.prev = pr; c.done('b' + i); } }
    if (pr.some((v) => v) || Math.abs(ax(0)) > .3) this.last = 'pad';
    // short and long presses: a button that also has a long action fires its short one on release
    const S = new Set(); for (let i = 0; i < pr.length; i++) { const L = B.long.has(i); if (pr[i]) { const t = this.held[i] = (this.held[i] || 0) + dt; if (hit(i) && !L) S.add('b' + i); if (L && t >= HOLD && t - dt < HOLD) S.add('b' + i + 'L'); } else { if (L && this.prev[i] && (this.held[i] || 0) < HOLD) S.add('b' + i); this.held[i] = 0; } }
    const down = (id) => B.keys[id].some((k) => this.keys.has(k)) || (B.pads[id] && !B.pads[id].endsWith('L') && pr[+B.pads[id].slice(1)]), press = (id) => this.virt.has(id) || B.keys[id].some((k) => this.edge.has(k)) || S.has(B.pads[id]), k = (id) => (B.keys[id].some((x) => this.keys.has(x)) ? 1 : 0), analog = (id) => (B.pads[id] ? val(+B.pads[id].slice(1).replace('L', '')) : 0);
    // steering
    const ks = k('left') - k('right'), rate = ks ? (Math.sign(ks) !== Math.sign(this.kSteer) && this.kSteer ? 7 : 2.4 / (1 + speed * .018)) : 5; this.kSteer += clamp(ks - this.kSteer, -rate * dt, rate * dt); const gs = -ax(0), g = Math.sign(gs) * Math.pow(Math.abs(gs), 1.55), tc = this.touch; if (tc && (tc.s || tc.g || tc.b)) this.last = 'touch';
    const useK = Math.abs(this.kSteer) > .01 && Math.abs(g) < .02; this.analog = !useK; this.steer = damp(this.steer, useK ? this.kSteer : tc?.s || g, useK ? 14 : 16, dt);
    // pedals: triggers are read as they are, keys press the pedal progressively: a tap is a light touch, holding goes to the floor
    const foot = (now, on, up1, up2, off) => clamp(now + (on ? (now < .35 ? up1 : up2) : -off) * dt, 0, 1); this.kGas = foot(this.kGas, k('gas') || tc?.g, 3.4, 1.7, 7); this.kBrake = foot(this.kBrake, k('brake') || tc?.b, 3.6, 1.9, 8); this.throttle = Math.max(this.kGas, analog('gas')); this.brake = Math.max(this.kBrake, analog('brake')); this.hand = down('hand') ? 1 : 0;
    // camera: right stick, keys, mouse
    this.lookX = ax(2) + k('lookR') - k('lookL'); this.lookY = ax(3); this.lookBack = down('back'); const m = this.mouse; this.dragX = m.x; this.dragY = m.y; this.zoom = m.z; m.x = m.y = m.z = 0;
    for (const id of ['start', 'up', 'down', 'selD', 'selN', 'selR', 'selP', 'auto', 'mode', 'esc', 'cam', 'cine', 'lights', 'high', 'indL', 'indR', 'hazard', 'reset', 'menu']) this[id] = press(id); this.horn = down('horn');
    // menu navigation
    this.nav = []; const rep = (i, n) => { if (hit(i)) this.nav.push(n); }; rep(12, 'up'); rep(13, 'down'); rep(14, 'left'); rep(15, 'right'); rep(0, 'ok'); rep(1, 'back'); rep(4, 'lb'); rep(5, 'rb'); rep(9, 'start'); rep(3, 'y'); rep(2, 'x'); const sx = p ? p.axes[0] : 0, sy = p ? p.axes[1] : 0, dir = Math.abs(sx) > .6 ? (sx > 0 ? 'right' : 'left') : Math.abs(sy) > .6 ? (sy > 0 ? 'down' : 'up') : null; if (dir) { this.navT = (this.navT || 0) - dt; if (this.navD !== dir) { this.nav.push(dir); this.navT = .38; } else if (this.navT <= 0) { this.nav.push(dir); this.navT = .12; } } this.navD = dir;
    this.prev = pr; this.edge.clear(); this.virt.clear();
  }
  rumble(strong, weak, ms = 60) { const a = this.pad?.vibrationActuator; const t = performance.now(); if (!a || (strong < .02 && weak < .02) || t - (this.rt || 0) < 45) return; this.rt = t; try { a.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })?.catch?.(() => {}); } catch { /* unsupported */ } }
}
