// What the driver feels: springs driven by the car, stable at any frame rate, stronger with a single dry clutch than with a torque converter.
import test from 'node:test'; import assert from 'node:assert/strict';
import { Feel } from '../js/feel.js';
const run = (type, dt, sharp = 1) => { const f = new Feel(); let hi = 0, lo = 0; f.shift('out', type, 1, sharp); for (let t = 0; t < .05; t += dt) f.step(dt, { gz: .1 }); f.shift('up', type, 1, sharp); for (let t = 0; t < 1.5; t += dt) { f.step(dt, { gz: .5 }); hi = Math.max(hi, f.z); lo = Math.min(lo, f.z); } return { hi, lo, end: Math.abs(f.z), nod: Math.abs(f.pitch) }; };
test('A change throws the head back, then everything settles', () => { const a = run('svj', 1 / 60); assert.ok(a.lo < -.008 && a.lo > -.05, `peak ${a.lo}`); assert.ok(a.end < .003, `rest ${a.end}`); });
test('The Aventador is felt more than the RS 6', () => { assert.ok(run('svj', 1 / 60).lo < run('rs6', 1 / 60).lo * 1.25); });
test('A calm mode is softer than a hard one', () => { assert.ok(run('svj', 1 / 60, .2).lo > run('svj', 1 / 60, 1).lo); });
test('Same movement at 30 and 144 images per second', () => { const a = run('svj', 1 / 30), b = run('svj', 1 / 144); assert.ok(Math.abs(a.lo - b.lo) < .006, `${a.lo} ${b.lo}`); });
test('Extreme input never leaves the cabin', () => { const f = new Feel(); for (let i = 0; i < 600; i++) { f.step(1 / 60, { gz: i % 7 ? 3 : -3, heaveV: Math.sin(i) * 4, bump: 1, torque: 1 }); if (i % 20 === 0) f.hit(1); assert.ok(Math.abs(f.z) < .12 && Math.abs(f.y) < .09 && Math.abs(f.pitch) < .08, `${f.z} ${f.y} ${f.pitch}`); } });
