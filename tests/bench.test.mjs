import test from 'node:test'; import assert from 'node:assert/strict'; import { read } from './helpers.mjs';
// bench.js needs the page; its arithmetic does not
const src = String(read('js/bench.js')), pick = (n) => src.slice(src.indexOf('export function ' + n), src.indexOf('\n}', src.indexOf('export function ' + n)) + 2).replace('export ', ''); const one = (n) => src.split('\n').find((l) => l.startsWith('export function ' + n)).replace('export ', '');
const { stats, gap } = new Function(`${src.split('\n').find((l) => l.startsWith('const mean'))}\n${pick('stats')}\n${one('gap')}\nreturn { stats, gap };`)();
test('mean, slowest hundredth and spikes', () => { const ms = Array(198).fill(10).concat([50, 30]), s = stats(ms); assert.ok(Math.abs(s.mean - 10.3) < 1e-9); assert.ok(Math.abs(s.low - 25) < 1e-9); assert.equal(s.worst, 50); assert.equal(s.spikes, 2); assert.equal(stats([]).fps, 0); });
test('gap between views uses the card when it answers', () => { assert.ok(Math.abs(gap([{ mean: 16, gpu: 4 }, { mean: 16, gpu: 8 }]) - .5) < 1e-9); assert.ok(Math.abs(gap([{ mean: 10, gpu: 0 }, { mean: 20, gpu: 0 }]) - .5) < 1e-9); assert.equal(gap([{ mean: 10 }]), 0); });
