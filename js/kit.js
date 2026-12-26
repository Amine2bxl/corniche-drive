// Fitted parts made for this game: arch flares, splitter, radiator screen. Their shapes come from the measured bodywork (tools/assets/kit.mjs), so they follow the metal of each car.
import { THREE } from './core.js';
import { hard } from './materials.js';
let data = null, asked = null;
/** Reads the measures once for both cars. */
export const loadKit = () => asked ||= fetch('assets/kit.json').then((r) => { if (!r.ok) throw new Error('kit.json ' + r.status); return r.json(); }).then((j) => { data = j; }).catch((e) => { asked = null; throw e; });
export const relievo = (type) => data[type];
/** How much further out the wheels stand under the flares, metres. */
export const TRACK = .012;
const mirrored = (g) => { const m = g.clone(), p = m.attributes.position, ix = m.index.array; for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i)); for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } m.computeVertexNormals(); return m; };

export class Kit {
  /** mat: material of the carbon parts, shared with the rest of the outside. */
  constructor(type, mat) {
    const D = data[type]; this.root = new THREE.Group(); this.wide = new THREE.Group(); this.root.add(this.wide); const add = (g, m, to = this.wide) => { const o = new THREE.Mesh(g, m); o.receiveShadow = true; o.name = 'kit|fitted'; to.add(o); return o; };
    for (const f of D.flares) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(f.p, (x) => x / 1e4), 3)); g.setIndex(f.i); g.computeVertexNormals(); add(g, mat); add(mirrored(g), mat); }
    if (type === 'svj') this.splitter(D.lip, mat, add);
    if (type === 'rs6') { // the grille is a real mesh: behind it, the dark core of the radiators instead of the cabin
      const core = hard({ color: 0x060607, rough: .7 }); this.core = core; const g = new THREE.PlaneGeometry(1.24, .58, 24, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, -.30 * p.getX(i) ** 2); g.computeVertexNormals(); add(g, core, this.root).position.set(0, .50, 2.30); }
  }
  /** A thin blade under the nose. It reaches a little further than the original lip, more at the corners, and ends in two low fences. */
  splitter(lip, mat, add) {
    const L = lip.filter((p) => p[0] <= .90), z = L.map((p) => p[3]); for (let r = 0; r < 4; r++) for (let i = 1; i < z.length - 1; i++) z[i] = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4; const y = Math.min(...L.map((p) => p[1])) - .004, S = []; for (let i = L.length - 1; i > 0; i--) S.push([-L[i][0], z[i]]); L.forEach((p, i) => S.push([p[0], z[i]]));
    const P = [], I = [], T = .0065; S.forEach(([x, zz]) => { const o = zz + .026 + .030 * (x / .9) ** 2; for (const [dz, dy] of [[-.16, 0], [-.012, 0], [-.003, -.0012], [0, -T / 2], [-.003, -T + .0012], [-.012, -T], [-.16, -T]]) P.push(x, y + dy, o + dz); }); const m = 7; for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); add(g, mat);
    const e = S[S.length - 1], s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(.17, 0); s.lineTo(.155, .018); s.quadraticCurveTo(.07, .050, 0, .052); s.closePath(); for (const q of [-1, 1]) { const f = add(new THREE.ExtrudeGeometry(s, { depth: .004, bevelEnabled: true, bevelSize: .0008, bevelThickness: .0008, bevelSegments: 1 }), mat); f.rotation.y = -Math.PI / 2; f.position.set(q * (e[0] - .004) + .002, y - .001, e[1] - .115); }
  }
}
