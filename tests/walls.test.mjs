// The help that keeps the car off the walls, on the real road, with a player who reacts late and never lifts.
import test from 'node:test'; import assert from 'node:assert/strict'; import { load, read } from './helpers.mjs'; import { SP } from './flat.mjs';
const { Road } = await load('js/road.js'), { Vehicle } = await load('js/physics.js'), { PACKS } = await load('js/catalog.js'), { Easy, laneHelp, wallGuard } = await load('js/sim/easy.js');
const rd = (n) => { const b = read('assets/world/' + n); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, R = new Road(rd('road.bin'), rd('strip.bin'), JSON.parse(read('assets/world/world.json')), new Float32Array(rd('bld.bin')));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), one = (x) => Math.max(-1, Math.min(1, x));
function run(type, s, guard, T = 25) {
  const v = new Vehicle(R), ez = new Easy(), dt = 1 / 120, late = []; v.setCar(type, PACKS[type][0], SP[type]); v.place(s, 1.9, 1); v.warm(); let touch = 0, dist = 0, pd = 1, st = 0;
  for (let t = 0; t < T; t += dt) {
    if (v.speed > 2) pd = Math.sin(v.yaw) * v.P.tx + Math.cos(v.yaw) * v.P.tz > 0 ? 1 : -1; const i = R.i(v.P.i + pd * Math.round((6 + v.vx * .7) / 2)), w = one(wrap(Math.atan2(R.x[i] - R.tz[i] * 1.5 * pd - v.x, R.z[i] + R.tx[i] * 1.5 * pd - v.z) - v.yaw) * 2.6);
    late.push(Math.abs(w) < .12 ? 0 : w); st += Math.max(-dt * 5, Math.min(dt * 5, (late.length > 30 ? late.shift() : 0) - st)); const go = ez.update(dt, { throttle: 1, brake: 0, steer: st, hand: 0, analog: true }, v); go.steer = laneHelp(v, R, pd, go.steer, .8); if (guard) wallGuard(v, R, pd, go);
    v.hit = 0; v.ev.length = 0; v.step(dt, go); dist += v.speed * dt; if (v.scrape > .02 || v.hit > .1) touch += dt; assert.ok(Number.isFinite(v.x + v.z + v.yaw));
  } return { touch: touch / T, kmh: dist / T * 3.6 };
}
for (const type of ['rs6', 'svj']) test(`${type}: a clumsy player flat out hardly touches the walls, and still goes fast`, () => {
  let on = 0, off = 0, kmh = 0; const at = [1440, 40, 13700, 20050]; for (const s of at) { const a = run(type, s, true), b = run(type, s, false); on += a.touch / at.length; off += b.touch / at.length; kmh += a.kmh / at.length; } assert.ok(on < .03, `${(on * 100).toFixed(1)} % of the time against ${(off * 100).toFixed(1)} % without the help`); assert.ok(on < off / 4); assert.ok(kmh > 60, kmh + ' km/h');
});
test('the guard does nothing in the middle of a straight, nor with the handbrake', () => {
  const v = new Vehicle(R); v.setCar('rs6', PACKS.rs6[0], SP.rs6); let s = 0, best = 9; for (let i = 0; i < R.M; i += 5) { let k = 0; for (let j = 0; j < 40; j++) k = Math.max(k, Math.abs(R.k[R.i(i + j)])); if (k < best) { best = k; s = i; } } v.place(s * 2, 1.9, 1); v.vx = 20; const go = { throttle: 1, brake: 0, steer: .1, hand: 0 }; assert.equal(wallGuard(v, R, 1, go), 0); assert.deepEqual(go, { throttle: 1, brake: 0, steer: .1, hand: 0 }); go.hand = 1; v.yaw += .4; assert.equal(wallGuard(v, R, 1, go), 0);
});
