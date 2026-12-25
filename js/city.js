// City: surveyed footprints raised into facades (see facade.js), roofs, mouldings and the pieces that stand out of the walls.
import { THREE, TX, patch, rng, clamp, breath } from './core.js';
import { LAMP, STEP } from './road.js';
import { TYPE, KIND, grid, opening, level, byte, facadeMaterial } from './facade.js';
import { Geo, PROF, Pieces, mitres, sweep } from './ornament.js';
import { streetKinds, furnish } from './street.js';
import { Scatter, shades, seen, sig, VIEW, LAYER, DEPTH } from './view.js';

/** sRGB swatches to linear, greyed by k: sun-bleached paint is far less vivid than a colour card. */
const lin = (l, k = 0) => l.map((c) => { const v = c.map((x) => x ** 2.2), g = v[0] * .3 + v[1] * .55 + v[2] * .15; return v.map((x) => x + (g - x) * k); });
const PLASTER = lin([[.90, .85, .75], [.91, .88, .81], [.86, .78, .64], [.86, .75, .57], [.87, .79, .60], [.86, .72, .62], [.88, .78, .70], [.92, .91, .87], [.81, .78, .72], [.80, .64, .52]], .28);
const MODERN = lin([[.91, .90, .87], [.88, .86, .81], [.84, .80, .73], [.93, .92, .90], [.80, .78, .75], [.88, .82, .74]]);
const PAINT = lin([[.42, .52, .44], [.17, .29, .24], [.48, .57, .62], [.34, .46, .57], [.84, .83, .78], [.66, .64, .58], [.36, .26, .19], [.29, .42, .42]], .38);
const CLOTH = lin([[.82, .78, .70], [.20, .34, .30], [.56, .16, .14], [.20, .27, .40], [.86, .74, .50], [.48, .20, .16], [.70, .68, .64]]);
const STONE = [.60, .56, .48], CONC = [.62, .60, .56], IRON = [.018, .019, .021];
const CELL = 420, GRID = 48;

/** Drop repeated, collinear and needle-shaped corners, and turn every footprint so that walls face outwards. */
export function clean(p) {
  let a = 0; p.forEach(([x, z], i) => { const [u, v] = p[(i + 1) % p.length]; a += x * v - u * z; }); if (a < 0) p.reverse();
  for (let run = true; run && p.length > 3;) { run = false; for (let i = 0; i < p.length && p.length > 3; i++) { const n = p.length, [ax, az] = p[(i + n - 1) % n], [bx, bz] = p[i], [cx, cz] = p[(i + 1) % n], ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz, u = Math.hypot(ux, uz), v = Math.hypot(vx, vz); if (v < .3 || u < 1e-6 || Math.abs(ux * vz - uz * vx) / (u * v) < .035 || (ux * vx + uz * vz) / (u * v) < -.96) { p.splice(i, 1); run = true; } } }
  return p;
}
const area = (p) => p.reduce((s, [x, z], i) => { const [u, v] = p[(i + 1) % p.length]; return s + (x * v - u * z) / 2; }, 0);
const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, az] = p[i], [bx, bz] = p[j]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; };

/** Buckets of road samples: nearest road point without scanning the whole circuit. */
class RoadGrid {
  constructor(R) { this.R = R; this.m = new Map(); for (let i = 0; i < R.M; i++) { const k = this.key(Math.floor(R.x[i] / GRID), Math.floor(R.z[i] / GRID)); const a = this.m.get(k); a ? a.push(i) : this.m.set(k, [i]); } }
  key(a, b) { return a * 4096 + b; }
  near(x, z, open) { const R = this.R, a = Math.floor(x / GRID), b = Math.floor(z / GRID); let best = -1, bd = 1e9; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const k of this.m.get(this.key(a + i, b + j)) || []) { if (open && R.tun[k]) continue; const d = (R.x[k] - x) ** 2 + (R.z[k] - z) ** 2; if (d < bd) { bd = d; best = k; } } return best; }
}

export class City {
  constructor(R, T) {
    this.R = R; this.T = T; this.group = new THREE.Group(); this.group.name = 'city'; this.boxes = []; this.pieces = new Pieces(); this.roads = new RoadGrid(R); this.P = {}; this.cells = new Map(); this.sd = 1;
  }
  /** Raises the whole city. Long, so it is done in slices. */
  static async build(R, bbuf, vbuf, T, { street, cars, carMat, trees }) {
    const C = new City(R, T), L = C.list = C.read(new Float32Array(bbuf), new Int16Array(vbuf)); await breath(); C.index(L); R.setFronts(C.fronts(L)); await breath(); streetKinds(C.pieces, street, cars, carMat); for (const b of L) { C.raise(b); await breath(); } C.plants = furnish(R, C.pieces, trees); await breath();
    const fm = facadeMaterial(), rm = roofMaterial(), tm = trimMaterial(); for (const c of C.cells.values()) { C.group.add(wallMesh(c.w, fm)); if (c.r.i.length) C.group.add(c.r.build(rm, 'roof')); if (c.t.i.length) C.group.add(c.t.build(tm, 'trim')); await breath(); }
    C.group.add(C.pieces.build()); C.cells = null; await breath(); return C;
  }
  update(p, force) { this.pieces.update(p, force); }
  /** Decode the surveyed set: 16 numbers per building, corners in 2 cm steps around its centre. */
  read(B, V) {
    const out = []; let vo = 0; for (let b = 0; b < B.length / 16; b++) { const o = b * 16, nv = B[o + 8], pts = []; for (let i = 0; i < nv; i++) pts.push([B[o] + V[(vo + i) * 2] / 50, B[o + 1] + V[(vo + i) * 2 + 1] / 50]); vo += nv; const base = B[o + 2], top = B[o + 3]; if (top - base < 2.2 || nv < 3) continue; clean(pts); const A = area(pts); let per = 0; pts.forEach(([x, z], i) => { const [u, v] = pts[(i + 1) % pts.length]; per += Math.hypot(u - x, v - z); }); if (2 * A / per < 1.2) continue;
      out.push({ id: b, cx: B[o], cz: B[o + 1], base, top, style: B[o + 4], roof: [B[o + 5], B[o + 6], B[o + 7]].map((v) => clamp(v, .05, 1) ** 2.2 * 1.15), pitched: B[o + 9], dist: B[o + 10], e: [B[o + 11], B[o + 12]], ang: B[o + 13], ox: B[o + 14], oz: B[o + 15], pts, area: A }); this.boxes.push([B[o], B[o + 1], B[o + 11] / 2, B[o + 12] / 2, B[o + 13], base, top, B[o + 14], B[o + 15]]); }
    return out;
  }
  index(L) { this.at = new Map(); for (const b of L) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } b.bb = [x0, x1, z0, z1]; for (let i = Math.floor(x0 / 24); i <= Math.floor(x1 / 24); i++) for (let j = Math.floor(z0 / 24); j <= Math.floor(z1 / 24); j++) { const k = i * 8192 + j, a = this.at.get(k); a ? a.push(b) : this.at.set(k, [b]); } } }
  /** Highest neighbour covering a point just outside a wall. */
  neighbour(b, x, z) { let t = -1e9; for (const o of this.at.get(Math.floor(x / 24) * 8192 + Math.floor(z / 24)) || []) if (o !== b && o.top > t && x > o.bb[0] && x < o.bb[1] && z > o.bb[2] && z < o.bb[3] && inside(o.pts, x, z)) t = o.top; return t; }
  /** Distance from the centre line to the first facade, for every road sample and side. */
  fronts(L) {
    const { R } = this, F = [new Float32Array(R.M), new Float32Array(R.M)]; for (const b of L) { if (b.dist > 70) continue; b.pts.forEach(([ax, az], j) => { const [bx, bz] = b.pts[(j + 1) % b.pts.length], ux = bx - ax, uz = bz - az, l = Math.hypot(ux, uz), k = this.roads.near((ax + bx) / 2, (az + bz) / 2, true); if (k < 0) return; const n = Math.ceil(l / 2 / STEP) + 5; for (let q = -n; q <= n; q++) { const i = R.i(k + q), rx = -R.tz[i], rz = R.tx[i], det = rx * uz - rz * ux; if (Math.abs(det) < 1e-6) continue; const px = ax - R.x[i], pz = az - R.z[i], t = (px * uz - pz * ux) / det, s = (px * rz - pz * rx) / det; if (s < 0 || s > 1) continue; const d = Math.abs(t), sd = t < 0 ? 0 : 1; if (d > R.w[i] / 2 + .6 && d < R.w[i] / 2 + 16 && b.top > R.y[i] + 1.5 && (!F[sd][i] || d < F[sd][i])) F[sd][i] = d; } }); } return F;
  }
  /** Ground at a point: the road verge where there is one, the terrain elsewhere. */
  ground(x, z, k) { const { R, P, T } = this; if (k >= 0) { R.project(x, z, k, P); if (!P.tun && Math.abs(P.lat) - P.w / 2 < 16.5) return R.surf(P); } return T.h(x, z); }
  /** Is the point under a building? */
  covers(x, z) { return this.neighbour(null, x, z) > -1e8; }
  cell(x, z) { const k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL); let c = this.cells.get(k); if (!c) this.cells.set(k, c = { w: { p: [], n: [], u: [], f: [], e: [], k: [], c: [], d: [], i: [] }, r: new Geo(), t: new Geo() }); return c; }

  /** Lowest height a wall may reach at a point standing over the tunnel (0 when it does not). */
  over(x, z) { const { R, P } = this, k = this.roads.near(x, z); if (k < 0) return 0; R.project(x, z, k, P); return (R.tun[P.i] || R.tun[R.i(P.i + 2)] || R.tun[R.i(P.i - 2)]) && Math.abs(P.lat) < P.w / 2 + 2.5 ? P.y + 6.2 : 0; }
  raise(b) {
    const { R, P, T } = this, { pts, style } = b, n = pts.length, q = rng(b.id * 7919 + 13), pick = (a) => a[(q() * a.length) | 0], m = mitres(pts), W = [];
    // walls: where they stand relative to the road, the ground and the neighbours; the ground floor sits level with the main street front
    let front = null, cover = 0; for (let i = 0; i < n; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n], L = Math.hypot(bx - ax, bz - az), [nx, nz] = m.N[i], mx = (ax + bx) / 2, mz = (az + bz) / 2, k = b.dist < 130 ? this.roads.near(mx, mz, true) : -1, w = { i, ax, az, L, nx, nz, mx, mz, gap: 1e9, face: 0, e: [this.ground(ax + nx * .1, az + nz * .1, k), this.ground(bx + nx * .1, bz + nz * .1, k)] }; W.push(w); if (k >= 0) { R.project(mx, mz, k, P); const dx = R.x[P.i] - mx, dz = R.z[P.i] - mz, d = Math.hypot(dx, dz) || 1; w.gap = Math.abs(P.lat) - P.w / 2; w.face = (dx * nx + dz * nz) / d; w.road = P.y; if (w.face > .4 && w.gap < 14 && L > 3 && (!front || L / (w.gap + 4) > front.L / (front.gap + 4))) front = w; } }
    if (b.dist < 60) { const k = this.roads.near(b.cx, b.cz); if (k >= 0) for (let j = -12; j <= 12; j += 3) { const i = R.i(k + j); if (R.tun[i] && Math.hypot(R.x[i] - b.cx, R.z[i] - b.cz) < 34 + Math.max(...b.e) * .6) cover = Math.max(cover, R.y[i] + 6.2); } }
    const street = front ? (front.e[0] + front.e[1]) / 2 : b.base, base = street - b.base > -2 && b.top - street > 2.7 ? street : b.base, H = b.top - base, va = Math.floor(q() * 256) / 255, ty = style === 0 ? (H > 16 ? TYPE.loggia : TYPE.villa) : style === 1 ? (H > 34 ? TYPE.loggia : TYPE.belle) : H > 14 && q() < .13 ? TYPE.curtain : q() < .58 ? TYPE.loggia : TYPE.punched;
    const wall = pick(ty >= 2 ? MODERN : PLASTER), paint = pick(PAINT), near = W.some((w) => w.gap < 34 && w.face > -.35), c = this.cell(b.cx, b.cz), S = { b, base, H, ty, va, wall, paint, q, cloth: pick(CLOTH) }; b.H = H;
    for (const w of W) { if (w.L < .15) continue; const bx = w.ax - w.nz * w.L, bz = w.az + w.nx * w.L; const low = Math.min(base, ...w.e) - 1.2; let la = low, lb = low; // over the tunnel only the ends that stand above it are raised
      if (cover) { const n = Math.ceil(w.L / 3), h = [0, 0]; for (let j = 0; j <= n; j++) { const t = j / n, y = this.over(w.ax + (bx - w.ax) * t, w.az + (bz - w.az) * t); if (t <= .5) h[0] = Math.max(h[0], y); if (t >= .5) h[1] = Math.max(h[1], y); } if (h[0]) la = Math.max(low, Math.min(h[0], b.top - 2)); if (h[1]) lb = Math.max(low, Math.min(h[1], b.top - 2)); } const g = w.g = grid(ty, H, w.L), nb = Math.max(this.neighbour(b, w.mx + w.nx * .6, w.mz + w.nz * .6), la > low && lb > low ? Math.min(la, lb) + .5 : -1e9); w.e = w.e.map((y) => clamp(Math.max(y, nb) - base, -60, 250)); w.sd = this.sd++;
      const o = c.w, k = o.p.length / 3; o.p.push(w.ax, la, w.az, bx, lb, bz, bx, b.top, bz, w.ax, b.top, w.az); o.u.push(0, la - base, w.L, lb - base, w.L, H, 0, H); for (let j = 0; j < 4; j++) { o.n.push(w.nx, 0, w.nz); o.f.push(w.sd, H, w.L); o.k.push(ty, g.bays, g.floors, 0); o.e.push(...w.e); o.c.push(...wall.map(Math.sqrt), 1); o.d.push(...paint.map(Math.sqrt), va); } o.i.push(k, k + 2, k + 1, k, k + 3, k + 2); }
    this.roof(S, c, m, near || b.dist < 110); if (near && !cover) { this.mouldings(S, c, m); for (const w of W) if (w.L > 2 && w.gap < 34 && w.face > -.35 && w.gap > .2) this.dress(S, w); this.rooftop(S); } else if (near) for (const w of W) if (w.L > 2 && w.gap < 34 && w.face > .2 && w.gap > .2) this.dress(S, w);
  }
  mouldings({ b, base, ty, va, wall, H }, c, m) {
    const trim = wall.map((v, i) => v * .4 + [.50, .47, .41][i] * .6), g = grid(ty, H, 9); if (ty === TYPE.belle) { sweep(c.t, b.pts, m, b.top, PROF.belle, trim); if (base + g.gf < b.top - 2) sweep(c.t, b.pts, m, base + g.gf, PROF.course, trim); } else if (ty === TYPE.villa) { if (!b.pitched) sweep(c.t, b.pts, m, b.top, PROF.villa, trim); }
    else if (ty !== TYPE.curtain) { sweep(c.t, b.pts, m, b.top, PROF.coping, CONC); if (ty === TYPE.loggia) for (let f = 0; f < g.floors; f++) sweep(c.t, b.pts, m, base + level(g, f), PROF.slab, wall); }
  }

  /** Everything that stands out of one wall, bay by bay, on the exact openings the shader carves. */
  dress({ b, base, ty, va, wall, paint, cloth, H }, w) {
    const { pieces: pc } = this, { g, sd, nx, nz } = w, tx = -nz, tz = nx, yaw = Math.atan2(nx, nz), bw = w.L / Math.max(1, g.bays), trim = wall.map((v, i) => v * .38 + STONE[i] * .62); if (!g.bays) return;
    const put = (k, u, y, d, sx, sy, sz, col, a = yaw) => pc.add(k, w.ax + tx * u + nx * d, base + y, w.az + tz * u + nz * d, a, sx, sy, sz, col), room = (d, y) => w.gap > d + 1.3 || (w.gap > d + .3 && base + y > w.road + 4.4), long = ty === TYPE.belle && va < .42;
    const ge = (t) => w.e[0] + (w.e[1] - w.e[0]) * t, f0 = -1 - Math.ceil(Math.max(0, -Math.min(...w.e)) / g.fh); for (let f = f0; f < g.floors; f++) { const y0 = level(g, f); if (long && f === 0 && y0 > Math.max(...w.e) + 1.5 && g.floors > 2 && w.L > 6 && w.face > .5 && room(.9, y0)) this.balcony(put, w, w.L / 2, y0, w.L - .9, .8, va > .2 ? 'stone' : 'iron', trim, bw);
      for (let i = 0; i < g.bays; i++) { const o = opening(ty, sd, va, i, g, f, bw, ge((i + .5) / g.bays) - y0); if (!o.k) continue; const u = (i + .5) * bw, b2 = byte(o.h, 16), b3 = byte(o.h, 24), y = y0 + o.cy - o.hy, win = o.k === KIND.win || o.k === KIND.french, hw = o.hx;
        if (win && ty < 2) { // sill, hood, shutters, balcony
          const shut = b3 < .17; if (o.k === KIND.win) put('sill', u, y - .075, 0, hw * 2 + .22, .075, .13, trim); if (ty === TYPE.belle && f >= 0 && va > .3) put('hood', u, y + o.hy * 2 + .10, 0, hw * 2 + .46, .17, .20, trim);
          if (!shut && bw > hw * 4 + .18 && (ty === 1 || b2 < .86)) for (const s of [-1, 1]) { const r = byte(o.h, s < 0 ? 4 : 12), al = r > .84 ? .5 + (r - .84) * 5 : .03 + r * .06, ca = Math.cos(al), sa = Math.sin(al), dx = tx * s * ca + nx * sa, dz = tz * s * ca + nz * sa, X = w.ax + tx * (u + s * (hw + .02)) + nx * .035 + dx * hw / 2, Z = w.az + tz * (u + s * (hw + .02)) + nz * .035 + dz * hw / 2; pc.add('shutter', X, base + y, Z, Math.atan2(nx * ca - tx * s * sa, nz * ca - tz * s * sa), hw - .01, o.hy * 2, .042, paint); }
          if (o.k === KIND.french && f >= 0 && w.face > -.1 && !(long && f === 0)) { const d = ty === 1 ? .62 : .95, bal = ty === 0 || (f < 2 ? b2 < .72 : b2 < .4); if (bal && room(d, y0)) this.balcony(put, w, u, y0, Math.min(bw - .25, hw * 2 + (ty === 1 ? .7 : 1.3)), d, ty === 1 && va > .72 && f === 0 ? 'stone' : 'iron', trim, 0); else { put('iron', u, y0 + .02, .06, hw * 2, 1, .35, IRON); put('railfar', u, y0 + .02, .07, hw * 2, 1, .28, IRON); } } }
        if (o.k === KIND.shop && w.face > -.1) { const sw = bw * .92, r = byte(o.h, 4), h = Math.min(.46, sw / 6); if (r < .75 && f === -1) put('sign', u, y0 + 3.02 + o.drop, .02, sw, h, .09, [((o.h >>> 9) & 15) / 255, 0, 0]); if (b2 < .52 && b3 >= .13 && room(1.1, y0 + 2.4)) put('awning', u, y0 + 2.32 + o.drop, .06, sw, .72, 1.25, cloth); }
        if (o.k === KIND.ribbon) put('sill', u, y - .07, 0, hw * 2 + .1, .07, .12, CONC);
        if (ty === TYPE.punched && f > 0 && b2 > .84) put('ac', u + hw * .3, y - .98, .24, 1, 1, 1, [1, 1, 1]); } }
    if (ty < 2) { for (const u of w.L > 14 ? [.25, w.L - .25] : sd & 1 ? [.25] : [w.L - .25]) { const e = ge(u / w.L) + .02; if (H - e > 3) put('pipe', u, e, .07, .085, H - e - (ty === 1 ? .9 : .1), .085, va < .5 ? [.30, .29, .27] : trim.map((v) => v * .8)); } }
    if (ty === TYPE.belle) { const n = Math.floor(w.L / .62); for (let i = 0; i < n; i++) put('bracket', (i + .5) * w.L / n, H - .80, .09, .13, .36, .30, trim); }
  }
  balcony(put, w, u, y, W, D, kind, trim, bays) {
    put('slab', u, y - .17, 0, W, .17, D, trim); const n = bays ? Math.max(2, Math.round(W / bays) + 1) : 2; for (let i = 0; i < n; i++) put('bracket', u + (i / (n - 1) - .5) * (W - .5), y - .55, 0, .15, .39, D * .82, trim);
    const st = kind === 'stone', col = st ? trim : IRON, e = st ? .10 : .05, far = st ? .62 : .28, c = Math.max(1, Math.round(W - .1)), s = (W - .1) / c; for (let i = 0; i < c; i++) put(kind, u - W / 2 + .05 + (i + .5) * s, y, D - e, s, 1, 1, col); put('railfar', u, y, D - e, W - .1, 1, far, col);
    for (const k of [-1, 1]) { const a = Math.atan2(-w.nz * k, w.nx * k), l = D - e, x = u + k * (W / 2 - e); put(kind, x, y, l / 2, l, 1, 1, col, a); put('railfar', x, y, l / 2, l, 1, far, col, a); }
  }

  /** Flat roof with parapet, hipped tile roof on box-shaped footprints, tiled ring around a terrace on the others. */
  roof({ b, ty, wall }, c, m, near) {
    const { pts, top } = b, G = c.r, n = pts.length, up = [0, 1, 0], cap = (p, y, col) => { const k = G.p.length / 3; for (const [x, z] of p) { G.p.push(x, y, z); G.n.push(0, 1, 0); G.c.push(...col); G.u.push(0, 0); } for (const t of THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), [])) { const [A, B, C] = t.map((i) => p[i]), f = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0; f ? G.i.push(k + t[0], k + t[2], k + t[1]) : G.i.push(k + t[0], k + t[1], k + t[2]); } };
    if (!b.pitched || ty !== TYPE.villa) return cap(pts, top - (near && ty !== TYPE.curtain ? .5 : .02), b.roof);
    const tile = [b.roof[0] * .45 + .30, b.roof[1] * .45 + .115, b.roof[2] * .45 + .06]; // slope: quad or triangle with metres along the eave and up the slope
    const slope = (P) => { const v = P.map((p) => new THREE.Vector3(...p)), e = v[1].clone().sub(v[0]), l = e.length(); e.divideScalar(l || 1); const nr = new THREE.Vector3().crossVectors(v[2].clone().sub(v[0]), e).normalize(); if (nr.y < 0) nr.negate(); const g = new THREE.Vector3().crossVectors(e, nr), k = G.p.length / 3; if (g.y < 0) g.negate(); for (const q of v) { G.p.push(q.x, q.y, q.z); G.n.push(nr.x, nr.y, nr.z); G.c.push(...tile); const r = q.clone().sub(v[0]); G.u.push(r.dot(e), r.dot(g) + .01); } const flip = new THREE.Vector3().crossVectors(v[1].clone().sub(v[0]), v[2].clone().sub(v[0])).dot(nr) < 0; for (let i = 1; i < P.length - 1; i++) flip ? G.i.push(k, k + i + 1, k + i) : G.i.push(k, k + i, k + i + 1); };
    const eave = .45, soffit = [.42, .36, .28]; if (b.area / (b.e[0] * b.e[1]) > .84) {
      const e1 = b.e[0] / 2 + eave, e2 = b.e[1] / 2 + eave, ca = Math.cos(b.ang), sa = Math.sin(b.ang), lo = Math.min(e1, e2), hi = Math.max(e1, e2), long = e1 >= e2, h = lo * .42, r = hi - lo, W = (u, v, y) => { const s = long ? u : v, t = long ? v : u; return [b.ox + ca * s - sa * t, top - .10 + y, b.oz + sa * s + ca * t]; };
      const A = W(-hi, -lo, 0), B = W(hi, -lo, 0), C = W(hi, lo, 0), D = W(-hi, lo, 0), E = W(-r, 0, h), F = W(r, 0, h); slope([A, B, F, E]); slope([C, D, E, F]); slope([B, C, F]); slope([D, A, E]); b.ridge = [E, F, A, B, C, D]; G.quad(A, B, C, D, [0, -1, 0], soffit, [0, 0], [0, 0], [0, 0], [0, 0]); G.quad(D, C, B, A, [0, -1, 0], soffit, [0, 0], [0, 0], [0, 0], [0, 0]);
      if (near) { const box = clean([A, B, C, D].map((p) => [p[0], p[2]])), g = mitres(box); sweep(c.t, box, g, top, PROF.gutter.map(([d, y]) => [d - eave, y]), [.36, .34, .31]); for (const [p, q] of [[E, F], [A, E], [D, E], [B, F], [C, F]]) this.ridge(c.r, p, q, tile); }
    } else { const w = Math.min(2.4, .30 * 2 * b.area / pts.reduce((s, [x, z], i) => s + Math.hypot(pts[(i + 1) % n][0] - x, pts[(i + 1) % n][1] - z), 0)), off = (d) => pts.map(([x, z], i) => [x + m.M[i][0] * d, z + m.M[i][1] * d]), O = off(eave), I = off(-w), h = (w + eave) * .42; for (let i = 0; i < n; i++) { const j = (i + 1) % n; slope([[O[i][0], top - .1, O[i][1]], [O[j][0], top - .1, O[j][1]], [I[j][0], top - .1 + h, I[j][1]], [I[i][0], top - .1 + h, I[i][1]]]); G.quad([pts[i][0], top - .1, pts[i][1]], [pts[j][0], top - .1, pts[j][1]], [O[j][0], top - .1, O[j][1]], [O[i][0], top - .1, O[i][1]], [0, -1, 0], soffit, [0, 0], [0, 0], [0, 0], [0, 0]); } cap(I, top - .1 + h, tile.map((v) => v * .9)); if (near) sweep(c.t, pts, m, top, PROF.gutter, [.36, .34, .31]); b.flat = top - .1 + h; }
    void up; void wall;
  }
  /** Row of half-round ridge tiles. */
  ridge(G, a, b, col) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < .3) return; d.divideScalar(L); const s = new THREE.Vector3(-d.z, 0, d.x).normalize(), u = new THREE.Vector3().crossVectors(s, d); if (u.y < 0) u.negate(); const R = .13, N = 4, P = (p, k) => { const t = k / N * Math.PI, c = Math.cos(t) * R, h = Math.sin(t) * R - .02; return [p[0] + s.x * c + u.x * h, p[1] + s.y * c + u.y * h, p[2] + s.z * c + u.z * h]; }; for (let k = 0; k < N; k++) { const t = (k + .5) / N * Math.PI, n = [s.x * Math.cos(t) + u.x * Math.sin(t), u.y * Math.sin(t), s.z * Math.cos(t) + u.z * Math.sin(t)], A = P(a, k), B = P(b, k), C = P(b, k + 1), D = P(a, k + 1), f = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).cross(new THREE.Vector3(C[0] - A[0], C[1] - A[1], C[2] - A[2])).dot(new THREE.Vector3(...n)) > 0; f ? G.quad(A, B, C, D, n, col, [0, 0], [L, 0], [L, .1], [0, .1]) : G.quad(D, C, B, A, n, col, [0, .1], [L, .1], [L, 0], [0, 0]); } }

  /** Chimneys, plant boxes and aerials. */
  rooftop({ b, ty, wall, q }) {
    const { pts, top } = b, pc = this.pieces, inner = (r = 1.6) => { for (let t = 0; t < 12; t++) { const x = b.bb[0] + q() * (b.bb[1] - b.bb[0]), z = b.bb[2] + q() * (b.bb[3] - b.bb[2]); if ([[-r, 0], [r, 0], [0, -r], [0, r]].every(([u, v]) => inside(pts, x + u, z + v))) return [x, z]; } return null; }, a = b.ang ? -b.ang : 0, trim = wall.map((v) => v * .9);
    const chimney = (x, y, z, h) => { pc.add('box', x, y, z, a, .95, h, .62, trim); pc.add('box', x, y + h, z, a, 1.10, .10, .76, STONE); for (const o of [-.26, .26]) pc.add('pot', x + Math.cos(a) * o, y + h + .10, z - Math.sin(a) * o + Math.cos(a) * .3, a, .26, .42, .26, [.42, .17, .09]); };
    if (b.ridge) { const [E, F] = b.ridge, t = .2 + .6 * q(); chimney(E[0] + (F[0] - E[0]) * t, E[1] - .9, E[2] + (F[2] - E[2]) * t, 1.75); return; }
    const y = b.flat ?? top - (ty === TYPE.curtain ? .02 : .5); for (let i = 0; i < (ty === TYPE.belle ? 1 + (b.area > 160) : ty === TYPE.villa ? 1 : 0); i++) { const p = inner(); if (p) chimney(p[0], y, p[1], 1.5 + q()); }
    if (ty >= 2 && b.area > 90) { const p = inner(2.9); if (p) { pc.add('box', p[0], y, p[1], a, 3.4, 2.7, 2.8, wall); pc.add('box', p[0], y + 2.7, p[1], a, 3.6, .12, 3.0, CONC); } for (let i = 0; i < 2 + b.area / 180 && i < 7; i++) { const g = inner(); if (g) pc.add('box', g[0], y, g[1], a, 1.1 + q(), .8 + q() * .7, .9, [.52, .53, .53]); } }
    if (b.H < 40) for (let i = 0; i < 2; i++) { const g = q() < .6 && inner(); if (g) pc.add('dish', g[0], y, g[1], 2.6 + q(), 1, 1, 1, [.62, .62, .60]); }
  }
}
function wallMesh(o, mat) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Int16Array.from(o.n, (v) => Math.round(v * 32767)), 3, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); g.setAttribute('aF', new THREE.Float32BufferAttribute(o.f, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(o.e, 2)); g.setAttribute('aI', new THREE.BufferAttribute(new Uint8Array(o.k), 4)); for (const [k, a] of [['aC', o.c], ['aD', o.d]]) g.setAttribute(k, new THREE.BufferAttribute(Uint8Array.from(a, (v) => Math.round(clamp(v, 0, 1) * 255)), 4, true)); g.setIndex(o.i); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.name = 'bld'; return m;
}
const TANGENT = 'vec3 tangentWorld(vec3 n){ vec3 t=cross(vec3(0.,1.,0.),n); float l=length(t); return l<1e-3?vec3(1.,0.,0.):t/l; }';
function roofMaterial() { // uv.y > 0: canal tiles, metres up the slope; uv = 0: gravel and membrane terrace
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }), { key: 'roof2', uniforms: { tT: { value: TX.tile_d }, tTn: { value: TX.tile_n }, tC: { value: TX.wall_d } }, vhead: 'varying vec2 vS; varying vec3 vWN;', vend: 'vS=uv; vWN=normal;', head: `varying vec2 vS; varying vec3 vWN; uniform sampler2D tT,tTn,tC; ${TANGENT}`,
    color: `bool tl=vS.y>.004; vec2 ru=vS/2.5; float cd=length(vViewPosition); float pb=exp2(uMip),rn=fbm(vWPos.xz*(tl?.5:.35)); vec2 rx=dFdx(ru)*pb,ry=dFdy(ru)*pb,gx=dFdx(vWPos.xz)*pb,gy=dFdy(vWPos.xz)*pb; if(tl){ vec3 td=textureGrad(tT,ru,rx,ry).rgb; diffuseColor.rgb*=mix(vec3(dot(td,vec3(.33))),td,.45)/vec3(.225,.112,.085)*mix(.78,1.10,rn); } else { vec3 cn=textureGrad(tC,vWPos.xz*.22,gx*.22,gy*.22).rgb; float sl=smoothstep(.485,.497,max(abs(fract(vWPos.x)-.5),abs(fract(vWPos.z)-.5))); diffuseColor.rgb*=(cn/.30)*mix(.72,1.08,rn)*(1.-.12*sl*smoothstep(60.,20.,cd)); }`,
    rough: 'roughnessFactor=mix(tl?.86:.93,.45,uWet*.7);', normal: '{ if(tl&&cd<260.&&uLite<.5){ vec3 tn=textureGrad(tTn,ru,rx,ry).xyz*2.-1.; vec3 T=tangentWorld(vWN),B=cross(vWN,T); normal=normalize((viewMatrix*vec4(normalize(vWN+(T*tn.x+B*tn.y)*1.1*smoothstep(260.,20.,cd)),0.)).xyz); } }' });
}
function trimMaterial() { return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88 }), { key: 'trim', uniforms: { tP: { value: TX.plaster2_d } }, vhead: 'varying vec2 vS;', vend: 'vS=uv;', head: 'varying vec2 vS; uniform sampler2D tP;', color: 'diffuseColor.rgb*=mix(vec3(1.),texture2D(tP,vS*.5).rgb/vec3(.408,.367,.352),.6)*mix(.82,1.05,fbm(vS*vec2(1.3,4.)))*mix(1.,.8,uWet);', emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.70,.40)*.16*uNight*smoothstep(8.,-1.5,vWPos.y-uCam.y);', after: 'reflectedLight.indirectDiffuse*=.88;' }); }
export function buildLamps(R, lampScene) { // same spacing and side as the light pools in the road shader
  const grp = new THREE.Group(), n = Math.floor(R.M * STEP / LAMP), list = []; const v = new THREE.Vector3(); for (let i = 0; i < n; i++) { const s = i * LAMP, k = R.i(Math.round(s / STEP)); if (R.urb[k] < .45 || R.tun[k] || R.tun[R.i(k + 5)] || R.tun[R.i(k - 5)]) continue; const sd = i % 2 ? 1 : -1; R.pos(s, sd * (R.w[k] / 2 + .6), v); list.push([v.x, v.y + .12, v.z, Math.atan2(R.tx[k], R.tz[k]), s]); } grp.userData.list = list; lampScene.updateMatrixWorld(true); const m = new THREE.Matrix4(), N = 26, his = [], base = (l, o) => { m.makeRotationY(l[3]); m.setPosition(l[0], l[1], l[2]); return o ? m.multiply(o.matrixWorld) : m; }; let near = [];
  // the closest ones in full, each list holding only the ones in view: one for the picture, one for the sharp shadows
  lampScene.traverse((o) => { if (!o.isMesh) return; for (const shade of ['', 'near']) { const im = new THREE.InstancedMesh(o.geometry, o.material, N); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.name = 'lamp'; im.boundingSphere = new THREE.Sphere(); im.matrixAutoUpdate = false; if (shade) { im.castShadow = true; im.customDepthMaterial = DEPTH; im.layers.set(LAYER.NEAR); } else im.receiveShadow = true;
    let key = NaN; im.intersectsFrustum = (f) => { if (VIEW.shade !== shade) return false; const k = sig(f) + turn * .0137; if (k === key) return im.count > 0; key = k; let n = 0; for (const i of near) { const l = list[i]; if (seen(f, l[0], l[1] + 2, l[2], 2.4)) im.setMatrixAt(n++, base(l, o)); } im.count = n; im.instanceMatrix.needsUpdate = true; return n > 0; }; his.push(im); grp.add(im); } });
  // distant stand-in: slim post and lantern, 70 triangles, and the glow of its bulb
  const pr = [[.17, 0], [.17, .22], [.06, .5], [.045, 3.02], [.10, 3.10], [.15, 3.16], [.21, 3.56], [.16, 3.64], [.03, 3.86], [0, 3.9]].map((v) => new THREE.Vector2(...v)), slim = new THREE.LatheGeometry(pr, 6), mat = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: .55, metalness: .4 });
  const far = new Scatter(0, 1500, 0, 150), glow = new Scatter(0, 130, 0, 150), bm = grp.userData.bulb = new THREE.MeshBasicMaterial({ color: 0x000000 }), full = new Set(), id = (x, z) => Math.round(x * 8) * 1e6 + Math.round(z * 8); for (const l of list) { far.add(l[0], l[1], l[2], Math.cos(l[3]), Math.sin(l[3]), 1, 1, 1); glow.add(l[0], l[1] + 3.42, l[2], 1, 0, 1, 1, 1); } far.seal(4); glow.seal(.2);
  const lo = new THREE.InstancedMesh(slim, mat, 1), b = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.16, 1), bm, 1); lo.name = 'lamp'; b.name = 'bulbs'; grp.add(lo, b); far.list([lo], list.length, false); glow.list([b], list.length, false); far.skip = (o, M) => VIEW.shade !== 'still' && full.has(id(M[o + 12], M[o + 14])); shades(far, [[slim, mat]], grp, 'lamp', list.length); 
  let turn = 0; grp.userData.update = (p) => { const L = []; list.forEach((l, i) => { const d = Math.hypot(l[0] - p.x, l[2] - p.z); if (d < 120 && Math.abs(l[1] - p.y) < 40) L.push([d, i]); }); L.sort((a, c) => a[0] - c[0]); L.length = Math.min(L.length, N); near = L.map((e) => e[1]); full.clear(); for (const i of near) full.add(id(list[i][0], list[i][2])); turn++; far.near(p); glow.r = bm.color.r > 0 ? 9000 : 130; /* by day a bulb is only seen through the glass of a lantern nearby */ glow.near(p); };
  return grp; }
