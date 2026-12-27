// In-car displays as textures. The artwork is drawn in a worker (screens-worker.js) and only the pixels that changed reach the graphics card.
// Copying a 2D canvas straight into a texture made the processor and the graphics card wait for each other at every picture, in the only views that show the displays.
import { THREE, Q, maxAniso } from './core.js';
import { Painter, Diff, SHEETS } from './screens-draw.js';

const all = {}; let worker = null, failed = false;
/** One worker for both cars. Without it (old browser, refused file) the page draws, still without the graphics card. */
function getWorker() {
  if (worker || failed) return worker; const give = (e) => { failed = true; worker = null; console.warn('Displays drawn by the page:', e?.message || e); for (const id in all) all[id].local(); };
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') { failed = true; return null; }
  try { worker = new Worker(new URL('./screens-worker.js', import.meta.url), { type: 'module' }); worker.onerror = give; worker.onmessage = ({ data }) => all[data.id]?.take(data); } catch (e) { give(e); } return worker;
}
const box = new THREE.Box2(), at = new THREE.Vector2();

export class Cluster {
  constructor(type) {
    this.type = type; this.k = Q.id === 'low' ? 1 : Q.id === 'medium' ? 1.5 : 2; this.t = 0; this.clock = 0; this.busy = false; this.queue = []; this.points = null; all[type] = this;
    for (const n in SHEETS[type]) { const [w, h, m] = SHEETS[type][n], k = Math.min(this.k, m), W = Math.round(w * k), H = Math.round(h * k), t = new THREE.DataTexture(new Uint8Array(W * H * 4), W, H); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = maxAniso; t.needsUpdate = true; this[n] = { tex: t }; }
    const w = getWorker(); if (w) w.postMessage({ make: type, k: this.k }); else this.local();
  }
  /** Draws here. The canvases live in main memory all the same. */
  local() { if (this.p) return; const p = this.p = new Painter(this.type, this.k, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })); this.diff = {}; for (const n in SHEETS[this.type]) this.diff[n] = new Diff(p[n]); p.track = this.points; this.busy = false; this.give(); document.fonts?.ready.then(() => { p.still(); this.give(); }); }
  give() { for (const n in this.diff) if (this.p[n].fresh) for (const q of this.diff[n].take()) this.queue.push({ n, ...q }); }
  take({ L, tick }) { if (tick) this.busy = false; this.queue.push(...L); this.waiting?.(); }
  /** Course of the road, x and z in turn, for the map. */
  route(points) { this.points = points; if (this.p) this.p.track = points; else worker?.postMessage({ id: this.type, track: points }); }
  /** hz: how often the displays are worth drawing again. Far fewer times when they are only seen through the glass. */
  update(dt, s, hz = 30) {
    this.t += dt; this.boot = s.state === 'off' ? 0 : Math.min(9, (this.boot ?? 9) + dt); this.clock += dt; if (this.t < 1 / hz - .002 || this.busy) return; this.t = 0; if (s.state === 'off' && this.dark) return; this.dark = s.state === 'off';
    if (this.p) { this.p.paint(s, this.boot, this.clock); this.give(); } else { this.busy = true; worker.postMessage({ id: this.type, s: { ...s }, boot: this.boot, clock: this.clock }); }
  }
  /** Sends the waiting pixels to the graphics card, once per picture at most. */
  flush(renderer) {
    if (!this.queue.length) return; const L = this.queue; this.queue = []; const last = {}; L.forEach((q, i) => { last[q.n] = i; });
    L.forEach((q, i) => { const dst = this[q.n].tex; q.image = { data: q.data, width: q.w, height: q.h }; src.image = q.image; dst.generateMipmaps = last[q.n] === i; box.min.set(0, 0); box.max.set(q.w, q.h); renderer.copyTextureToTexture(src, dst, box, at.set(q.x, q.y)); dst.generateMipmaps = true; });
  }
  /** For tests: the next picture of the displays has arrived. */
  settle() { return this.p || (!this.busy && this.queue.length) ? Promise.resolve() : new Promise((r) => { this.waiting = () => { this.waiting = null; r(); }; }); }
}
const src = new THREE.DataTexture(new Uint8Array(4), 1, 1); src.colorSpace = THREE.SRGBColorSpace;
/** Source UV rectangles (image space, y down) -> print canvas rectangles in layout units. */
export const PRINT = [
  [[-.006, .144, .981, .238], [0, 0, 2048, 200]], [[.110, .256, .607, .319], [0, 210, 1100, 350]], [[.227, .052, .374, .129], [1120, 210, 1520, 420]], [[.424, .404, .517, .449], [1540, 210, 1790, 340]], [[.547, .404, .639, .452], [1795, 210, 2045, 340]], [[.002, .029, .184, .120], [700, 380, 1100, 500]],
];
