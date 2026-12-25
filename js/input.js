// Player input: gamepad (analogue), keyboard with progressive pedals, mouse for the camera, touch. Nothing here knows about the car.
import { clamp, damp } from './core.js';
import { Bindings, SIMPLE } from './bindings.js';
import { Pads } from './gamepad.js';
const HOLD = .42;
export class Input {
  constructor() {
    this.bind = new Bindings(); this.pads = new Pads(); this.hits = new Map(); this.keys = new Set(); this.edge = new Set(); this.fresh = new Set(); this.simple = false; this.steer = 0; this.throttle = 0; this.brake = 0; this.hand = 0; this.lookX = 0; this.lookY = 0; this.pad = null; this.prev = []; this.held = []; this.nav = []; this.last = 'keyboard'; this.kSteer = 0; this.kGas = 0; this.kBrake = 0; this.capture = null; this.mouse = { x: 0, y: 0, z: 0, drag: false }; this.virt = new Set();
    addEventListener('keydown', (e) => {
      if (this.capture?.kind === 'k') { e.preventDefault(); e.stopImmediatePropagation(); const c = this.capture; this.capture = null; this.bind.learn(e); c.done(e.code === 'Escape' ? null : Bindings.token(e)); return; }
      if (e.target.matches?.('input')) return; if (/^(Arrow|Space|Tab|Backspace)/.test(e.code)) e.preventDefault(); if (e.ctrlKey || e.metaKey) return; this.bind.learn(e); const ch = '=' + e.key.toLowerCase(); if (!this.keys.has(e.code)) { this.edge.add(e.code); this.edge.add(ch); } this.keys.add(e.code); this.keys.add(ch); (this.pairs ||= {})[e.code] = ch; this.last = 'keyboard';
    }, true);
    const drop = () => { this.keys.clear(); this.mouse.drag = false; }; /* a key let go while another program or a system shortcut has the keyboard never says so: it must not go on steering */
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.keys.delete(this.pairs?.[e.code]); if (/^(Meta|OS)/.test(e.code)) drop(); }); addEventListener('blur', drop); document.addEventListener('visibilitychange', drop);
  }
  /** Mouse, trackpad and touch drags on the picture while driving. */
  drag(dx, dy) { this.mouse.x += dx; this.mouse.y += dy; } wheel(d) { this.mouse.z += d; }
  /** On-screen buttons press an action for one frame. */
  tap(id) { this.virt.add(id); this.last = 'touch'; }
  poll(dt, speed) {
    const p = this.pad = this.pads.read(dt, !(Math.abs(speed) > .6)), B = this.bind; B.sony = this.pads.sony; const A = p?.a || [0, 0, 0, 0], pr = p ? p.b.map((x) => x > .5) : [], hit = (i) => pr[i] && !this.prev[i];
    if (!!p !== !!this.had) { this.had = !!p; if (p) this.last = 'pad'; this.onpad?.(p); }
    // how far a pad token is pressed, 0 to 1
    const val = (t) => { if (!p) return 0; const i = parseInt(t.slice(1), 10); return t[0] === 'b' ? p.b[i] : Math.max(0, A[i] * (t.endsWith('-') ? -1 : 1)); };
    if (this.capture?.kind === 'p' && p) { const c = this.capture; let tok = null; const i = pr.findIndex((_, k) => hit(k)); if (i >= 0) tok = 'b' + i; else for (let k = 0; k < 4; k++) if (Math.abs(A[k]) > .6 && c.free?.[k]) tok = `a${k}${A[k] > 0 ? '+' : '-'}`; c.free ||= [0, 0, 0, 0]; A.forEach((v, k) => { if (Math.abs(v) < .3) c.free[k] = 1; }); if (tok) { this.capture = null; this.prev = pr; c.done(tok); } }
    if (pr.some((v) => v) || Math.abs(A[0]) > .3) this.last = 'pad';
    // short and long presses: a button that also has a long action fires its short one on release
    const S = new Set(); for (let i = 0; i < pr.length; i++) { const L = B.long.has(i) && !this.simple; if (pr[i]) { const t = this.held[i] = (this.held[i] || 0) + dt; if (hit(i) && !L) S.add('b' + i); if (L && t >= HOLD && t - dt < HOLD) S.add('b' + i + 'L'); } else { if (L && this.prev[i] && (this.held[i] || 0) < HOLD) S.add('b' + i); this.held[i] = 0; } }
    const flick = (t) => { const on = val(t) > .55, was = this.hits.get(t); this.hits.set(t, on); return on && !was; };
    const off = (id) => this.simple && !SIMPLE.has(id) && !B.user[id]; /* simple driving answers to a handful of commands, and to those the player has set */ const down = (id) => !off(id) && (B.keys[id].some((k) => this.keys.has(k)) || B.pads[id].some((t) => !t.endsWith('L') && val(t) > .5)), press = (id) => this.virt.has(id) || (!off(id) && (B.keys[id].some((k) => this.edge.has(k)) || B.pads[id].some((t) => (t[0] === 'a' ? flick(t) : S.has(t))))), k = (id) => (B.keys[id].some((x) => this.keys.has(x)) ? 1 : 0), analog = (id, kind) => B.pads[id].reduce((m, t) => (kind && t[0] !== kind ? m : Math.max(m, val(t))), 0);
    // steering
    const cross = analog('left', 'b') - analog('right', 'b'), ks = clamp(k('left') - k('right') + cross, -1, 1), rate = ks ? (Math.sign(ks) !== Math.sign(this.kSteer) && this.kSteer ? 7 : 2.4 / (1 + speed * .018)) : 5; this.kSteer += clamp(ks - this.kSteer, -rate * dt, rate * dt); const gs = analog('left', 'a') - analog('right', 'a'), g = Math.sign(gs) * Math.pow(Math.abs(gs), 1.35), tc = this.touch; if (tc && (tc.s || tc.g || tc.b)) this.last = 'touch';
    const useK = Math.abs(this.kSteer) > .01 && Math.abs(g) < .02; this.analog = !useK; this.steer = damp(this.steer, useK ? this.kSteer : tc?.s || g, useK ? 14 : 18, dt);
    // pedals: triggers are read as they are, keys press the pedal progressively: a tap is a light touch, holding goes to the floor
    const foot = (now, on, up1, up2, off) => clamp(now + (on ? (now < .35 ? up1 : up2) : -off) * dt, 0, 1); this.kGas = foot(this.kGas, k('gas') || tc?.g, 3.4, 1.7, 7); this.kBrake = foot(this.kBrake, k('brake') || tc?.b, 3.6, 1.9, 8); this.throttle = Math.max(this.kGas, analog('gas')); this.brake = Math.max(this.kBrake, analog('brake')); this.hand = down('hand') ? 1 : 0;
    // camera: right stick, keys, mouse
    const free = (i) => (Object.values(B.pads).some((l) => l.some((t) => t.startsWith('a' + i))) ? 0 : A[i]); this.lookX = free(2) + k('lookR') + analog('lookR') - k('lookL') - analog('lookL'); this.lookY = free(3); { const kv = (a, b) => k(a) - k(b), f = this.fly ||= {}; /* free camera: left stick or driving keys move, paddles go up and down, triggers zoom */ f.x = clamp(A[0] + kv('right', 'left'), -1, 1); f.z = clamp(-A[1] + kv('gas', 'brake'), -1, 1); f.y = (down('up') ? 1 : 0) - (down('down') ? 1 : 0); f.zoom = analog('gas') - analog('brake'); f.fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || pr[10]; } this.lookBack = down('back'); const m = this.mouse; this.dragX = m.x; this.dragY = m.y; this.zoom = m.z; m.x = m.y = m.z = 0;
    for (const id of ['start', 'up', 'down', 'selD', 'selN', 'selR', 'selP', 'auto', 'mode', 'esc', 'cam', 'cine', 'free', 'shot', 'lights', 'high', 'indL', 'indR', 'hazard', 'reset', 'menu']) this[id] = press(id); this.horn = down('horn');
    // menu navigation
    this.nav = []; const rep = (i, n) => { if (hit(i)) this.nav.push(n); }; rep(12, 'up'); rep(13, 'down'); rep(14, 'left'); rep(15, 'right'); rep(0, 'ok'); rep(1, 'back'); rep(4, 'lb'); rep(5, 'rb'); rep(9, 'start'); rep(3, 'y'); rep(2, 'x'); const sx = A[0], sy = A[1], dir = Math.abs(sx) > .6 ? (sx > 0 ? 'right' : 'left') : Math.abs(sy) > .6 ? (sy > 0 ? 'down' : 'up') : null; if (dir) { this.navT = (this.navT || 0) - dt; if (this.navD !== dir) { this.nav.push(dir); this.navT = .38; } else if (this.navT <= 0) { this.nav.push(dir); this.navT = .12; } } this.navD = dir;
    this.prev = pr; const q = this.fresh; this.fresh = this.edge; this.edge = q; q.clear(); /* fresh: keys struck since the last frame, for the film and its question */ this.virt.clear();
  }
  rumble(strong, weak, ms = 60) { const a = this.pad?.actuator; const t = performance.now(); if (!a || (strong < .02 && weak < .02) || t - (this.rt || 0) < 45) return; this.rt = t; try { a.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })?.catch?.(() => {}); } catch { /* unsupported */ } }
}
