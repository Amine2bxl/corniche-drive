// A straight, flat, very wide road and helpers to drive the simulation on it.
import { load } from './helpers.mjs';
const { Road } = await load('js/road.js'), { Vehicle } = await load('js/physics.js'), { PACKS } = await load('js/catalog.js');
export const SP = { rs6: { f: { T: .369 }, r: { T: .369 }, len: 4.995, wid: 1.96 }, svj: { f: { T: .3235 }, r: { T: .356 }, len: 4.943, wid: 2.098 } };
const M = 20000; export const flat = Object.create(Road.prototype);
Object.assign(flat, { M, x: new Float32Array(M), y: new Float32Array(M), z: Float32Array.from({ length: M }, (_, i) => i * 2), w: new Float32Array(M).fill(600), k: new Float32Array(M), tun: new Uint8Array(M), tx: new Float32Array(M), tz: new Float32Array(M).fill(1), urb: new Float32Array(M), lim: [new Float32Array(M).fill(900), new Float32Array(M).fill(900)], strip: new Int16Array(M * 36), P: {} });
export const I = (o) => ({ throttle: 0, brake: 0, steer: 0, hand: 0, analog: 1, ...o });
export function car(type, { mode, esc, pack = 0, warm = true } = {}) { const v = new Vehicle(flat); v.setCar(type, PACKS[type][pack], SP[type]); v.place(100, 0); if (warm) v.warm(); if (mode) v.setMode(mode); if (esc) v.setEsc(esc); v.ev.length = 0; return v; }
/** Put the car at a steady speed in a gear, with engine and wheels turning together. */
export function roll(v, kmh, gear) { v.vx = kmh / 3.6; for (let i = 0; i < 4; i++) v.w[i] = v.vx / (i < 2 ? v.spec.f.T : v.spec.r.T); v.box.engage(gear); v.box.k = 1; v.box.closed = true; v.box.wt = v.engine.w = Math.abs(v.shaft * v.box.ratio(gear)); v.logic.reset(); return v; }
/** Drive for `T` seconds. `input` is an object or a function of time. `each` sees every step, with the events of that step. */
export function drive(v, input, T, each, dt = 1 / 120) { for (let t = 0; t < T - 1e-9; t += dt) { v.ev.length = 0; v.step(dt, typeof input === 'function' ? input(t) : input); if (each?.(t + dt, v, v.ev) === false) return t + dt; } return T; }
