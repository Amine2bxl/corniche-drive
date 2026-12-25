// The garage opens before the survey of the ground is read: its height is written in main.js, and checked here against the survey.
import test from 'node:test'; import assert from 'node:assert/strict'; import { read } from './helpers.mjs';
const [, X, Y, Z] = String(read('js/main.js')).match(/export const GP = new V3\(([-\d.]+), ([-\d.]+), ([-\d.]+)\)/).map(Number);
const m = JSON.parse(read('assets/world/world.json')), b = read('assets/world/terrain.bin'), H = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const at = (i, j) => H[j * m.nx + i] * m.hscale + m.hoff, h = (x, z) => { const u = (x - m.x0) / m.dx, v = (z - m.z0) / m.dx, i = u | 0, j = v | 0, a = u - i, c = v - j; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - c) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * c; };
test('the house stands 35 cm over the highest ground beneath it', () => { let q = -1e9; for (let x = -10; x <= 14; x += 2) for (let z = -8; z <= 14; z += 2) q = Math.max(q, h(X + x, Z + z)); assert.ok(Math.abs(q + .35 - Y) < .001, `written ${Y}, measured ${q + .35}`); });
