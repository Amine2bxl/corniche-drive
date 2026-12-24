// Raised facade parts: mouldings merged into the city cells, and small pieces (shutters, balconies, sills, awnings, signs)
// kept in instanced buffers that follow the camera, so their cost does not grow with the size of the city.
import { THREE, Q, TX, patch } from './core.js';

/** Growing triangle list with flat colours. */
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(a, b, c, d, n, col, ua, ub, uc, ud) { const k = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d); for (let j = 0; j < 4; j++) { this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2]); } this.u.push(...ua, ...ub, ...uc, ...ud); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  build(mat, name) { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(this.i); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.name = name; return m; }
}
/** Outward mitre vector of every corner of a footprint: a moulding of depth d passes through `corner + mitre * d`. */
export function mitres(pts) {
  const n = pts.length, N = pts.map(([ax, az], i) => { const [bx, bz] = pts[(i + 1) % n], l = Math.hypot(bx - ax, bz - az) || 1; return [(bz - az) / l, -(bx - ax) / l]; });
  return { N, M: pts.map((_, i) => { const a = N[(i + n - 1) % n], b = N[i], k = Math.max(.3, 1 + a[0] * b[0] + a[1] * b[1]); return [(a[0] + b[0]) / k, (a[1] + b[1]) / k]; }) };
}
/** Sweep a profile [[depth, height], …] (listed bottom to top) around a footprint. */
export function sweep(geo, pts, { N, M }, y, prof, col, skip) {
  const n = pts.length; for (let i = 0; i < n; i++) { if (skip?.[i]) continue; const j = (i + 1) % n, [ax, az] = pts[i], [bx, bz] = pts[j], L = Math.hypot(bx - ax, bz - az), nx = N[i][0], nz = N[i][1]; let v = 0;
    for (let k = 0; k < prof.length - 1; k++) { const [d0, h0] = prof[k], [d1, h1] = prof[k + 1], s = Math.hypot(d1 - d0, h1 - h0); if (s < 1e-4) continue; const o = (h1 - h0) / s, up = -(d1 - d0) / s, P = (x, z, m, d, h) => [x + m[0] * d, y + h, z + m[1] * d];
      geo.quad(P(ax, az, M[i], d0, h0), P(ax, az, M[i], d1, h1), P(bx, bz, M[j], d1, h1), P(bx, bz, M[j], d0, h0), [nx * o, up, nz * o], col, [0, v], [0, v + s], [L, v + s], [L, v]); v += s; } }
}
export const PROF = {
  belle: [[0, -.98], [.05, -.96], [.05, -.84], [.10, -.80], [.10, -.60], [.16, -.52], [.36, -.42], [.44, -.38], [.44, -.24], [.52, -.18], [.56, -.06], [.56, 0], [-.28, .06], [-.28, -.52]],
  course: [[0, -.20], [.05, -.17], [.05, -.02], [.12, .03], [.12, .11], [0, .14]],
  coping: [[0, -.20], [.05, -.20], [.05, .05], [-.24, .05], [-.24, -.52]],
  villa: [[0, -.26], [.05, -.22], [.09, -.10], [.13, -.04], [.13, .05], [-.24, .05], [-.24, -.52]],
  slab: [[0, -.02], [.20, 0], [.20, .20], [0, .22]],
  gutter: [[.44, -.13], [.55, -.13], [.58, -.05], [.58, .01], [.55, .01], [.54, -.06], [.46, -.06]],
};

// ---- unit pieces: x along the wall, y up, z out of the wall
const merge = (parts) => { const p = [], n = [], u = [], id = []; for (const g of parts) { const k = p.length / 3, a = g.attributes; p.push(...a.position.array); n.push(...a.normal.array); u.push(...(a.uv ? a.uv.array : new Float32Array(a.position.count * 2))); for (const i of g.index ? g.index.array : a.position.array.keys()) if (g.index || i < a.position.count) id.push(k + i); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(id); return g; };
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** Prism: a (z, y) outline extruded along x over [-w/2, w/2]. */
const prism = (o, w) => { const p = [], n = [], u = [], id = [], q = o.length; let A = 0; o.forEach(([z, y], i) => { const [b, c] = o[(i + 1) % q]; A += z * c - b * y; }); const s = A > 0 ? 1 : -1; o.forEach(([z, y], i) => { const [z1, y1] = o[(i + 1) % q], l = Math.hypot(z1 - z, y1 - y), k = p.length / 3; p.push(-w / 2, y, z, w / 2, y, z, w / 2, y1, z1, -w / 2, y1, z1); for (let j = 0; j < 4; j++) n.push(0, -(z1 - z) / l * s, (y1 - y) / l * s); u.push(0, 0, 1, 0, 1, 1, 0, 1); s > 0 ? id.push(k, k + 1, k + 2, k, k + 2, k + 3) : id.push(k, k + 2, k + 1, k, k + 3, k + 2); });
  const f = THREE.ShapeUtils.triangulateShape(o.map(([z, y]) => new THREE.Vector2(z, y)), []); for (const e of [-1, 1]) { const k = p.length / 3; for (const [z, y] of o) { p.push(e * w / 2, y, z); n.push(e, 0, 0); u.push(z, y); } for (const t of f) { const c = o[t[0]], a = o[t[1]], b = o[t[2]], cr = (a[1] - c[1]) * (b[0] - c[0]) - (a[0] - c[0]) * (b[1] - c[1]); (cr > 0) === (e > 0) ? id.push(k + t[0], k + t[1], k + t[2]) : id.push(k + t[0], k + t[2], k + t[1]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(id); return g; };
const UNIT = {
  box: () => box(1, 1, 1, 0, .5, .5),
  sill: () => prism([[0, 0], [.72, .1], [1, .3], [1, 1], [0, 1]], 1),
  hood: () => prism([[0, 0], [.35, .06], [.45, .32], [.85, .50], [1, .62], [1, .90], [0, 1]], 1),
  bracket: () => prism([[0, 0], [.16, .04], [.30, .30], [.42, .55], [.80, .68], [1, .80], [1, 1], [0, 1]], 1),
  slab: () => prism([[0, .12], [.90, .12], [.94, 0], [.97, 0], [1, .3], [1, .72], [.985, 1], [0, 1]], 1),
  shutter: () => box(1, 1, 1, 0, .5, .5),
  // swept wrought-iron bars, one metre of railing
  iron: () => { const b = [box(1, .035, .045, 0, 1.0, 0), box(1, .02, .02, 0, .09, 0), box(1, .02, .02, 0, .86, 0)], Z = [[.06, 0], [.22, .055], [.42, .075], [.66, .02], [.99, 0]]; for (let i = 0; i < 9; i++) { const x = (i + .5) / 9 - .5; for (let k = 0; k < 4; k++) { const [y0, z0] = Z[k], [y1, z1] = Z[k + 1], g = new THREE.BoxGeometry(.013, y1 - y0, .013), a = g.attributes.position; for (let j = 0; j < a.count; j++) a.setXYZ(j, a.getX(j) + x, a.getY(j) + (y0 + y1) / 2, a.getZ(j) + (a.getY(j) > 0 ? z1 : z0)); g.setIndex([...g.index.array.slice(0, 12), ...g.index.array.slice(24)]); b.push(g); } b.push(new THREE.OctahedronGeometry(.022, 0).translate(x, .925, 0)); } return merge(b); },
  // turned stone balusters, one metre
  stone: () => { const pr = [[.055, .10], [.055, .14], [.032, .18], [.062, .34], [.058, .42], [.028, .62], [.028, .70], [.050, .76], [.050, .82]].map((v) => new THREE.Vector2(...v)), b = [box(1, .10, .17, 0, .05, 0), prism([[-.10, .82], [.10, .82], [.12, .87], [.12, .95], [.08, .98], [-.08, .98], [-.12, .95], [-.12, .87]], 1)]; for (let i = 0; i < 5; i++) b.push(new THREE.LatheGeometry(pr, 8).translate((i + .5) / 5 - .5, 0, 0)); return merge(b); },
  railfar: () => { const g = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0); return g; },
  // sloped cloth with a scalloped valance and closed sides
  awning: () => { const p = [], n = [], u = [], id = []; const q = (a, b, c, d, m, ua) => { const k = p.length / 3; p.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) n.push(...m); u.push(...ua); id.push(k, k + 1, k + 2, k, k + 2, k + 3); }; const s = [0, .87, .49], N = 5; for (let i = 0; i < N; i++) { const t0 = i / N, t1 = (i + 1) / N, sag = (t) => -.05 * Math.sin(t * Math.PI), P = (x, t) => [x, 1 - .82 * t + sag(t), t]; q(P(-.5, t1), P(.5, t1), P(.5, t0), P(-.5, t0), s, [0, t1, 1, t1, 1, t0, 0, t0]); }
    const S = 14; for (let i = 0; i < S; i++) { const x0 = i / S - .5, x1 = (i + 1) / S - .5, xm = (x0 + x1) / 2; q([x0, .02, 1], [xm, -.05, 1], [xm, .18, 1], [x0, .18, 1], [0, 0, 1], [x0 + .5, 1.1, xm + .5, 1.1, xm + .5, 1, x0 + .5, 1]); q([xm, -.05, 1], [x1, .02, 1], [x1, .18, 1], [xm, .18, 1], [0, 0, 1], [xm + .5, 1.1, x1 + .5, 1.1, x1 + .5, 1, xm + .5, 1]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(id); return g; },
  sign: () => box(1, 1, 1, 0, .5, .5),
  pipe: () => new THREE.CylinderGeometry(.5, .5, 1, 7, 1, true).translate(0, .5, 0),
  pot: () => new THREE.LatheGeometry([[.5, 0], [.42, .1], [.40, .75], [.52, .82], [.52, 1], [.36, 1]].map((v) => new THREE.Vector2(...v)), 9),
  dish: () => merge([new THREE.SphereGeometry(.42, 12, 5, 0, Math.PI * 2, 0, .75).rotateX(Math.PI / 2).translate(0, .75, -.06), box(.04, .75, .04, 0, .375, 0), box(.02, .02, .36, 0, .62, .32)]),
};
// name: material, radius in metres, shadow
const KINDS = { box: ['stone', 260, 1], sill: ['stone', 120, 0], hood: ['stone', 170, 1], bracket: ['stone', 110, 0], slab: ['stone', 420, 1], stone: ['stone', 95, 1], pot: ['stone', 200, 0], pipe: ['metal', 130, 0], dish: ['metal', 130, 0], iron: ['metal', 85, 1], shutter: ['shutter', 160, 1], railfar: ['far', 420, 0, 85], awning: ['cloth', 420, 1], sign: ['sign', 300, 1] };
const LOUVRE = `float cv(float d,float w,float p){ return clamp((w-d)/p+.5,0.,1.); }`;
function materials(atlas) {
  const S = (o) => new THREE.MeshStandardMaterial({ roughness: .88, metalness: 0, ...o }), night = 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.70,.40)*.10*uNight;', sky = 'reflectedLight.indirectDiffuse*=.80; reflectedLight.indirectSpecular*=.6;';
  return {
    stone: patch(S(), { key: 'pcStone', color: 'diffuseColor.rgb*=mix(.80,1.08,fbm(vWPos.xz*1.7+vWPos.y*2.3))*mix(1.,.80,uWet);', emissive: night, after: sky }),
    metal: patch(S({ roughness: .5, metalness: .35 }), { key: 'pcMetal', emissive: night, after: sky }),
    shutter: patch(S({ roughness: .62 }), { key: 'pcShutter', vhead: 'varying vec3 vQ; varying vec2 vZ;', vert: 'vQ=position; vZ=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));', head: `varying vec3 vQ; varying vec2 vZ; ${LOUVRE}`,
      color: `float tl=0.; if(abs(vONor.z)>.5){ vec2 hs=vZ*.5,p=vQ.xy*vZ-hs,e=hs-abs(p); float py=max(fwidth(p.y),1e-4); float fr=1.-step(.055,min(e.x,e.y)); fr=max(fr,cv(abs(p.y+hs.y*.08),.045,py)); float lod=smoothstep(.045,.012,py),s=fract(p.y/.058); tl=(1.-fr)*lod*.75; diffuseColor.rgb*=mix(mix(.74,mix(.38,1.08,smoothstep(0.,.55,s)),lod),1.,fr); } diffuseColor.rgb*=mix(1.,.85,uWet);`,
      normal: 'normal=normalize(normal+(viewMatrix*vec4(0.,tl,0.,0.)).xyz);', emissive: night, after: sky }),
    far: patch(S({ side: THREE.DoubleSide, roughness: .6 }), { key: 'pcFar', head: 'varying float vK;', vhead: 'varying float vK;', vert: 'vK=length(instanceMatrix[2].xyz);', color: 'if(fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588*mod(uFrame,16.),vec2(.06711056,.00583715))))>vK) discard;', after: sky }),
    cloth: patch(S({ side: THREE.DoubleSide, roughness: .85 }), { key: 'pcCloth', vhead: 'varying vec3 vQ;', vert: 'vQ=vec3(uv,length(instanceMatrix[0].xyz));', head: 'varying vec3 vQ;', color: 'float cs=step(.5,fract(floor(vQ.x*vQ.z/.16)*.5)); vec3 c0=diffuseColor.rgb; diffuseColor.rgb=mix(c0,vec3(.74,.70,.62),cs*step(.5,fract(c0.r*37.+c0.b*91.))); diffuseColor.rgb*=.9+.14*sin(vQ.x*vQ.z*4.);', emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*(uSunCol*.030*(1.-uNight)+vec3(1.,.74,.46)*.45*uNight);' }),
    sign: patch(S({ roughness: .45 }), { key: 'pcSign', uniforms: { tS: { value: atlas } }, vhead: 'varying vec4 vQ; varying vec3 vId;', vert: 'vQ=vec4(uv,normal.z,length(instanceMatrix[0].xyz)/length(instanceMatrix[1].xyz)); vId=instanceColor;', head: 'uniform sampler2D tS; varying vec4 vQ; varying vec3 vId;',
      color: 'float id=floor(vId.x*255.+.5); vec2 cl=vec2(floor(id/8.),mod(id,8.)); vec2 su=vec2(clamp((vQ.x-.5)*vQ.w/8.+.5,.0,1.),vQ.y); vec4 tx=textureGrad(tS,vec2((cl.x+su.x)/2.,1.-(cl.y+1.-su.y)/8.),dFdx(vQ.xy)*vec2(vQ.w/16.,.125),dFdy(vQ.xy)*vec2(vQ.w/16.,.125)); diffuseColor.rgb=vQ.z>.5?tx.rgb:texture2D(tS,vec2((cl.x+.01)/2.,1.-(cl.y+.5)/8.)).rgb*.8;', emissive: 'if(vQ.z>.5) totalEmissiveRadiance+=tx.rgb*uNight*1.1;' }),
  };
}
/** Sixteen invented shop fronts drawn once into an atlas (2 columns, 8 rows). */
function signAtlas() {
  const c = Object.assign(document.createElement('canvas'), { width: 2048, height: 1024 }), x = c.getContext('2d'); const L = [['Boulangerie Rossi', '#3a2415', '#e9d9b8', 'serif'], ['PHARMACIE', '#0f5a3a', '#f4f6f2', 'sans'], ['Café du Port', '#14243a', '#e8dcc0', 'serif'], ['TABAC · PRESSE', '#7d1512', '#f5efe4', 'sans'], ['Glacier Azur', '#dfe9ea', '#1b4b62', 'serif'], ['Maison Lérida', '#1a1a1c', '#cbb489', 'serif'], ['OPTIQUE RIVIERA', '#e8e6e0', '#22262b', 'sans'], ['La Table du Môle', '#4a1c1e', '#ead9bd', 'serif'], ['Épicerie Fine', '#2c3b2b', '#e6dcbd', 'serif'], ['GALERIE NORD-SUD', '#f0efec', '#1d1d1f', 'sans'], ['Fleurs & Jardins', '#35503f', '#f1e9d6', 'serif'], ['IMMOBILIER DU ROCHER', '#1c2b45', '#e9e7e1', 'sans'], ['Bijouterie Corsini', '#17201d', '#d8bf8a', 'serif'], ['PRESSING', '#e3ecf2', '#235a8c', 'sans'], ['Le Comptoir', '#5a3a1f', '#f0e2c6', 'serif'], ['COIFFURE ÉLIA', '#2a2a2d', '#eceae6', 'sans']];
  L.forEach(([t, bg, fg, f], i) => { const X = (i >> 3) * 1024, Y = (i & 7) * 128; x.fillStyle = bg; x.fillRect(X, Y, 1024, 128); x.fillStyle = fg; x.font = f === 'serif' ? '600 78px Georgia, "Times New Roman", "DejaVu Serif", serif' : '600 66px Barlow, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; const k = Math.min(1, 700 / x.measureText(t).width); x.save(); x.translate(X + 512, Y + 66); x.scale(k, k); x.fillText(t, 0, 0); x.restore(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const CELL = 60;
/** Instanced facade pieces. `add` while building the city, `build` once, then `update(camera)` as it moves. */
export class Pieces {
  constructor() { this.group = new THREE.Group(); this.group.name = 'pieces'; this.kinds = {}; const M = materials(signAtlas()); for (const k in KINDS) { const [mat, r, cast, r0] = KINDS[k]; this.kind(k, [[UNIT[k](), M[mat]]], r, cast, r0); } this.last = new THREE.Vector3(1e9, 0, 0); }
  /** Declare a kind: parts [[geometry, material, keeps its own colour]], radius, shadow, inner radius, vehicle tint. */
  kind(name, parts, r, cast, r0 = 0, tint = false) { this.kinds[name] = { cells: new Map(), n: 0, parts, r, r0, cast, tint }; }
  /** Position, facing angle, size and colour (or sign number in c[0]) of one piece. */
  add(kind, x, y, z, yaw, sx, sy, sz, c) { const K = this.kinds[kind], k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL); let a = K.cells.get(k); if (!a) K.cells.set(k, a = []); a.push(x, y, z, Math.cos(yaw), Math.sin(yaw), sx, sy, sz, c[0], c[1], c[2]); K.n++; }
  build() {
    const f = Q.hd ? 1 : .62; for (const k in this.kinds) { const K = this.kinds[k], r = K.r; K.r = r > 250 ? r * (Q.hd ? 1 : .8) : r * f; K.r0 *= f; for (const [c, a] of K.cells) K.cells.set(c, new Float32Array(a)); K.cap = Math.min(K.n, this.peak(K)); if (!K.cap) continue; const n = K.tint ? 4 : 3, mat = K.mat = new THREE.InstancedBufferAttribute(new Float32Array(K.cap * 16), 16).setUsage(THREE.DynamicDrawUsage), col = K.col = new THREE.InstancedBufferAttribute(new Float32Array(K.cap * n), n).setUsage(THREE.DynamicDrawUsage);
      K.mesh = K.parts.map(([g, mt, plain]) => { const m = new THREE.InstancedMesh(g, mt, 1); m.instanceMatrix = mat; if (K.tint) g.setAttribute('aTint', col); else if (!plain) m.instanceColor = col; m.castShadow = !!K.cast; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.name = K.tint ? 'traffic' : 'piece'; this.group.add(m); return m; }); }
    return this.group;
  }
  /** Largest number of pieces any camera position can have in range. */
  peak(K) { const R = Math.ceil(K.r / CELL) + 1; let best = 0; const sums = new Map(); for (const [c, a] of K.cells) { const X = Math.floor(c / 4096 + .5), Z = c - X * 4096; for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { if (Math.hypot(Math.max(0, Math.abs(i) - 1), Math.max(0, Math.abs(j) - 1)) * CELL > K.r) continue; const k = (X + i) * 4096 + Z + j, v = (sums.get(k) || 0) + a.length / 11; sums.set(k, v); if (v > best) best = v; } } return best; }
  update(p, force) {
    if (!force && Math.hypot(p.x - this.last.x, p.y - this.last.y, p.z - this.last.z) < 9) return; this.last.copy(p); const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
    for (const k in this.kinds) { const K = this.kinds[k]; if (!K.mesh) continue; const R = Math.ceil(K.r / CELL), r2 = K.r * K.r, q2 = K.r0 * K.r0, A = K.mat.array, C = K.col.array, w = K.col.itemSize; let n = 0;
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const a = K.cells.get((cx + i) * 4096 + cz + j); if (!a) continue; for (let o = 0; o < a.length && n < K.cap; o += 11) { const dx = a[o] - p.x, dy = a[o + 1] - p.y, dz = a[o + 2] - p.z, d = dx * dx + dy * dy + dz * dz; if (d > r2 || d < q2) continue; const c = a[o + 3], s = a[o + 4], t = n * 16; A[t] = c * a[o + 5]; A[t + 1] = 0; A[t + 2] = -s * a[o + 5]; A[t + 3] = 0; A[t + 4] = 0; A[t + 5] = a[o + 6]; A[t + 6] = 0; A[t + 7] = 0; A[t + 8] = s * a[o + 7]; A[t + 9] = 0; A[t + 10] = c * a[o + 7]; A[t + 11] = 0; A[t + 12] = a[o]; A[t + 13] = a[o + 1]; A[t + 14] = a[o + 2]; A[t + 15] = 1; C[n * w] = a[o + 8]; C[n * w + 1] = a[o + 9]; C[n * w + 2] = a[o + 10]; n++; } }
      for (const m of K.mesh) { m.count = n; m.visible = n > 0; } for (const [at, k] of [[K.mat, 16], [K.col, w]]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * k); at.needsUpdate = true; } }
  }
}
void TX;
