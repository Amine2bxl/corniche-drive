// Static scenery in one mesh per material. The world is cut into hundreds of pieces so that the ones out of view are skipped, but every
// piece used to cost one draw call. Here the pieces share one buffer: the ones in view are drawn as a few long runs of it.
import { THREE, breath } from './core.js';
import { VIEW } from './view.js';
const BRIDGE = 1200; // a hidden gap shorter than this many indices is drawn with its neighbours: cheaper than another draw call
const REACH = { trim: 420 }; // metres beyond which a kind of piece is finer than a pixel on any screen: mouldings of a few centimetres
const SETS = 8; // three.js keeps the runs of the main view while it draws the shadow cascades: one set of runs per view being prepared

export class Batch extends THREE.Mesh {
  /** meshes: same material, same attributes, placed in world space (no transform of their own). */
  constructor(meshes) {
    const A = meshes[0].geometry.attributes, g = new THREE.BufferGeometry(), nv = meshes.reduce((s, m) => s + m.geometry.attributes.position.count, 0), ni = meshes.reduce((s, m) => s + m.geometry.index.count, 0);
    for (const k in A) { const { itemSize, normalized, array } = A[k], out = new array.constructor(nv * itemSize); let o = 0; for (const m of meshes) { const a = m.geometry.attributes[k].array; out.set(a, o); o += a.length; } g.setAttribute(k, new THREE.BufferAttribute(out, itemSize, normalized)); }
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), n = meshes.length; super(g, [meshes[0].material]); this.start = new Uint32Array(n + 1); this.ball = new Float32Array(n * 4);
    let v = 0, i = 0; meshes.forEach((m, c) => { const q = m.geometry, a = q.index.array; this.start[c] = i; for (let k = 0; k < a.length; k++) idx[i++] = a[k] + v; v += q.attributes.position.count; if (!q.boundingSphere) q.computeBoundingSphere(); const s = q.boundingSphere; this.ball.set([s.center.x, s.center.y, s.center.z, s.radius], c * 4); }); this.start[n] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); this.n = n; this.sets = Array.from({ length: SETS }, () => []); this.turn = 0; this.matrixAutoUpdate = false; const m = meshes[0]; this.name = m.name; this.reach = REACH[m.name]; this.castShadow = m.castShadow; this.receiveShadow = m.receiveShadow; this.renderOrder = m.renderOrder;
  }
  /** Asked by three.js for every view and every shadow cascade: lists the runs to draw, nearest first. */
  intersectsFrustum(f) {
    const P = f.planes, B = this.ball, S = this.start, set = this.sets[this.turn = (this.turn + 1) % SETS], cam = VIEW.eye, far = VIEW.shade ? 1e9 : this.reach || 1e9, tiny = VIEW.shade ? 0 : (VIEW.small ? 1.5 : .7) / VIEW.px, out = this.geometry.groups = []; let c = 0, run = null;
    for (let i = 0; i < this.n; i++) {
      const x = B[i * 4], y = B[i * 4 + 1], z = B[i * 4 + 2], r = B[i * 4 + 3]; let see = true; for (let k = 0; k < 6; k++) { const p = P[k], q = p.normal; if (q.x * x + q.y * y + q.z * z + p.constant < -r) { see = false; break; } } if (!see) continue;
      const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r; if (d > far || r < d * tiny) continue; if (run && S[i] - run.start - run.count <= BRIDGE) { run.count = S[i + 1] - run.start; if (d < run.d) run.d = d; continue; }
      run = set[c++] ||= { start: 0, count: 0, materialIndex: 0, d: 0 }; run.start = S[i]; run.count = S[i + 1] - S[i]; run.d = d; out.push(run);
    }
    if (c > 1) out.sort((a, b) => a.d - b.d); return c > 0;
  }
}
/** Position on a curve that keeps close places close together, so that what is seen at once lies side by side in the buffer. */
const spread = (v) => { v &= 0xffff; v = (v | v << 8) & 0x00ff00ff; v = (v | v << 4) & 0x0f0f0f0f; v = (v | v << 2) & 0x33333333; return (v | v << 1) & 0x55555555; };
const curve = (m) => { if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const c = m.geometry.boundingSphere.center; return (spread((c.x + 16000) / 100 | 0) | spread((c.z + 16000) / 100 | 0) << 1) >>> 0; };
/** Replace the static meshes of a group by batches. scattered: they do not already follow each other along the road. */
export async function batch(group, scattered = false) {
  const sets = new Map(); for (const m of group.children) { if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || Array.isArray(m.material) || !m.geometry.index || m.geometry.isInstancedBufferGeometry || m.children.length) continue; m.updateMatrix(); if (m.matrix.elements.some((v, i) => Math.abs(v - (i % 5 ? 0 : 1)) > 1e-9)) continue;
    const at = m.geometry.attributes, k = [m.material.uuid, m.name, m.castShadow, m.receiveShadow, m.renderOrder, ...Object.keys(at).sort().map((n) => `${n}${at[n].itemSize}${at[n].array.constructor.name}${at[n].normalized}`)].join('|'); sets.has(k) ? sets.get(k).push(m) : sets.set(k, [m]); }
  for (const list of sets.values()) { if (list.length < 3) continue; await breath(); if (scattered) { const at = new Map(list.map((m) => [m, curve(m)])); list.sort((a, b) => at.get(a) - at.get(b)); } const b = new Batch(list); for (const m of list) { group.remove(m); m.geometry.dispose(); } group.add(b); }
  return group;
}
