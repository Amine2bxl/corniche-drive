// Accessories mounted on the car: roof bars and roof box (RS6), towing strap, camera behind the windscreen. Each one rests on the measured bodywork.
import { THREE, patch, maxAniso } from './core.js';
import { hard } from './materials.js';
import { relief } from './plates.js';
export const RACKS = [{ id: 'sans', n: 'Sans' }, { id: 'barres', n: 'Barres de toit' }, { id: 'coffre', n: 'Coffre noir brillant' }, { id: 'coffreC', n: 'Coffre ton carrosserie' }];
export const STRAPS = [{ id: 'sans', n: 'Sans', c: null }, { id: 'rouge', n: 'Rouge', c: '#a01216' }, { id: 'jaune', n: 'Jaune', c: '#d9a400' }, { id: 'noir', n: 'Noire', c: '#121214' }, { id: 'bleu', n: 'Bleue', c: '#123f9a' }];
export const DASH = [{ id: 'sans', n: 'Sans' }, { id: 'avec', n: 'Derrière le pare-brise' }];
/** Where the strap is bolted: x, y on the nose. Where the camera hangs: x, y on the windscreen. */
const TOW = { rs6: [-.50, .37], svj: [-.36, .30] }, CAM = { rs6: [-.22, 1.25], svj: [-.21, .975] }, BARS = [-.24, -1.00];
const rounded = (w, h, r) => { const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return s; };
const solid = (s, d, bevel) => new THREE.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -d / 2 + bevel);
const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }, bump = (x, w) => Math.exp(-((x / w) ** 2));

/** Half widths and heights of the box at s, 0 at the nose and 1 at the tail: low pointed nose, highest behind the middle, cut-off tail. */
export function boxAt(s, o = BOX) { const t = 2 * s - 1, end = (p) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), p)), 1 / p); return { w: o.w * (.74 + .26 * ease(s / .45)) * end(7), up: o.up * (.42 + .58 * ease(s / .55)) * (1 - .10 * ease((s - .7) / .3)) * end(5), down: o.down * end(9) }; }
export const BOX = { l: 1.94, w: .39, up: .275, down: .085, z: -.70 };
function shell(lid) {
  const N = 72, M = 48, P = [], I = [], n = lid ? 3.4 : 4.6, sq = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
  for (let i = 0; i <= N; i++) { const s = .5 - .5 * Math.cos(Math.PI * i / N), b = boxAt(s), k = lid ? 1 : .985; for (let j = 0; j <= M; j++) { const a = Math.PI * j / M, x = sq(Math.cos(a), n) * b.w * k; let y = sq(Math.sin(a), n) * (lid ? b.up : -b.down); if (lid) { const q = Math.abs(x) / (b.w + 1e-6), run = ease((s - .10) / .16) * ease((.95 - s) / .10); y += (.007 * bump(q - .30, .10) - .006 * bump(q - .56, .07)) * run * Math.sin(a); y += .003; } P.push(x, y, BOX.z + (.5 - s) * BOX.l); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; lid ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
/** Webbing of w metres by t thick along a path of [y, z] points: four faces with sharp edges. The texture runs along the path, in metres. */
export function ribbon(path, w, t) {
  const P = [], U = [], I = [], n = path.length, L = [0]; for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const nor = path.map((_, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; }), at = (i, x, o) => { P.push(x, path[i][0] + nor[i][0] * o, path[i][1] + nor[i][1] * o); };
  for (const [x0, o0, x1, o1] of [[-w / 2, t / 2, w / 2, t / 2], [w / 2, t / 2, w / 2, -t / 2], [w / 2, -t / 2, -w / 2, -t / 2], [-w / 2, -t / 2, -w / 2, t / 2]]) { const s = P.length / 3; for (let i = 0; i < n; i++) { at(i, x0, o0); at(i, x1, o1); U.push(x0 / w + .5, L[i] / w, x1 / w + .5, L[i] / w); } for (let i = 0; i < n - 1; i++) { const a = s + i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
/** Relief of woven nylon: chevrons and two lines of stitching. */
function weave() { const c = document.createElement('canvas'), n = c.width = c.height = 256, x = c.getContext('2d'), d = x.createImageData(n, n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / n, rib = Math.abs(((u * 8) % 1) - .5) * 2, v = .5 + .5 * Math.sin((j / n * 16 + rib * .9) * Math.PI * 2), edge = u < .05 || u > .95 ? .75 : 1, st = (Math.abs(u - .14) < .014 || Math.abs(u - .86) < .014) && (j / n * 10) % 1 < .62 ? .45 : 0, q = Math.min(1, (.35 + .45 * v * (1 - rib * .35)) * edge + st) * 255, k = (j * n + i) * 4; d.data[k] = d.data[k + 1] = d.data[k + 2] = q; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; return t; }

export class Extras {
  constructor(car, nose) {
    this.car = car; this.nose = nose; this.root = new THREE.Group(); this.root.name = 'extras'; const w = weave();
    this.mats = { xbar: hard({ color: 0x17181a, metal: .85, rough: .36 }), xlid: hard({ color: 0x070708, rough: .17, cc: 1 }), xtub: hard({ color: 0x0d0d0e, rough: .58 }), xsteel: hard({ color: 0x8d9094, metal: 1, rough: .3 }), xlens: hard({ color: 0x050608, rough: .06, cc: 1 }), xstrap: patch(new THREE.MeshPhysicalMaterial({ roughness: .86, map: w, bumpMap: w, bumpScale: 2.2, sheen: .25, sheenRoughness: .7, side: THREE.DoubleSide }), { key: 'std' }) };
    this.led = new THREE.MeshBasicMaterial({ color: 0x1a6cff }); this.sets = {};
  }
  group(k, make) { if (!this.sets[k]) { const g = this.sets[k] = new THREE.Group(); g.name = 'extras|' + k; this.root.add(g); make(g, (geo, m, cast = true) => { const o = new THREE.Mesh(geo, m); o.receiveShadow = true; o.castShadow = cast; g.add(o); return o; }); } return this.sets[k]; }
  set(cfg) {
    const rs = this.car.type === 'rs6', rack = rs ? cfg.rack || 'sans' : 'sans', box = rack.startsWith('coffre'), show = (k, on, make) => { if (on || this.sets[k]) this.group(k, make).visible = on; };
    show('bars', rack !== 'sans', (g, add) => this.bars(add)); show('box', box, (g, add) => this.box(add)); if (box) this.lid.material = rack === 'coffreC' ? this.car.mats.paint : this.mats.xlid;
    const strap = STRAPS.find((s) => s.id === cfg.strap) || STRAPS[0]; show('strap', !!strap.c, (g, add) => this.strap(g, add)); if (strap.c) { this.mats.xstrap.color.set(strap.c); this.mats.xstrap.sheenColor.set(strap.c).multiplyScalar(.35); }
    show('dash', cfg.dash === 'avec', (g, add) => this.dash(g, add));
  }
  /** Highest point of the rail at z, on the left side: x and y. */
  rail(z) { const v = new THREE.Vector3(); let y = 0, x = .57; for (const o of this.car.parts['rails|rails'] || []) { o.updateMatrix(); const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrix); if (v.x > 0 && Math.abs(v.z - z) < .07 && v.y > y) { y = v.y; x = v.x; } } } return [x, y || 1.45]; }
  bars(add) {
    const m = this.mats, R = BARS.map((z) => this.rail(z)), Y = this.top = Math.max(...R.map((r) => r[1])) + .062;
    BARS.forEach((z, i) => { const [x, y] = R[i], s = new THREE.Shape(); // wing section, thick edge forwards
      s.moveTo(.040, 0); s.bezierCurveTo(.040, .016, .018, .0165, 0, .0155); s.bezierCurveTo(-.020, .014, -.034, .006, -.041, .0005); s.bezierCurveTo(-.030, -.004, -.018, -.0125, 0, -.0135); s.bezierCurveTo(.018, -.0145, .040, -.015, .040, 0);
      const bar = add(solid(s, 1.24, .0015).rotateY(-Math.PI / 2), m.xbar); bar.position.set(0, Y - .018, z); const strip = add(new THREE.BoxGeometry(1.215, .003, .013), m.xtub, false); strip.position.set(0, Y - .0018, z + .004);
      for (const q of [-1, 1]) { const cap = add(solid(rounded(.088, .036, .015), .010, .003).rotateY(Math.PI / 2), m.xtub); cap.position.set(q * .624, Y - .018, z);
        const h = Y - .030 - y + .030, f = new THREE.Shape(); f.moveTo(-.034, 0); f.lineTo(.036, 0); f.quadraticCurveTo(.040, h * .4, .026, h); f.lineTo(-.040, h); f.quadraticCurveTo(-.030, h * .45, -.034, 0); const foot = add(solid(f, .098, .005), m.xtub); foot.position.set(q * x, y - .030, z); foot.scale.x = q; if (q < 0) foot.material = m.xtub;
        const lock = add(new THREE.CylinderGeometry(.0085, .0085, .004, 24).rotateZ(Math.PI / 2), m.xsteel, false); lock.position.set(q * (x + .0385), y - .030 + h * .42, z); } });
  }
  box(add) {
    const m = this.mats, y = this.top + BOX.down - .004; this.lid = add(shell(true), m.xlid); this.lid.position.y = y; const tub = add(shell(false), m.xtub); tub.position.y = y;
    // the joint between both shells: a dark line, set back
    const P = [], I = [], N = 96; for (let i = 0; i <= N * 2; i++) { const back = i > N, s = .5 - .5 * Math.cos(Math.PI * (back ? N * 2 - i : i) / N), b = boxAt(s), x = (back ? -1 : 1) * b.w * .972, z = BOX.z + (.5 - s) * BOX.l * .997; P.push(x, .008, z, x, -.008, z); if (i < N * 2) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); add(g, m.xtub, false).position.y = y;
    for (const q of [-1, 1]) { const s = .56, b = boxAt(s), z = BOX.z + (.5 - s) * BOX.l, grip = add(solid(rounded(.150, .030, .012), .014, .004).rotateY(Math.PI / 2), m.xtub, false); grip.position.set(q * (b.w - .003), y - .026, z); const key = add(new THREE.CylinderGeometry(.009, .009, .004, 24).rotateZ(Math.PI / 2), m.xsteel, false); key.position.set(q * (b.w + .005), y - .026, z - .045); }
    // the clamps that hold the tub on the bars
    for (const z of BARS) for (const x of [-.24, .24]) { const c = add(solid(rounded(.06, .026, .008), .085, .004), m.xtub, false); c.position.set(x, this.top - .006, z); }
  }
  strap(g, add) {
    const m = this.mats, [x, y] = TOW[this.car.type], z = relief(this.nose, x, y) ?? 2.3, dy = .03, sl = ((relief(this.nose, x, y + dy) ?? z) - (relief(this.nose, x, y - dy) ?? z)) / (dy * 2); g.position.set(x, y, z); g.rotation.x = Math.max(-.5, Math.min(.3, -sl)) * .35; const dx = ((relief(this.nose, x + .04, y) ?? z) - (relief(this.nose, x - .04, y) ?? z)) / .08; g.rotation.y = Math.max(-.5, Math.min(.5, -dx));
    const c = new THREE.CatmullRomCurve3([[.018, .012], [.004, .014], [-.030, .021], [-.080, .030], [-.122, .031], [-.1365, .0245], [-.124, .0175], [-.080, .0165], [-.030, .0115], [.004, .0085], [.018, .0085]].map(([a, b]) => new THREE.Vector3(0, a, b)), false, 'centripetal'); add(ribbon(c.getPoints(70).map((p) => [p.y, p.z]), .046, .0022), m.xstrap);
    const plate = add(solid(rounded(.040, .030, .006), .003, .0008), m.xsteel); plate.position.set(0, .003, .0165); const washer = add(new THREE.CylinderGeometry(.0105, .0105, .0018, 28).rotateX(Math.PI / 2), m.xsteel, false); washer.position.set(0, .003, .0188); const head = add(new THREE.CylinderGeometry(.0068, .0072, .0062, 6).rotateX(Math.PI / 2), m.xsteel, false); head.position.set(0, .003, .0226); const post = add(new THREE.CylinderGeometry(.008, .008, .05, 20).rotateX(Math.PI / 2), m.xtub, false); post.position.set(0, .003, -.012);
  }
  /** Where a line along the car meets the windscreen at (x, y), seen from the seats. */
  pane(x, y) { const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let best = null; for (const o of this.car.parts['glassF|glass'] || []) { o.updateMatrix(); const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, at = (v, i) => v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(o.matrix); for (let i = 0; i < n; i += 3) { at(a, i); at(b, i + 1); at(c, i + 2); const x1 = b.x - a.x, y1 = b.y - a.y, x2 = c.x - a.x, y2 = c.y - a.y, d = x1 * y2 - x2 * y1; if (Math.abs(d) < 1e-9) continue; const px = x - a.x, py = y - a.y, u = (px * y2 - x2 * py) / d, w = (x1 * py - px * y1) / d; if (u < 0 || w < 0 || u + w > 1) continue; const z = a.z + u * (b.z - a.z) + w * (c.z - a.z); if (best === null || z < best) best = z; } } return best; }
  dash(g, add) {
    const m = this.mats, [x, y] = CAM[this.car.type], z = this.pane(x, y); if (z === null) { console.warn('No windscreen to hold the camera'); return; } const z2 = this.pane(x, y - .04) ?? z + .06, lean = Math.atan2(z2 - z, .04); // angle of the glass from the vertical
    g.position.set(x, y, z); const pad = add(solid(rounded(.052, .044, .008), .004, .001), m.xtub, false); pad.rotation.x = -lean; pad.position.set(0, -.002 * Math.sin(lean), -.004); const neck = add(new THREE.CylinderGeometry(.009, .011, .030, 20), m.xtub, false); neck.position.set(0, -.016, -.010);
    const by = -.046, bz = -.022, body = add(solid(rounded(.088, .042, .010), .026, .004), m.xtub); body.position.set(0, by, bz); const barrel = add(new THREE.CylinderGeometry(.0165, .018, .014, 36).rotateX(Math.PI / 2), m.xtub, false); barrel.position.set(-.018, by, bz + .018); const ring = add(new THREE.TorusGeometry(.0135, .0014, 10, 36), m.xsteel, false); ring.position.set(-.018, by, bz + .0252); const glass = add(new THREE.SphereGeometry(.026, 28, 10, 0, Math.PI * 2, 0, .52).rotateX(Math.PI / 2), m.xlens, false); glass.position.set(-.018, by, bz + .0035);
    const screen = add(solid(rounded(.070, .032, .003), .0016, .0004), m.xlens, false); screen.position.set(-.004, by, bz - .0134); const dot = add(new THREE.CircleGeometry(.0013, 14).rotateY(Math.PI), this.led, false); dot.position.set(.037, by + .012, bz - .0133);
    const up = Math.tan(lean), path = new THREE.CatmullRomCurve3([[.034, by + .016, bz], [.036, -.012, -.016], [.037, .030, -.008 - up * .030], [.037, .075, -.008 - up * .075]].map((p) => new THREE.Vector3(...p))); add(new THREE.TubeGeometry(path, 24, .0016, 8), m.xtub, false);
  }
}
