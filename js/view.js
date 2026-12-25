// What each view draws and in which order: the picture itself, the mirrors, the reflections and the shadows all ask here.
import { THREE, G, Q, clamp } from './core.js';
/** px: pixels per radian of the view being prepared, which decides what is too small to be drawn. small: a mirror or a reflection. shade: which part of the shadows is being drawn, '' for a picture. */
export const VIEW = { px: 1000, small: false, shade: '', part: [0, 1], inside: false, eye: new THREE.Vector3() };
/** Layers. 0 is the picture, 1 the scenery seen in mirrors and reflections, 2 the bodywork seen in the door mirrors. The others only cast shadows: CAST moving things, NEAR the sharp cascade, STILL what never moves, kept between pictures. */
export const LAYER = { REAR: 1, FLANK: 2, CAST: 3, NEAR: 4, STILL: 5 };
/** Announces a view before it is prepared. h: its height in pixels. */
export function look(cam, h, small = false) { VIEW.px = h / (2 * Math.tan(cam.fov * Math.PI / 360)); VIEW.small = small; VIEW.eye.setFromMatrixPosition(cam.matrixWorld); }
/** A number that changes with the frustum: several meshes that share one list of instances ask in turn, only the first one has to work. */
export const sig = (f) => { const P = f.planes; return P[0].constant * 1.31 + P[1].constant * 1.73 + P[2].constant * 2.17 + P[4].constant + P[0].normal.x * 977 + P[2].normal.y * 613 + P[1].normal.z * 389; };
export function seen(f, x, y, z, r) { const P = f.planes; for (let k = 0; k < 6; k++) { const p = P[k], q = p.normal; if (q.x * x + q.y * y + q.z * z + p.constant < -r) return false; } return true; }

// ---------------------------------------------------------------- order
// Opaque things go nearest first, so that what stands in front hides the pixels of what lies behind before they are worked out. The car and its cabin
// cover half of the picture, then the street, then the town, then the hills and the sea, whose materials are the dearest of all. The sky comes last.
const ORDER = { cabin: 1, body: 2, wheel: 3, road: 4, street: 5, town: 6, trim: 7, roof: 7, cliff: 8, far: 9, ground: 10, ring: 11, sea: 12, sky: 13 };
const BY = { road: 'road', side: 'road', wall: 'street', portal: 'street', bal: 'street', beam: 'street', posts: 'street', bld: 'town', trim: 'trim', roof: 'roof', nat: 'cliff', impostor: 'far', terrain: 'ground', ring: 'ring', boat: 'ring', bulbs: 'ring', sea: 'sea', quay: 'street', tree: 'trim' };
export const rank = (o, k) => { o.userData.rank = ORDER[k]; };
const of = (o) => o.userData.rank ??= ORDER[BY[o.name]] ?? ORDER.street;
/** The cabin hides the bodywork from the seat, the bodywork hides the cabin from outside. */
const swap = (r) => VIEW.inside ? r : r === 1 ? 2.5 : r;
export function order(a, b) { return swap(of(a.object)) - swap(of(b.object)) || a.material.id - b.material.id || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id; }

// ---------------------------------------------------------------- ground
const fr = new THREE.Frustum(), mx = new THREE.Matrix4(), list = [];
const range = (c, p) => { const dx = Math.max(0, Math.abs(p.x - c.x) - 128), dz = Math.max(0, Math.abs(p.z - c.z) - 128); return Math.hypot(dx, dz, Math.max(0, p.y - c.mx)); };
/** Squares of ground in the view, nearest first, coarser with the distance. k: how far each level of detail reaches. */
export function ground(T, cam, k = 1, all = false) {
  fr.setFromProjectionMatrix(mx.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth); for (const l of T.lods) l.n = 0; list.length = 0; const p = cam.position;
  for (const c of T.chunks) { if (c.mx < -.6 || !(all || fr.intersectsBox(c.box))) continue; c.d = range(c, p); list.push(c); } list.sort((a, b) => a.d - b.d);
  for (const c of list) { const q = c.d / k, l = T.lods[q < 260 ? 0 : q < 800 ? 1 : q < 2000 ? 2 : 3]; l.at.array[l.n * 2] = c.i; l.at.array[l.n * 2 + 1] = c.j; l.n++; }
  for (const l of T.lods) { l.m.geometry.instanceCount = l.n; l.m.visible = l.n > 0; l.at.clearUpdateRanges(); l.at.addUpdateRange(0, l.n * 2); l.at.needsUpdate = true; }
}
/** The ground as a caster: the squares that reach a cascade, asked by three.js when it draws that cascade. */
export function groundShade(T) {
  for (const [layer, shade] of [[LAYER.NEAR, 'near'], [LAYER.STILL, 'still']]) {
    const src = T.lods[0].m.geometry, g = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(T.chunks.length * 2), 2).setUsage(THREE.DynamicDrawUsage); g.index = src.index; g.setAttribute('position', src.attributes.position); g.setAttribute('aO', at); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); /* only its shadow is ever drawn */ m.name = 'terrain'; m.castShadow = true; m.customDepthMaterial = T.depthMat; m.layers.set(layer); m.matrixAutoUpdate = false; if (shade === 'still') still(m, 90000);
    m.intersectsFrustum = (f) => { if (VIEW.shade !== shade || !mine(m)) return false; let n = 0; for (const c of T.chunks) if (c.mx > -.6 && f.intersectsBox(c.box)) { at.array[n * 2] = c.i; at.array[n * 2 + 1] = c.j; n++; } g.instanceCount = n; at.clearUpdateRanges(); at.addUpdateRange(0, n * 2); at.needsUpdate = true; return n > 0; }; T.group.add(m);
  }
  for (const l of T.lods) l.m.castShadow = false;
}

// ---------------------------------------------------------------- shadows of what never moves
/** The far shadows are drawn in as many parts, one or two per picture. */
export const PARTS = 6; const load = Array(PARTS).fill(0);
/** Declares a caster that never moves: drawn with the kept shadows and in the sharp cascade, not in the moving pass. weight: triangles, to share the work out. */
export function still(m, weight = 0) { let s = 0; for (let k = 1; k < PARTS; k++) if (load[k] < load[s]) s = k; load[s] += weight || 1000; m.userData.part = s; m.layers.enable(LAYER.STILL); return m; }
/** Is this caster part of the shadows being drawn now? Always true for a picture. */
export function mine(m) { const s = VIEW.shade; return s === '' || s === 'near' || (s === 'still' && m.userData.part >= VIEW.part[0] && m.userData.part < VIEW.part[1]); }
/** Makes an ordinary mesh a still caster. */
export function settle(m) { if (m.userData.part !== undefined) return m; still(m, (m.geometry.index?.count || 3000) / 3 * (m.count || 1)); const own = m.intersectsFrustum; m.frustumCulled = true; const always = m.isInstancedMesh; m.intersectsFrustum = function (f) { return mine(this) && (always || own.call(this, f)); }; return m; }

// ---------------------------------------------------------------- many small things
/** Thousands of small fixed things of one kind (trees, flower pots, lamps): one draw call, holding only the ones in view. They are sorted into cells once; a list is copied again only when a cell enters or leaves the view. */
export class Scatter {
  /** w: numbers of colour per thing. r0, r: distances between which it is shown. size: of a cell, in metres. */
  constructor(w = 0, r = 200, r0 = 0, size = 48, flat = false) { this.flat = flat; /* distances on the map, height left out */ this.w = w; this.r = r; this.r0 = r0; this.size = size; this.map = new Map(); this.n = 0; this.p = new THREE.Vector3(1e9, 0, 0); this.turn = 0; this.live = []; }
  /** Turning, size and position of one thing. lim: share of the range at which this one disappears. */
  add(x, y, z, c, s, sx, sy, sz, col, lim = 1) { const k = Math.floor(x / this.size) * 65536 + Math.floor(z / this.size); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(x, y, z, c * sx, s * sx, sy, s * sz, c * sz, lim, col?.[0] ?? 1, col?.[1] ?? 1, col?.[2] ?? 1, Math.max(sx, sy, sz)); this.n++; }
  /** Sorts everything into cells. reach: radius of the model at size 1. */
  seal(reach) {
    const n = this.n, M = this.M = new Float32Array(n * 16), C = this.C = new Float32Array(n * this.w), L = this.L = new Float32Array(n); this.cells = []; let i = 0; for (const a of this.map.values()) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, big = 0, lim = 9; const start = i; for (let o = 0; o < a.length; o += 13, i++) { const t = i * 16, [x, y, z] = [a[o], a[o + 1], a[o + 2]]; M[t] = a[o + 3]; M[t + 2] = -a[o + 4]; M[t + 5] = a[o + 5]; M[t + 8] = a[o + 6]; M[t + 10] = a[o + 7]; M[t + 12] = x; M[t + 13] = y; M[t + 14] = z; M[t + 15] = 1; L[i] = a[o + 8]; for (let k = 0; k < this.w; k++) C[i * this.w + k] = k < 3 ? a[o + 9 + k] : 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); big = Math.max(big, a[o + 12]); lim = Math.min(lim, a[o + 8]); }
      const e = reach * big; this.cells.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + e, core: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2, start, n: i - start, lim, d: 0, i: this.cells.length }); } this.map = null; return this;
  }
  /** Everything it holds, one by one: f(x, z, cosine and sine of its turning, width factor, length factor). */
  each(f) { const go = (x, z, a, b, c, d) => { const w = Math.hypot(a, b) || 1; f(x, z, a / w, b / w, w, Math.hypot(c, d)); }; if (this.map) for (const a of this.map.values()) for (let o = 0; o < a.length; o += 13) go(a[o], a[o + 2], a[o + 3], a[o + 4], a[o + 6], a[o + 7]); else for (let o = 0, M = this.M; o < M.length; o += 16) go(M[o + 12], M[o + 14], M[o], -M[o + 2], M[o + 8], M[o + 10]); }
  /** Largest number of things within reach of any place. */
  peak() { let best = 0; const R = this.r; for (const a of this.cells) { let n = 0; for (const b of this.cells) if (Math.hypot(a.x - b.x, a.z - b.z) - a.core - b.core < R) n += b.n; if (n > best) best = n; } return best; }
  /** The cells within reach of the camera. Called when it has moved by a few metres. */
  near(p) { this.p.copy(p); this.turn++; const L = this.live; L.length = 0; for (const c of this.cells) { const d = c.d = Math.hypot(c.x - p.x, this.flat ? 0 : c.y - p.y, c.z - p.z); if (d - c.core < this.r) L.push(c); } L.sort((a, b) => a.d - b.d); }
  /** A list to draw from. meshes: the parts of the model, they share the list. r0: its own near limit. */
  list(meshes, cap, col, r0 = this.r0) { const mat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16).setUsage(THREE.DynamicDrawUsage), c = col && this.w ? new THREE.InstancedBufferAttribute(new Float32Array(cap * this.w), this.w).setUsage(THREE.DynamicDrawUsage) : null, t = { meshes, mat, col: c, cap, n: 0, key: NaN, sg: NaN, r0, hit: [] };
    for (const m of meshes) { m.instanceMatrix = mat; m.frustumCulled = true; m.count = 0; m.boundingSphere = new THREE.Sphere(); m.matrixAutoUpdate = false; m.intersectsFrustum = (f) => mine(m) && this.fill(t, f) > 0; } return t; }
  fill(t, f) {
    const s = sig(f) + this.turn * .0137; if (s === t.sg) return t.n; t.sg = s; const hit = t.hit; hit.length = 0; let key = this.turn, n = 0; for (const c of this.live) if (c.d + c.core >= t.r0 && seen(f, c.x, c.y, c.z, c.r)) { hit.push(c); key = (key * 33 + c.i + 1) | 0; } if (key === t.key) return t.n; t.key = key;
    const A = t.mat.array, C = t.col?.array, w = this.w, { M, L, r } = this, p = this.p, q2 = t.r0 * t.r0, skip = this.skip; for (const c of hit) {
      if (!skip && c.d + c.core < r * c.lim && c.d - c.core >= t.r0) { const k = Math.min(c.n, t.cap - n); A.set(M.subarray(c.start * 16, (c.start + k) * 16), n * 16); if (C) C.set(this.C.subarray(c.start * w, (c.start + k) * w), n * w); n += k; }
      else for (let i = c.start, e = c.start + c.n; i < e && n < t.cap; i++) { const o = i * 16, dx = M[o + 12] - p.x, dy = this.flat ? 0 : M[o + 13] - p.y, dz = M[o + 14] - p.z, d = dx * dx + dy * dy + dz * dz, l = r * L[i]; if (d > l * l || d < q2 || skip?.(o, M)) continue; for (let k = 0; k < 16; k++) A[n * 16 + k] = M[o + k]; if (C) for (let k = 0; k < w; k++) C[n * w + k] = this.C[i * w + k]; n++; }
      if (n >= t.cap) break; }
    for (const m of t.meshes) m.count = n; for (const [a, k] of [[t.mat, 16], [t.col, w]]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true; } return t.n = n;
  }
}
/** Material of the casters drawn in numbers. One of its own: shared with the single ones, three.js would change its program at each draw. */
export const DEPTH = new THREE.MeshDepthMaterial();
/** The casting twins of a kind: one for the sharp cascade, one for the kept shadows, so that neither depends on what the picture shows. */
export function shades(S, parts, group, name, cap, r0 = S.r0, far = parts) {
  for (const [layer, P] of [[LAYER.NEAR, parts], [LAYER.STILL, far]]) { const ms = P.map(([g, mat, depth]) => { const m = new THREE.InstancedMesh(g, mat, 1); m.castShadow = true; m.name = name; if (depth || !(mat.map && mat.alphaTest > 0)) m.customDepthMaterial = depth || DEPTH; m.layers.set(layer); if (layer === LAYER.STILL) still(m, g.index ? g.index.count / 3 * Math.min(cap, 60) : 3000); group.add(m); return m; }); S.list(ms, layer === LAYER.NEAR ? Math.min(cap, 700) : cap, false, r0);
    for (const m of ms) { const own = m.intersectsFrustum; m.intersectsFrustum = (f) => (VIEW.shade === 'near') === (layer === LAYER.NEAR) && VIEW.shade !== '' && own(f); } }
}
void G; void Q; void clamp;
