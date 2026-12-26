// Number plates as objects: a pressed aluminium sheet in a holder, screwed on stand-offs, set against the measured relief of the nose or tail (assets/kit.json).
// The artwork is a likeness made for the game. It carries no official emblem or security mark and is not a plate that may be used on a road.
import { THREE, maxAniso } from './core.js';
import { hard, setHard } from './materials.js';

/** Millimetres. */
export const FORMATS = { long: [520, 110], court: [305, 152] };
/** Places by car: metres to the left of the centre line and above the ground. */
/** Fourth number: the height is that of the upper edge. */
export const PLACES = {
  front: [{ id: 'centre', n: 'Centre', rs6: [0, .40], svj: [0, .245] }, { id: 'gauche', n: 'Côté conducteur', rs6: [.50, .40], svj: [.50, .25] }, { id: 'droite', n: 'Côté passager', rs6: [-.50, .40], svj: [-.50, .25] }, { id: 'decale', n: 'Décalée', rs6: [.24, .40], svj: [.24, .245] }, { id: 'lame', n: 'Sur la lame', rs6: [0, .235, 1], svj: [0, .185, 1] }, { id: 'basse', n: 'Bas du pare-chocs', rs6: [0, .30], svj: [0, .21] }, { id: 'sans', n: 'Sans plaque' }],
  rear: [{ id: 'centre', n: 'Centre', rs6: [0, .66], svj: [0, .62] }, { id: 'bas', n: 'Diffuseur', rs6: [0, .47], svj: [0, .478, 0, 1] }, { id: 'gauche', n: 'Côté conducteur', rs6: [.40, .66], svj: [.52, .47] }, { id: 'droite', n: 'Côté passager', rs6: [-.40, .66], svj: [-.52, .47] }, { id: 'sans', n: 'Sans plaque' }],
};
export const HOLDERS = [{ id: 'cadre', n: 'Cadre noir' }, { id: 'carbone', n: 'Platine carbone' }, { id: 'vis', n: 'Vissée, sans cadre' }];
export const LOOKS = [{ id: 'blanc', n: 'Blanche' }, { id: 'noir', n: 'Noire' }, { id: 'carbone', n: 'Carbone' }, { id: 'or', n: 'Dorée' }];

/** Height of the bodywork at a point of the map, metres along the car. Holes such as a grille take the value of what surrounds them. null: nothing there. */
export function relief(m, x, y) {
  const u = (x - m.x0) / m.dx, v = (y - m.y0) / m.dy, i = Math.floor(u), j = Math.floor(v); let s = 0, w = 0;
  for (let r = 0; r < 4 && !w; r++) for (let b = j - r; b <= j + 1 + r; b++) for (let a = i - r; a <= i + 1 + r; a++) { if (a < 0 || b < 0 || a >= m.nx || b >= m.ny) continue; const h = m.h[b * m.nx + a]; if (!h) continue; const k = r ? 1 / (.2 + (a - u) ** 2 + (b - v) ** 2) : Math.max(0, 1 - Math.abs(a - u)) * Math.max(0, 1 - Math.abs(b - v)); s += h * k; w += k; } return w > 1e-6 ? s / w / 1e4 : null;
}
/** Where a plate of w by h metres sits at (x, y): centre, slopes across and upwards, and the gap behind it at four points. sign: 1 nose, -1 tail. */
export function seat(m, x, y, w, h, sign, gap = .012) {
  const P = []; for (const a of [-1, -.5, 0, .5, 1]) for (const b of [-1, 0, 1]) { const px = x + a * w / 2, py = y + b * h / 2, z = relief(m, px, py); if (z !== null) P.push([px - x, py - y, z * sign]); } if (P.length < 4) return null;
  // the sheet leans on the parts that stand out, so hollows weigh little
  let c = Math.max(...P.map((p) => p[2])), sx = 0, sy = 0; for (let k = 0; k < 12; k++) { let W = 0, z = 0, xx = 0, yy = 0, xz = 0, yz = 0; for (const p of P) { const d = c + sx * p[0] + sy * p[1] - p[2], q = 1 / (.004 + Math.max(0, d) ** 2 * 60 + (d < 0 ? 0 : d)); W += q; z += q * p[2]; xx += q * p[0] * p[0]; yy += q * p[1] * p[1]; xz += q * p[0] * (p[2] - c); yz += q * p[1] * (p[2] - c); } c = z / W; sx = Math.max(-.75, Math.min(.75, xz / (xx + 1e-4))); sy = Math.max(-.45, Math.min(.45, yz / (yy + 1e-3))); }
  const L = Math.hypot(sx, sy, 1), n = [-sx / L, -sy / L, 1 / L]; const d = Math.max(...P.map((p) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2])) + gap; const z = d / n[2];
  return { p: [x, y, z * sign], n: [n[0], n[1], n[2] * sign], clear: Math.min(...P.map((p) => d - (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]))) };
}

const K = 3; // pixels per millimetre
/** Draws one plate: x paints the sheet, r its relief (white stands out). Lengths in millimetres. */
function artwork(x, r, W, H, o) {
  const dark = o.style === 'ae' && (o.look === 'noir' || o.look === 'carbone'), font = (s, w = 700) => `${w} ${s}px "Barlow Semi Condensed","Arial Narrow",Arial,sans-serif`; let ink = '#101013'; r.fillStyle = '#000'; r.fillRect(0, 0, W, H);
  const bg = () => { if (o.style !== 'ae' || o.look === 'blanc' || !o.look) { x.fillStyle = '#eeece6'; x.fillRect(0, 0, W, H); } else if (o.look === 'noir') { x.fillStyle = '#0b0b0c'; x.fillRect(0, 0, W, H); } else if (o.look === 'or') { const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#a87a2c'); g.addColorStop(.35, '#e2bd6a'); g.addColorStop(.6, '#b98a38'); g.addColorStop(1, '#dcb763'); x.fillStyle = g; x.fillRect(0, 0, W, H); } else for (let j = 0; j < H / 2; j++) for (let i = 0; i < W / 2; i++) { x.fillStyle = (i + j) % 4 < 2 ? '#1b1c1e' : '#0d0d0f'; x.fillRect(i * 2, j * 2, 2, 2); } };
  bg(); if (dark) ink = '#e6e4dd'; const text = (t, cx, cy, size, w, max, col = ink) => { let s = size; x.textAlign = r.textAlign = 'center'; x.textBaseline = r.textBaseline = 'middle'; do { x.font = r.font = font(s, w); s -= 2; } while (max && x.measureText(t).width > max && s > 12); x.fillStyle = col; x.fillText(t, cx, cy); r.fillStyle = '#fff'; r.fillText(t, cx, cy); };
  const edge = (m, col) => { for (const c of [x, r]) { c.strokeStyle = c === x ? col : '#fff'; c.lineWidth = 2; c.beginPath(); c.roundRect(m, m, W - m * 2, H - m * 2, 6); c.stroke(); } }; edge(3.5, ink);
  const num = (o.txt || '').toUpperCase().slice(0, 9);
  if (o.style === 'ae') {
    const code = (o.code || '').toUpperCase().slice(0, 2), n = num.replace(/[^0-9]/g, '').slice(0, 5) || num, name = (cx, cy, k) => { x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = ink; x.font = `700 ${25 * k}px "Segoe UI","Noto Naskh Arabic","Geeza Pro",Tahoma,Arial,sans-serif`; x.fillText('دبي', cx, cy - 15 * k); x.font = font(23 * k); x.fillText('DUBAI', cx, cy + 14 * k); };
    if (H / W < .3) { if (code) text(code, W * .115, H * .54, 88, 700, W * .17); name(W * (code ? .285 : .13), H * .5, 1); text(n, W * (code ? .68 : .6), H * .54, 96, 700, W * (code ? .56 : .7)); } else { if (code) text(code, W * .24, H * .29, 58, 700, W * .3); name(W * (code ? .68 : .5), H * .28, .92); text(n, W * .5, H * .71, 82, 700, W * .88); } return;
  }
  const S = H / 110; let l = 12 * S; const long = H / W < .3;
  if (o.style === 'mc') { ink = '#12389a'; x.save(); x.translate(12 * S, 17 * S); x.scale(S * .48, S * .48); x.fillStyle = '#c8102e'; x.beginPath(); x.moveTo(0, 0); x.lineTo(88, 0); x.lineTo(88, 82); x.quadraticCurveTo(84, 130, 44, 150); x.quadraticCurveTo(4, 130, 0, 82); x.fill(); x.fillStyle = '#fff'; for (let j = 0; j < 7; j++) for (let i = 0; i < 4; i++) { const px = 11 + i * 22, py = 14 + j * 20; if (py > 122 && (i === 0 || i === 3)) continue; x.beginPath(); x.moveTo(px, py - 10); x.lineTo(px + 7, py); x.lineTo(px, py + 10); x.lineTo(px - 7, py); x.fill(); } x.restore(); l = 62 * S; }
  else if (o.style === 'fr' || o.style === 'de') { x.fillStyle = '#0b3aa8'; x.fillRect(5, 5, 46 * S, H - 10); x.fillStyle = '#f5d000'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; x.beginPath(); x.arc(5 + 23 * S + Math.cos(a) * 13 * S, 34 * S + Math.sin(a) * 13 * S, 2.1 * S, 0, 7); x.fill(); } x.fillStyle = '#fff'; x.font = font(28 * S); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(o.style === 'fr' ? 'F' : 'D', 5 + 23 * S, 82 * S); l = 56 * S; }
  else if (o.style === 'ch') { x.fillStyle = '#d8151d'; x.fillRect(14 * S, 30 * S, 44 * S, 50 * S); x.fillStyle = '#fff'; x.fillRect(32 * S, 38 * S, 8 * S, 34 * S); x.fillRect(19 * S, 51 * S, 34 * S, 8 * S); l = 64 * S; }
  text(num, (l + W - 8) / 2, H * .54, long ? 92 : 78, 700, W - l - 18, ink);
}
const round = (w, h, r) => { const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return s; };
const solid = (s, d, bevel = .0006) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });

export class Plate {
  /** face: material of the sheet. where: 'front' or 'rear'. */
  constructor(where, face) {
    this.where = where; this.face = face; this.root = new THREE.Group(); this.root.name = 'plate'; this.alu = hard({ color: 0xb4b6b8, metal: 1, rough: .34 }); this.holder = hard({ color: 0x0b0b0c, rough: .46 }); this.dark = hard({ color: 0x0a0a0b, rough: .6 }); this.mats = [this.alu, this.holder, this.dark];
    this.c = document.createElement('canvas'); this.r = document.createElement('canvas'); this.key = this.shape = '';
  }
  /** cfg: the configuration of the car. car: 'rs6' or 'svj'. map: relief of this end of the car. */
  set(cfg, car, map) {
    const F = this.where === 'front', id = (F ? cfg.plateF : cfg.plateR) || 'centre', P = PLACES[this.where].find((p) => p.id === id) || PLACES[this.where][0]; this.root.visible = !!P[car]; if (!P[car]) return; const fmt = FORMATS[(F ? cfg.plateFmt : cfg.plateFmtR) || 'long'] || FORMATS.long, hold = cfg.plateHold || 'cadre', k = clampK(cfg.plateSize), w = fmt[0] / 1000 * k, h = fmt[1] / 1000 * k;
    const art = [cfg.plate, cfg.plateCode, cfg.plateStyle, cfg.plateLook, fmt[0]].join('|'); if (art !== this.key) { this.key = art; this.draw(cfg, fmt); if (!this.lettered) document.fonts?.load?.('700 80px "Barlow Semi Condensed"').then(() => { this.lettered = true; this.draw(cfg, fmt); }, (e) => console.warn('Typeface of the plate', e)); }
    const shape = `${fmt[0]}|${k}|${hold}`; if (shape !== this.shape) { this.shape = shape; this.build(w, h, hold); } if (hold === 'carbone') setHard(this.holder, { c: 'carbon', r: .3 }); else setHard(this.holder, { c: '#0b0b0c', m: 0, r: .46 }); this.holder.clearcoat = hold === 'carbone' ? 1 : 0;
    // on the car
    const x = P[car][0] + (F ? (cfg.plateX || 0) / 100 : 0), y = P[car][1] - (P[car][3] ? h / 2 : 0) + (F ? (cfg.plateY || 0) / 100 : 0), sign = F ? 1 : -1, edge = hold === 'vis' ? 0 : .012, s = seat(map, x, y, w + edge * 2, h + edge * 2, sign, P[car][2] ? .020 : .012); if (!s) { this.root.visible = false; return; } this.pose = s; const R = this.root, n = new THREE.Vector3(...s.n); if (P[car][2]) n.y *= .3; n.normalize(); R.position.set(...s.p); R.up.set(0, 1, 0); R.lookAt(n.x, n.y, n.z); R.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(n, new THREE.Vector3(), R.up)); if (F && cfg.plateTilt) R.rotateX(-cfg.plateTilt * Math.PI / 180);
    // stand-offs reach the metal behind them
    R.updateMatrix(); const inv = new THREE.Vector3(); for (const post of this.posts) { inv.set(post.userData.x, post.userData.y, 0).applyMatrix4(R.matrix); const z = relief(map, inv.x, inv.y), d = z === null ? .03 : Math.min(.16, Math.max(.008, (inv.z - z) * sign / Math.max(.4, Math.abs(n.z)) + .006)); post.scale.z = d; post.position.z = -d - .002; }
  }
  draw(cfg, [W, H]) {
    for (const c of [this.c, this.r]) { c.width = W * K; c.height = H * K; } const x = this.c.getContext('2d'), r = this.r.getContext('2d'); for (const c of [x, r]) c.setTransform(K, 0, 0, K, 0, 0); r.filter = 'blur(1.5px)'; artwork(x, r, W, H, { txt: cfg.plate, code: cfg.plateCode, style: cfg.plateStyle || 'mc', look: cfg.plateLook || 'blanc' });
    const m = this.face, old = [m.map, m.bumpMap]; m.map = new THREE.CanvasTexture(this.c); m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = maxAniso; m.bumpMap = new THREE.CanvasTexture(this.r); m.bumpScale = 1.6; if (m.emissiveMap) m.emissiveMap = m.map; const gold = cfg.plateStyle === 'ae' && cfg.plateLook === 'or'; m.metalness = gold ? .85 : 0; m.roughness = gold ? .32 : .42; if (!old[0]) m.needsUpdate = true; for (const t of old) t?.dispose();
  }
  build(w, h, hold) {
    this.root.traverse((o) => o.geometry?.dispose()); this.root.clear(); const add = (g, m) => { const o = new THREE.Mesh(g, m); o.receiveShadow = true; this.root.add(o); return o; }, r = .008; const sheet = add(solid(round(w, h, r), .0012, .0004), this.alu); sheet.castShadow = true;
    const fg = new THREE.ShapeGeometry(round(w - .0012, h - .0012, r), 8), p = fg.attributes.position, uv = fg.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + .5, p.getY(i) / h + .5); add(fg, this.face).position.z = .00185;
    if (hold !== 'vis') { const e = hold === 'cadre' ? .009 : .013, o = round(w + e * 2, h + e * 2, r + e * .7); if (hold === 'cadre') { o.holes.push(round(w - .004, h - .004, r)); const f = add(solid(o, .0052, .0012), this.holder); f.position.z = -.0022; f.castShadow = true; } const back = add(solid(round(w + e * 2 - .002, h + e * 2 - .002, r + e * .6), .003, .0008), this.holder); back.position.z = -.0042; back.castShadow = true; }
    for (const s of [-1, 1]) { const head = add(new THREE.CylinderGeometry(.0052, .0056, .0022, 20).rotateX(Math.PI / 2), this.alu); head.position.set(s * w * .435, h * (h / w < .3 ? .33 : .40), .0028); const hex = add(new THREE.CylinderGeometry(.0026, .0026, .0006, 6).rotateX(Math.PI / 2), this.dark); hex.position.copy(head.position); hex.position.z = .0040; }
    this.posts = []; const post = new THREE.BoxGeometry(.034, .024, 1).translate(0, 0, .5); for (const a of [-.30, .30]) for (const b of [-.24, .24]) { const o = add(post.clone(), this.dark); o.position.set(a * w, b * h, 0); o.userData = { x: a * w, y: b * h }; this.posts.push(o); }
  }
}
const clampK = (v) => Math.min(1.15, Math.max(.7, (v || 100) / 100));
