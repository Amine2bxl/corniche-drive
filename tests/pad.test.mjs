// Any controller, and the simple way to drive.
import test from 'node:test'; import assert from 'node:assert/strict'; import { load } from './helpers.mjs'; import { car, drive, I } from './flat.mjs';
const { Pads, LEARN, RAW } = await load('js/gamepad.js'), { Easy } = await load('js/sim/easy.js');
let LIST = []; Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => LIST, language: 'fr-FR' }, configurable: true });
const btn = (n, on = {}) => Array.from({ length: n }, (_, i) => ({ value: on[i] || 0, pressed: (on[i] || 0) > .5 }));
const mk = (o) => ({ index: 0, connected: true, id: 'test', mapping: '', axes: [0, 0, 0, 0], buttons: btn(16), ...o });
const read = (P, ...pads) => { LIST = pads; return P.read(1 / 60); };

test('standard controller: sticks and triggers pass through, a drifting stick is centred', () => {
  const P = new Pads(); for (let i = 0; i < 400; i++) read(P, mk({ mapping: 'standard', axes: [.07, 0, 0, 0] })); let o = read(P, mk({ mapping: 'standard', axes: [.07, 0, 0, 0] })); assert.equal(o.a[0], 0);
  o = read(P, mk({ mapping: 'standard', axes: [1, 0, 0, 0], buttons: btn(17, { 7: .4 }) })); assert.ok(o.a[0] > .95); assert.equal(o.b[7], .4); o = read(P, mk({ mapping: 'standard', axes: [-1, 0, 0, 0] })); assert.ok(o.a[0] < -.95);
});
/** The stick goes through the given positions, [value, seconds], and the last reading comes back. Positions tremble a little when `held` by a thumb. */
const stick = (P, seq, parked = false, hz = 60) => { let o, n = 0; for (const [v, sec, held] of seq) for (let i = 0; i < sec * hz; i++) { n++; LIST = [mk({ mapping: 'standard', axes: [v + (held ? .02 * Math.sin(n * .9) : 0), 0, 0, 0] })]; o = P.read(1 / hz, parked); } return o.a[0]; };
for (const hz of [60, 240]) test(`a stick let go never steers, at ${hz} pictures per second`, () => {
  assert.equal(stick(new Pads(), [[0, 1], [-.08, 1], [-.14, 1], [-.2, 3], [0, .1]], false, hz), 0, 'after a long light push to the left'); assert.equal(stick(new Pads(), [[0, 1], [-.2, 6, true], [0, .1]], false, hz), 0);
  for (const r of [.15, .25, -.3]) assert.equal(stick(new Pads(), [[r, 1.2]], true, hz), 0, 'worn, resting at ' + r); let P = new Pads(); stick(P, [[0, 1]], true, hz); assert.equal(stick(P, [[1, .5], [.2, .5], [1, .5], [.2, .5]], false, hz), 0, 'stays to the right after a flick'); assert.ok(P.out.rest[0].drift > .19); assert.equal(stick(P, [[0, .1]], false, hz), 0, 'and the true centre stays a centre');
});
test('a steady push while driving is steering, however long, and full lock stays reachable on both sides', () => {
  const P = new Pads(); stick(P, [[0, 1]], true); assert.ok(stick(P, [[.3, 8]]) > .2); assert.ok(stick(P, [[-.3, 8, true]]) < -.2); assert.equal(stick(P, [[1, .1]]), 1); assert.equal(stick(P, [[-1, .1]]), -1); const W = new Pads(); stick(W, [[.25, 1.2]], true); assert.equal(stick(W, [[1, .1]]), 1); assert.equal(stick(W, [[-1, .1]]), -1); assert.ok(stick(W, [[-.3, .1]]) < -.15, 'the sound side keeps its range');
});
test('the player can recentre the sticks at once', () => { const P = new Pads(); stick(P, [[0, 1]], true); assert.ok(stick(P, [[.45, .5]], true) > .3); assert.ok(P.centre()); assert.equal(stick(P, [[.45, .1]]), 0); });
test('raw Xbox layout: triggers on axes resting at -1 are pedals, never pressed before they move', () => {
  const P = new Pads(), id = 'Microsoft X-Box One pad (045e)', at = (lt, rt, x = 0) => mk({ id, axes: [x, 0, lt, 0, 0, rt, 0, 0], buttons: btn(11) }); let o = read(P, at(0, 0)); assert.equal(o.b[7], 0); read(P, at(-1, -1)); o = read(P, at(-1, 1)); assert.equal(o.b[7], 1); assert.equal(o.b[6], 0); o = read(P, at(0, -1, .8)); assert.ok(Math.abs(o.b[6] - .5) < .01); assert.ok(o.a[0] > .7);
});
test('raw PlayStation layout: cross is A, the cross pad is read from its single axis', () => {
  const P = new Pads(), id = 'Wireless Controller (Vendor: 054c Product: 0ce6)', at = (h, on) => mk({ id, axes: [0, 0, 0, -1, -1, 0, 0, 0, 0, h], buttons: btn(14, on) }); read(P, at(1.286, {})); let o = read(P, at(1.286, { 1: 1 })); assert.equal(o.b[0], 1); assert.equal(o.b[2], 0); o = read(P, at(.714, {})); assert.equal(o.b[14], 1); assert.equal(o.b[15], 0); assert.ok(RAW.sony);
});
test('an idle phantom device never takes the place of the controller being used', () => {
  const P = new Pads(), ghost = () => mk({ index: 0, id: 'keyboard thing', mapping: '', axes: [.5, .5], buttons: btn(20), timestamp: performance.now() + 1e6 }), pad = (g) => mk({ index: 1, id: 'pad', mapping: 'standard', buttons: btn(17, g) }); read(P, ghost(), pad({})); read(P, ghost(), pad({ 7: 1 })); const o = read(P, ghost(), pad({ 7: .6 })); assert.equal(P.raw.id, 'pad'); assert.equal(o.b[7], .6);
});
test('teaching: eight gestures are enough for a completely unknown controller', () => {
  const P = new Pads(), rest = [0, 0, 1, 1, 0], id = 'Mystery wheel', at = (ax = {}, on = {}) => mk({ id, axes: rest.map((v, i) => ax[i] ?? v), buttons: btn(24, on) }); const hold = (n, ax, on) => { for (let i = 0; i < n; i++) read(P, at(ax, on)); }; hold(5); const asked = []; let end = false; assert.ok(P.begin((q) => { if (q) asked.push(q[0]); else end = true; })); hold(40);
  for (const [ax, on] of [[{ 0: .9 }], [{ 2: -1 }], [{ 3: -1 }], [{}, { 12: 1 }], [{}, { 13: 1 }], [{}, { 6: 1 }], [{}, { 3: 1 }], [{}, { 9: 1 }]]) { hold(20, ax, on); hold(40); } assert.ok(end, 'finished, asked ' + asked); assert.deepEqual(asked, LEARN.map((q) => q[0]));
  hold(3); let o = read(P, at({ 2: 0 })); assert.ok(Math.abs(o.b[7] - .5) < .02, 'accelerator follows the pedal: ' + o.b[7]); o = read(P, at({ 0: -.9 })); assert.ok(o.a[0] < -.9); o = read(P, at({}, { 12: 1 })); assert.equal(o.b[5], 1);
});

for (const type of ['rs6', 'svj']) {
  const make = () => { const v = car(type, { warm: false }), z = new Easy(); v.lc.easy = true; const go = (inp, T, each) => { for (let t = 0; t < T; t += 1 / 60) { v.ev.length = 0; v.step(1 / 60, z.update(1 / 60, I(inp), v)); each?.(t, v); } return v; }; const stop = (b = 1) => { for (let i = 0; i < 600 && v.vx > .3; i++) go({ brake: b }, 1 / 60); go({}, .25); }; return { v, z, go, stop }; };
  test(`${type} simple: the accelerator alone starts the engine and drives off`, () => { const { v, go } = make(); assert.equal(v.engine.state, 'off'); go({ throttle: 1 }, 5); assert.equal(v.engine.state, 'running'); assert.equal(v.sel, 'D'); assert.ok(v.kmh > 60, v.kmh + ' km/h'); });
  test(`${type} simple: brake stops, then the same pedal reverses, then the accelerator goes forward again`, () => {
    const { v, go, stop } = make(); go({ throttle: .6 }, 4); stop(); assert.ok(Math.abs(v.vx) < .4, 'waits when nothing is pressed'); go({ brake: 1 }, 3); assert.equal(v.sel, 'R'); assert.ok(v.vx < -2, 'reverses at ' + v.kmh); assert.ok(v.vx > -10); go({ throttle: 1 }, 4); assert.equal(v.sel, 'D'); assert.ok(v.vx > 5); assert.equal(v.engine.state, 'running');
  });
  test(`${type} simple: a stop with the brake held does not jump into reverse at once`, () => { const { v, go } = make(); go({ throttle: .6 }, 3); let stop = 0; go({ brake: .8 }, 6, (t, c) => { if (!stop && Math.abs(c.vx) < .3) stop = t; if (stop && t < stop + .4) assert.equal(c.sel, 'D'); }); assert.ok(stop); });
  test(`${type} simple: both pedals prepare the launch control in any mode, and the mode comes back`, () => {
    const { v, go } = make(); v.setMode(type === 'svj' ? 'strada' : 'comfort'); const m = v.mode.id; go({ throttle: .3 }, 2); go({ brake: 1 }, 2); const seen = new Set(); go({ brake: 1, throttle: 1 }, 3, (t, c) => seen.add(c.launch)); assert.ok(seen.has('ready'), [...seen].join()); assert.ok(Math.abs(v.vx) < .5); go({ throttle: 1 }, 3.6, (t, c) => seen.add(c.launch)); assert.ok(seen.has('go')); assert.ok(v.kmh > 85, v.kmh + ' km/h'); go({ throttle: 1 }, 6); assert.equal(v.mode.id, m); assert.equal(v.esc, 'on'); assert.ok(v.auto);
  });
  test(`${type} simple: holds the car still without any pedal, and restarts after a stall`, () => { const { v, go, stop } = make(); go({ throttle: .4 }, 2.5); stop(); go({}, 3); assert.ok(Math.abs(v.vx) < .3, v.vx + ' m/s'); v.engine.state = 'stalled'; v.engine.w = 0; go({ throttle: .6 }, 4); assert.equal(v.engine.state, 'running'); assert.ok(v.vx > 3); });
  void drive;
}
