// Sounds around the car: plain functions, without a browser.
import test from 'node:test'; import assert from 'node:assert/strict'; import { hum, hidden, fade } from '../js/surround.js';
test('Other cars keep their engine in an ordinary range', () => { for (let v = 0; v < 40; v += .5) for (const s of [0, .5, 1]) { const rpm = hum(v, s) * 30; assert.ok(rpm >= 780 && rpm < 3200, `${v} m/s: ${rpm}`); } assert.ok(hum(12) !== hum(20)); });
test('Farther is quieter, and silent past the limit', () => { let last = 9; for (let r = 2; r < 120; r += 4) { const f = fade(r); assert.ok(f <= last); last = f; } assert.equal(fade(115), 0); assert.ok(fade(2) > .99); });
test('A hill hides the car, open ground does not', () => {
  const a = { x: 0, y: 3, z: 0 }, b = { x: 60, y: 1, z: 0 }; assert.equal(hidden(a, b, () => 0, false, false), 0); assert.equal(hidden(a, b, (x) => (Math.abs(x - 30) < 10 ? 9 : 0), false, false), 1); const half = hidden(a, b, (x) => (Math.abs(x - 30) < 10 ? 3 : 0), false, false); assert.ok(half > 0 && half < 1);
});
test('Tunnel walls: together inside is clear, one in and one out is not', () => { const a = { x: 0, y: 3, z: 0 }, b = { x: 30, y: 1, z: 0 }, hill = () => 50; assert.equal(hidden(a, b, hill, true, true), 0); assert.ok(hidden(a, b, () => 0, true, false) > .8); assert.ok(hidden(a, b, () => 0, false, true) > .8); });
