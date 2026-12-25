// People on the pavements: they walk, stand, talk and look at the sea, and step back when the player's car comes close.
// Where they may walk is worked out once from the survey and the street furniture. Their skeletons are baked in a small texture, so that the
// graphics card moves everybody by itself: one draw per person model and level of detail, and a single one for all those far away.
// Models and movements: Microsoft Rocketbox, MIT licence, prepared by tools/assets/people.py and people.mjs.
import { THREE, G, Q, patch, clamp, lerp, damp, rng, load, save, loadGLB, loadTex, fetchBuf, breath } from './core.js';
import { STEP, LAMP } from './road.js';
import { settle, seen } from './traffic.js';

export const PEOPLE_MAX = 120, BODY = .29; // half a pair of shoulders
const REACH = 175, KERB = .64, BONES = 22, WIDE = .74;
/** Half sizes (across, along) of what stands on the pavement, at scale 1. */
const FOOT = { bench: [1.04, .34], bin: [.27, .27], table: [.35, .35], chair: [.29, .34], parasol: [.19, .19], clay: [.31, .31], board: [.47, .39], cabinet: [.27, .22], bollard: [.10, .10], trough: [.51, .52], post: [.03, .03], range_lo: [.94, 2.43], etron_lo: [1.0, 2.45], jaguar_lo: [1.04, 2.52] };

/** Free strip of pavement for every road sample and side: lo and hi, distances from the kerb between which somebody can stand, lo > hi where nobody can.
 *  W: pieces (furniture), near(x, z) (closest road sample), covers(x, z) (building), trees [{x, z, k, h}], lamps [[x, y, z]]. */
export async function walkways(R, W) {
  const M = R.M, lo = [new Float32Array(M).fill(1), new Float32Array(M).fill(1)], hi = [new Float32Array(M), new Float32Array(M)], bar = [[], []], P = { ...R.P }, v = new THREE.Vector3();
  // furniture, trunks and lamps, as stretches of the strip that are taken
  const take = (x, z, c, s, hx, hz) => { const k = W.near(x, z); if (k < 0) return; const p = R.project(x, z, k, P), sd = p.lat < 0 ? 0 : 1, d = Math.abs(p.lat) - p.w / 2; if (d > 17) return; const { tx, tz } = p, ex = Math.abs(c * tx - s * tz) * hx + Math.abs(s * tx + c * tz) * hz + BODY, ey = Math.abs(c * tz + s * tx) * hx + Math.abs(c * tx - s * tz) * hz + BODY; for (let i = Math.floor((p.s - ex) / STEP); i <= Math.ceil((p.s + ex) / STEP); i++) (bar[sd][R.i(i)] ||= []).push(d - ey, d + ey); };
  for (const k in FOOT) { const a = W.pieces.kinds[k]; if (a) for (const L of a.cells.values()) { for (let o = 0; o < L.length; o += 11) take(L[o], L[o + 2], L[o + 3], L[o + 4], FOOT[k][0] * L[o + 5], FOOT[k][1] * L[o + 7]); await breath(); } }
  for (const l of W.lamps) take(l[0], l[2], 1, 0, .18, .18); let n = 0;
  for (const t of W.trees) { if (!(++n & 1023)) await breath(); if (t.k === 5) continue; const r = t.k === 3 ? t.h * .5 : t.k === 1 ? .08 + t.h * .09 : .1 + t.h * .035, k = W.near(t.x, t.z); if (k >= 0 && (R.x[k] - t.x) ** 2 + (R.z[k] - t.z) ** 2 < 400) take(t.x, t.z, 1, 0, r, r); }
  for (let sd = 0; sd < 2; sd++) {
    const sg = sd ? 1 : -1, F = R.front[sd], L = lo[sd], H = hi[sd], gaps = [];
    for (let i = 0; i < M; i++) { if (!(i & 127)) await breath(); const g = gaps[i] = []; if (R.urb[i] < .62 || [-3, -1, 0, 1, 3].some((j) => R.tun[R.i(i + j)])) continue; const hw = R.w[i] / 2; let f = 1e9; for (const j of [-1, 0, 1]) { const q = R.i(i + j); if (F[q]) f = Math.min(f, F[q] - R.w[q] / 2); } let out = R.pave[sd][i] > .9 ? f - .5 : Math.min(R.L[sd][i] - hw - .34, f - .5); out = Math.min(out, 9); const inn = Math.max(KERB, R.lim[sd][i] - hw + .2);
      const free = (d) => { R.pos(i * STEP, sg * (hw + d), v); if (W.covers(v.x, v.z)) return false; const k = W.near(v.x, v.z), far = Math.abs(((k - i) % M + M * 1.5) % M - M / 2); if (k < 0 || far < 14) return true; const p = R.project(v.x, v.z, k, P); return Math.abs(p.lat) > p.w / 2 + .6; }; for (let d = inn; d < out; d += .45) if (!free(d)) { out = d - .5; break; } if (out - inn < .1 || !free(out)) continue;
      const b = (bar[sd][i] || []), cuts = []; for (let k = 0; k < b.length; k += 2) cuts.push([b[k], b[k + 1]]); cuts.sort((p, q) => p[0] - q[0]); let a = inn; for (const [p, q] of cuts) { if (p > a + .1) g.push([a, Math.min(p, out)]); a = Math.max(a, q); if (a >= out) break; } if (out > a + .1) g.push([a, out]); }
    // the chain of gaps that leaves the most room, each one meeting the next
    let prev = null; const back = []; for (let i = 0; i < M; i++) { const g = gaps[i], sc = g.map(([a, b], k) => { let best = -60, at = -1; if (prev && gaps[i - 1]) gaps[i - 1].forEach(([p, q], j) => { if (Math.min(b, q) - Math.max(a, p) > .06 && prev[j] > best) { best = prev[j]; at = j; } }); (back[i] ||= [])[k] = at; return best + Math.min(1.6, b - a); }); prev = sc; const next = gaps[i + 1]; if (i === M - 1 || !next?.length || !g.length) { let k = sc.indexOf(Math.max(...sc)); for (let j = i; j >= 0 && k >= 0; j--) { if (H[j]) break; [L[j], H[j]] = gaps[j][k]; k = back[j][k]; } } }
    for (let i = 0; i < M; i++) if (gaps[i].length && !H[i]) { const g = gaps[i].reduce((p, q) => q[1] - q[0] > p[1] - p[0] ? q : p); L[i] = g[0]; H[i] = g[1]; }
    // nobody walks sideways: the strip narrows ahead of an obstacle
    const S = .42 * STEP, ok = (i) => H[i] >= L[i]; for (let t = 0; t < 3; t++) { for (const [from, to, w] of [[1, M, 1], [M - 2, -1, -1]]) for (let i = from; i !== to; i += w) { const j = i - w; if (!ok(i) || !ok(j)) continue; if (Math.min(H[i], H[j]) < Math.max(L[i], L[j])) continue; L[i] = Math.max(L[i], L[j] - S); H[i] = Math.min(H[i], H[j] + S); } }
    for (let i = 0, run = 0; i <= M; i++) { const on = i < M && ok(i) && H[i] > 0 && (!run || Math.min(H[i], H[i - 1]) >= Math.max(L[i], L[i - 1])); if (on) run++; else { if (run < 9) for (let j = 1; j <= run; j++) { L[i - j] = 1; H[i - j] = 0; } else { L[i - 1] = 1; H[i - 1] = 0; } run = 0; } }
  }
  return { lo, hi };
}

/** Skinning in the vertex shader. aA: rows of two movements in the bone texture, share of the second, visibility. PULL: the vertices themselves come from a texture. */
const SKIN = (pull) => `attribute vec4 aA; uniform highp sampler2D tBone; vec4 bA,bB,bC; ${pull ? `uniform highp sampler2D tMesh; uniform vec2 uPull; vec3 pP,pN; vec2 pU; float pWho;` : 'attribute vec4 skinIndex,skinWeight;'}
void boneRow(int b,int r,float w){ ivec2 o=ivec2((r>>10)*${BONES * 3}+b*3,r&1023); bA+=texelFetch(tBone,o,0)*w; bB+=texelFetch(tBone,o+ivec2(1,0),0)*w; bC+=texelFetch(tBone,o+ivec2(2,0),0)*w; }
void bone(float bi,float w){ if(w<=.001) return; int b=int(bi+.5); int r=int(aA.x); float f=aA.x-float(r),k=w*(1.-aA.z); if(k>0.){ boneRow(b,r,k*(1.-f)); boneRow(b,r+1,k*f); } k=w*aA.z; if(k>0.){ r=int(aA.y); f=aA.y-float(r); boneRow(b,r,k*(1.-f)); boneRow(b,r+1,k*f); } }
void posed(){ bA=bB=bC=vec4(0.); ${pull ? `pWho=floor(aA.x/uPull.x); int t=(int(pWho)*int(uPull.y)+int(position.x))*3; ivec2 o=ivec2(t%1536,t/1536); vec4 a=texelFetch(tMesh,o,0),b=texelFetch(tMesh,o+ivec2(1,0),0),c=texelFetch(tMesh,o+ivec2(2,0),0); pP=a.xyz; pN=b.xyz; pU=vec2(a.w,b.w); bone(c.x,c.z); bone(c.y,1.-c.z);` : 'bone(skinIndex.x,skinWeight.x); bone(skinIndex.y,skinWeight.y); bone(skinIndex.z,skinWeight.z); bone(skinIndex.w,skinWeight.w);'} }`;
const AT = (p) => `vec3(dot(bA,vec4(${p},1.)),dot(bB,vec4(${p},1.)),dot(bC,vec4(${p},1.)))`, TURN = (n) => `normalize(vec3(dot(bA.xyz,${n}),dot(bB.xyz,${n}),dot(bC.xyz,${n})))`;
/** aC: colour of the garment that may change, and how much. aL: nearest street lamp and its strength. */
function clothes(o, pull) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o.maps }), { key: pull ? 'people-far' : 'people', uniforms: o.uniforms, vhead: `${SKIN(pull)} attribute vec4 aC,aL; varying vec4 vC,vL; varying float vSee;`, vnormal: `posed(); objectNormal=${TURN(pull ? 'pN' : 'normal')};`, vert: `transformed=${AT(pull ? 'pP' : 'position')}; vC=aC; vL=aL; vSee=aA.w;`, vend: pull ? 'vMapUv=vec2(mod(pWho,2.),floor(pWho*.5))*vec2(.5,.25)+pU*vec2(.5,.25);' : '',
    head: 'varying vec4 vC,vL; varying float vSee;', color: `{ float n=fract(h12(gl_FragCoord.xy)+uFrame*.618034); if(vSee>=0.?n>=vSee:n<-vSee) discard; } ${pull ? 'vec4 pq=vec4(0.,0.,.1,diffuseColor.a);' : 'if(diffuseColor.a<.42) discard; vec4 pq=texture2D(normalMap,vNormalMapUv);'} diffuseColor.a=1.; diffuseColor.rgb=mix(diffuseColor.rgb,dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*vC.rgb,clamp(pq.a*2.-1.,0.,1.)*vC.a);`,
    rough: 'roughnessFactor=clamp(.93-pq.b*1.5,.42,.95);', emissive: `{ vec3 ld=vL.xyz-vWPos; float lq=dot(ld,ld); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*vL.w*uNight*(max(dot(normal,normalize((viewMatrix*vec4(ld,0.)).xyz)),0.)*.85+.15)/(lq+.4); }` });
}

export class Crowd {
  /** world: what buildWorld() returns. n: how many people share the pavements around the player. */
  constructor(world, n = load('people', Q.id === 'low' ? 15 : 30)) { this.W = world; this.R = world.road; this.group = new THREE.Group(); this.group.name = 'people'; this.group.visible = false; this.r = rng(2024); this.list = []; this.side = [[], []]; this.ways = null; this.ready = false; this.n = clamp(Math.round(n) || 0, 0, PEOPLE_MAX); this.cap = 0; this.born = 0; this.v = new THREE.Vector3(); }
  get count() { return this.n; }
  /** How many people, at once. Zero downloads nothing and draws nothing. */
  setCount(n, keep = false) { this.n = clamp(Math.round(n) || 0, 0, PEOPLE_MAX); if (keep) save('people', this.n); this.wish = true; this.people(true); if (this.n && !this.ready && this.kit) this.start(this.kit); return this.n; }
  /** now: the player asked for them, they fade in where they are; otherwise they come one by one, out of sight. */
  people(now) { const L = this.list; if (this.n < L.length) { L.sort((a, b) => (a.on ? a.d : 1e4) - (b.on ? b.d : 1e4)); L.length = this.n; } while (L.length < this.n) L.push(this.somebody(L.length)); if (this.ready) this.buffers(); this.group.visible = this.ready && this.n > 0; if (now && this.last && this.ways) for (const c of this.around(this.last)) c.see = 0; }
  somebody(i) { const r = this.r, who = i % 8, dye = DYES[who]; const c = dye && r() < .75 ? dye[(r() * dye.length) | 0] : null; return { id: i, who, tall: .965 + r() * .075, quick: .93 + r() * .16, slow: r() < .4, col: c, on: 0, s: 0, sd: 0, dir: 1, d: 1, pref: .6, v: 0, yaw: 0, x: 0, y: 0, z: 0, ph: r(), t: r() * 30, still: 0, mode: 'walk', wait: 0, fear: 0, see: 0, lod: -1, old: -1, mix: 1, rel: 0, dist: 1e4, talk: 0, face: 0 }; }

  // ---------------------------------------------------------------- places
  /** Edges of the free strip at s metres along the road. */
  strip(sd, s, o = this.o ||= {}) { const R = this.R, q = s / STEP, a = Math.floor(q), f = q - a, i = R.i(a), j = R.i(a + 1), { lo, hi } = this.ways; o.ok = hi[sd][i] >= lo[sd][i] && hi[sd][j] >= lo[sd][j]; o.lo = lerp(lo[sd][i], lo[sd][j], f); o.hi = lerp(hi[sd][i], hi[sd][j], f); o.i = i; o.f = f; o.hw = lerp(R.w[i], R.w[j], f) / 2; return o; }
  /** Height of the pavement over the road, d metres from the kerb, at a road sample. */
  step(i, sd, d) { const R = this.R; if (d < 1.7) return .13 * R.urb[i]; const l = R.w[i] / 2 + d, k = (i * 18 + sd * 9) * 2, S = R.strip; for (let o = 1; o < 9; o++) { const b = S[k + o * 2] / 100; if (l < b) { const a = S[k + o * 2 - 2] / 100, h = S[k + o * 2 - 1] / 50; return h + (S[k + o * 2 + 1] / 50 - h) * clamp((l - a) / (b - a), 0, 1); } } return S[k + 17] / 50; }
  put(c) { const o = this.strip(c.sd, c.s), sg = c.sd ? 1 : -1, p = this.R.pos(c.s, sg * (o.hw + c.d), this.v), i = o.i, j = this.R.i(i + 1); c.x = p.x; c.z = p.z; c.y = p.y + lerp(this.step(i, c.sd, c.d), this.step(j, c.sd, c.d), o.f); return o; }
  /** Heading of the road at the place of c, and the direction out of the road. */
  along(c) { const R = this.R, i = R.i(Math.round(c.s / STEP)); return Math.atan2(R.tx[i], R.tz[i]); }
  outward(c) { const R = this.R, i = R.i(Math.round(c.s / STEP)), g = c.sd ? 1 : -1; return Math.atan2(-R.tz[i] * g, R.tx[i] * g); }
  D(a, b) { const L = this.R.M * STEP; let d = a - b; if (d > L / 2) d -= L; if (d < -L / 2) d += L; return d; }
  /** Finds a place for c around the player: never in front of the camera unless the picture is black (first) or the place is far, where people fade in. */
  spawn(c, p, first) {
    const r = this.r, L = this.R.M * STEP, a = first ? (r() * 2 - 1) * (REACH - 15) : (r() < .7 ? p.dir || 1 : -(p.dir || 1)) * (45 + r() * (REACH - 50)), s = ((p.s + a) % L + L) % L, sd = r() < .5 ? 0 : 1, o = this.strip(sd, s); if (!o.ok || o.hi - o.lo < .15) return false; const w = o.hi - o.lo; let mode = r() < .66 || w < WIDE ? 'walk' : 'stand', d = lerp(o.lo, o.hi, .3 + r() * .7), far = this.R.pos(s, (sd ? 1 : -1) * (o.hw + d), this.v), l = Math.hypot(far.x - p.x, far.z - p.z); if (first ? l < 7 : l < 25 || (l < 115 && seen(p.eye, far.x, far.z))) return false;
    if (mode === 'stand') d = o.hi - .02 - r() * Math.min(.25, w - .7); for (const q of this.list) if (q !== c && q.on && q.sd === sd && Math.abs(this.D(q.s, s)) < 1.5 && Math.abs(q.d - d) < 1.1) return false;
    Object.assign(c, { on: 1, s, sd, d, mode, dir: r() < .5 ? 1 : -1, pref: .3 + r() * .7, v: 0, fear: 0, wait: mode === 'stand' ? 25 + r() * 60 : 0, still: mode === 'stand' ? 1 : 0, see: first ? 1 : 0, lod: -1, old: -1, mix: 1, talk: 0, pal: null, rel: a, away: 0 }); const view = this.R.drop[sd][o.i] || (!this.R.front[sd][o.i] && !this.R.wallH[sd][o.i]); c.face = this.outward(c) + (view ? (r() - .5) * .7 : Math.PI + (r() - .5) * 1.6); if (mode === 'walk') { c.v = this.pace(c); c.face = this.along(c) + (c.dir < 0 ? Math.PI : 0); } c.yaw = c.face; this.put(c); this.born++;
    if (mode === 'stand' && r() < .62) { const m = this.list.find((q) => !q.on && q !== c); if (m && this.strip(sd, s + 1.05).ok && this.o.hi >= c.d && this.o.lo < c.d - .62 && !this.list.some((q) => q !== c && q.on && q.sd === sd && Math.abs(this.D(q.s, s + 1)) < 1.4)) { Object.assign(m, c, { id: m.id, who: m.who, tall: m.tall, quick: m.quick, slow: m.slow, col: m.col, ph: m.ph, t: r() * 30, s: (s + .95) % L, talk: 0, pal: c }); c.talk = 1; c.pal = m; const h = this.along(c); c.yaw = c.face = h; m.yaw = m.face = h + Math.PI; this.put(m); } }
    return true;
  }
  /** Fills the pavements around the player in one go, after a black picture or a change of number. */
  around(p) { const out = this.list.filter((c) => !c.on); for (const c of out) for (let k = 0; k < 24 && !c.on; k++) this.spawn(c, p, true); return out; }
  reset(p) { this.last = { x: 0, z: 0, dir: 1, ...p }; for (const c of this.list) c.on = 0; if (this.ways) this.around(this.last); }
  pace(c) { const k = this.stride?.[c.who]; return k ? k[c.slow ? 'stroll' : 'walk'].v * c.tall * c.quick : 1.1; }

  // ---------------------------------------------------------------- life
  /** p: player {s, x, z, yaw, v (speed forwards), eye, dir}. dt 0 only follows the camera. */
  update(dt, p) {
    if (!this.n || !this.ways) return; this.last = { ...p, eye: null }; const L = this.R.M * STEP, S = Math.sin(p.yaw || 0), C = Math.cos(p.yaw || 0); let tries = 2; const A = this.side; A[0].length = A[1].length = 0;
    for (const c of this.list) { if (!c.on) { if (tries > 0 && dt) { tries--; this.spawn(c, p, false); } if (!c.on) continue; } c.rel = this.D(c.s, p.s); c.dist = Math.hypot(c.x - p.x, c.z - p.z); A[c.sd].push(c); }
    if (dt) for (const a of A) { settle(a, 'rel'); for (let k = 0; k < a.length; k++) this.live(a[k], a, k, dt, p, S, C, L); }
    if (this.ready) this.draw(dt);
  }
  live(c, a, k, dt, p, S, C, L) {
    c.t += dt; const o = this.strip(c.sd, c.s); if (!o.ok) { c.on = 0; return; } let lo = o.lo, hi = o.hi, want = 0; if (c.dist > 125 && Math.abs(c.rel) > REACH) c.away = 1; c.see = clamp(c.see + (c.away ? -dt : dt) / 1.1, 0, 1); if (c.away && c.see <= 0) { c.on = 0; c.away = 0; return; }
    // the player's car, in its own axes: x beside it, z ahead
    const dx = c.x - p.x, dz = c.z - p.z, cx = dx * C - dz * S, cz = dx * S + dz * C, v = p.v || 0, ahead = cz * (v < 0 ? -1 : 1), t = (ahead - 2.4) / Math.max(Math.abs(v), 1.5), edge = Math.abs(cx) - 1; const close = Math.abs(cz) < 3.1 && edge < .75, run = Math.abs(v) > 1 && ahead > 1 && t < 1.7 && edge < .75 + t * .35; if (close || run) c.fear = Math.max(c.fear, close ? 1.3 : 1.7);
    if (c.fear > 0) { c.fear -= dt; const d0 = c.d, sp = close || run ? 2.3 : .7; c.d = Math.min(hi, c.d + sp * dt); c.v = damp(c.v, 0, 9, dt); const mv = (c.d - d0) / dt; c.still = damp(c.still, mv > .15 ? 0 : 1, 8, dt); c.ph -= mv * dt / this.cycle(c); /* backwards, eyes on the car */ c.yaw = turn(c.yaw, Math.atan2(-dx, -dz), 7 * dt); this.put(c); return; }
    if (c.mode === 'stand') { if (!c.talk && !c.pal) c.wait -= dt; c.still = damp(c.still, 1, 6, dt); c.v = 0; c.d = clamp(c.d, lo, hi); c.yaw = turn(c.yaw, c.face, 2.2 * dt); if (c.wait <= 0) { c.mode = 'walk'; c.dir = c.id & 1 ? 1 : -1; } this.put(c); return; }
    // others on the same pavement: each direction keeps to its own side, and whoever finds a narrow place taken waits in front of it
    const V = this.pace(c), lane = (c.dir > 0) === (c.sd === 1); want = V; let meet = null, far = 9; for (const w of [c.dir, -c.dir]) for (let j = k + w; j >= 0 && j < a.length; j += w) { const q = a[j], g = (q.rel - c.rel) * c.dir; if (Math.abs(g) > 9 || g < -.9) break; if (!q.on) continue; if (q.mode === 'stand') { if (g < 2.2) hi = Math.min(hi, q.d - .6); } else if (g <= 0) continue; else if (q.dir === c.dir) { if (g < 1.8 && Math.abs(q.d - c.d) < .5) want = Math.min(want, g < 1 ? 0 : q.v * .95); } else if (g < far) { meet = q; far = g; } }
    if (hi < lo) { hi = lo; } let goal = lerp(lo, hi, lane ? c.pref * .4 : 1 - c.pref * .4); if (meet) { goal = lane ? lo : hi; const M = meet, edge = (q) => this.tight(q.sd, q.s + q.dir * 1.3, a) || this.tight(q.sd, q.s + q.dir * .6, a); if (!this.tight(c.sd, c.s, a)) { if (edge(c) && (this.tight(c.sd, M.s, a) || (edge(M) && M.id < c.id))) want = 0; } else if (far < 1.7 && c.id > M.id && this.tight(c.sd, M.s, a)) { c.dir = -c.dir; c.v *= .3; } }
    const end = this.room(c, 1.4); if (!end) { want = 0; if (c.v < .12) { c.wait += dt; if (c.wait > 1.2 + (c.id % 5) * .7) { c.dir = -c.dir; c.wait = 0; } } } else c.wait = 0;
    c.v += clamp(want - c.v, -2.6 * dt, 1.5 * dt); if (c.v < .02 && !want) c.v = 0; const d0 = c.d; c.s = ((c.s + c.v * c.dir * dt) % L + L) % L; const n = this.strip(c.sd, c.s); if (!n.ok) { c.s = ((c.s - c.v * c.dir * dt) % L + L) % L; c.v = 0; this.strip(c.sd, c.s); } const u = (.12 + .38 * c.v) * dt; c.d = clamp(c.d + clamp(goal - c.d, -u, u), this.o.lo, this.o.hi);
    c.still = damp(c.still, c.v < .16 ? 1 : 0, 7, dt); c.ph += c.v * dt / this.cycle(c); if (c.ph > 1) c.ph -= 1; const side = clamp((c.d - d0) / Math.max(dt, 1e-3) / Math.max(c.v, .5), -.6, .6), h = this.along(c) + (c.dir < 0 ? Math.PI : 0); c.yaw = turn(c.yaw, h - side * (c.sd ? 1 : -1) * c.dir, 3.4 * dt); this.put(c);
  }
  /** Is there room for one person only at this place, because the strip is narrow or somebody stands there? */
  tight(sd, s, a) { const L = this.R.M * STEP, o = this.strip(sd, (s % L + L) % L, this.o2 ||= {}); if (!o.ok) return false; if (o.hi - o.lo < .62) return true; for (const q of a) if (q.mode === 'stand' && Math.abs(this.D(q.s, s)) < .9 && q.d - o.lo < 1.22) return true; return false; }
  /** Is the strip still open a few steps ahead? */
  room(c, m) { const { ok, lo, hi } = this.strip(c.sd, c.s + c.dir * m, this.o2 ||= {}); return ok && hi - lo >= 0; }
  /** Metres walked in one turn of the movement: feet stay where they are put. */
  cycle(c) { const k = this.stride?.[c.who]; return k ? k[c.slow ? 'stroll' : 'walk'].go * c.tall : 1.3; }

  // ---------------------------------------------------------------- picture
  /** kit: how to send things to the graphics card without a hitch, see main.js. Called after everything else is loaded. */
  start(kit) { this.kit = kit; if (!this.n) return Promise.resolve(false); return this.asked ||= this.build(kit).catch((e) => { this.asked = null; console.warn('People not loaded', e); return false; }); }
  async build(kit) {
    const W = this.W, near = (x, z) => W.city.roads.near(x, z), trees = []; for (const l of W.veg.cells.values()) for (const t of l) trees.push(t); const ways = await walkways(this.R, { pieces: W.city.pieces, near, covers: (x, z) => W.city.covers(x, z), trees, lamps: W.lamps.userData.list });
    const max = Q.hd ? 0 : 1024, [bin, glb, far, ...pics] = await Promise.all([fetchBuf('assets/models/people.bin'), loadGLB('assets/models/people.glb'), loadTex('assets/tex/people_far.webp', { srgb: true, repeat: false, flipY: false }), ...Array.from({ length: 8 }, (_, i) => [loadTex(`assets/tex/people_${i}_c.webp`, { srgb: true, repeat: false, flipY: false, max }), loadTex(`assets/tex/people_${i}_n.webp`, { repeat: false, flipY: false, max: max / 2 })]).flat()]);
    const B = await bake(bin); this.rows = B.rows; this.stride = B.stride; this.clip = B.clip; this.lum = B.lum; const tBone = { value: B.tex }, mat = pics.length / 2, geo = (i, l) => { const o = glb.scene.getObjectByName(`p${i}_${l}`); o.updateWorldMatrix(true, false); return plain(o); };
    this.mats = Array.from({ length: mat }, (_, i) => clothes({ maps: { map: pics[i * 2], normalMap: pics[i * 2 + 1], normalScale: new THREE.Vector2(1, -1) }, uniforms: { tBone } }, false)); this.sets = []; const mesh = (g, m, shadow) => { const im = new THREE.InstancedMesh(g, m, 0); im.frustumCulled = false; im.castShadow = !!shadow; im.receiveShadow = true; im.name = 'people'; im.visible = false; this.group.add(im); this.sets.push(im); return im; };
    this.close = []; for (let l = 0; l < 2; l++) for (let i = 0; i < mat; i++) { this.close.push(mesh(geo(i, l), this.mats[i])); await breath(); }
    const pulled = async (l) => { const G8 = Array.from({ length: mat }, (_, i) => geo(i, l)), n = Math.max(...G8.map((g) => g.index.count)), t = new Float32Array(1536 * Math.ceil(mat * n * 3 / 1536) * 4), slot = new Float32Array(n * 3); for (let i = 0; i < n; i++) slot[i * 3] = i; G8.forEach((g, p) => { const a = g.attributes, ix = g.index; for (let i = 0; i < n; i++) { const v = ix.getX(Math.min(i, ix.count - 1)), o = (p * n + i) * 12; t.set([a.position.getX(v), a.position.getY(v), a.position.getZ(v), a.uv.getX(v), a.normal.getX(v), a.normal.getY(v), a.normal.getZ(v), a.uv.getY(v), a.skinIndex.getX(v), a.skinIndex.getY(v), a.skinWeight.getX(v), 0], o); } }); await breath(); const tx = new THREE.DataTexture(t, 1536, t.length / 6144, THREE.RGBAFormat, THREE.FloatType); tx.needsUpdate = true; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(slot, 3)); return [g, { tBone, tMesh: { value: tx }, uPull: { value: new THREE.Vector2(B.rows, n) } }]; };
    { const [g, uniforms] = await pulled(2), m = clothes({ maps: { map: far }, uniforms }, true); this.far = mesh(g, m); this.mirror = mesh(g.clone(), m); this.mirror.layers.set(1); /* everybody, light, in the mirrors and the reflections only */ }
    { const [g, uniforms] = await pulled(1), m = clothes({ maps: { map: far }, uniforms }, true), dm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); dm.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SKIN(true)}`).replace('#include <begin_vertex>', `posed(); vec3 transformed=${AT('pP')};`); }; dm.customProgramCacheKey = () => 'people-shadow'; const im = this.shade = mesh(g, m, true); im.customDepthMaterial = dm; im.onBeforeShadow = () => { im.count = im.userData.near || 0; }; im.onAfterShadow = () => { im.count = 0; }; } // one draw per shadow map for all those who are close
    { const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(.45, 'rgba(0,0,0,.34)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); this.spot = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0); this.spot.frustumCulled = false; this.spot.renderOrder = 1; this.spot.name = 'blob'; this.group.add(this.spot); }
    this.tally = new Int32Array(mat * 2); this.ways = ways; this.buffers(); for (const t of [B.tex, far, ...pics]) { kit?.texture?.(t); await kit?.rest?.(); } { const dark = new THREE.InstancedMesh(this.shade.geometry, this.shade.customDepthMaterial, 0); dark.visible = false; this.group.add(dark); await kit?.prepare?.(this.group); this.group.remove(dark); /* the program of the shadows too, which three.js would otherwise build in the middle of a picture */ } this.ready = true; this.people(this.wish); return true;
  }
  /** Buffers of the size of the chosen number: anybody can be at any level of detail. */
  buffers() { const n = this.n; if (!this.sets || n <= this.cap) return; this.cap = n; const buf = (k, w) => new THREE.InstancedBufferAttribute(new Float32Array(k * w), w).setUsage(THREE.DynamicDrawUsage), each = Math.ceil(n / this.mats.length); for (const im of this.sets) { const k = this.close.includes(im) ? each * 2 : im === this.far ? n * 2 : n; im.dispose(); im.instanceMatrix = buf(k, 16); for (const a of ['aA', 'aC', 'aL']) im.geometry.setAttribute(a, buf(k, 4)); } this.spot.dispose(); this.spot.instanceMatrix = buf(n, 16); }
  write(im, n, c, see) {
    const M = im.instanceMatrix.array, a = im.geometry.attributes, o = n * 16, k = c.tall, C = Math.cos(c.yaw) * k, S = Math.sin(c.yaw) * k, f = c.who * this.rows, clip = this.clip[c.who], w = c.slow ? clip.stroll : clip.walk, r = c.talk ? clip.talk : clip.idle; M[o] = C; M[o + 2] = -S; M[o + 5] = k; M[o + 8] = S; M[o + 10] = C; M[o + 12] = c.x; M[o + 13] = c.y; M[o + 14] = c.z; M[o + 15] = 1; const ph = c.ph - Math.floor(c.ph);
    a.aA.setXYZW(n, f + w.row + Math.min(ph * w.n, w.n - .001), f + r.row + Math.min(c.t / r.sec % 1 * r.n, r.n - .001), c.still < .004 ? 0 : c.still > .996 ? 1 : c.still, see); const l = this.lum[c.who]; if (c.col) a.aC.setXYZW(n, c.col[0] / l, c.col[1] / l, c.col[2] / l, 1); else a.aC.setXYZW(n, 1, 1, 1, 0); a.aL.setXYZW(n, c.lx || 0, c.ly || 0, c.lz || 0, c.lw || 0);
  }
  /** Fills the instance buffers from where everybody stands. */
  draw(dt) {
    const e = G.uCam.value, N = this.tally.fill(0), K = this.mats.length, z = clamp(Q.dist, .6, 1.3), cut = [15 * z, 46 * z], night = G.uNight.value > .02; let nf = 0, nm = 0, ns = 0, nb = 0; const shadows = this.shade.userData.pick ||= []; shadows.length = 0;
    for (const c of this.list) {
      if (!c.on) continue; const r = Math.hypot(c.x - e.x, c.y + 1 - e.y, c.z - e.z), was = c.lod, l = r > cut[1] * (was > 1 ? .88 : 1) ? 2 : r > cut[0] * (was > 0 ? .86 : 1) ? 1 : 0; if (night) this.light(c); if (l !== was) { c.old = was; c.lod = l; c.mix = was < 0 ? 1 : 0; } if (c.mix < 1) c.mix = dt ? Math.min(1, c.mix + dt * 3.5) : 1;
      const show = (lv, see) => { if (lv > 1) this.write(this.far, nf++, c, see); else { const q = lv * K + c.who; this.write(this.close[q], N[q]++, c, see); } }; if (c.see < 1) { c.mix = 1; if (c.see > 0) show(l, c.see); } else if (c.mix < 1 && c.old >= 0) { show(l, Math.max(.001, c.mix)); show(c.old, -Math.max(.001, c.mix)); } else show(l, 2);
      this.write(this.mirror, nm++, c, 2); if (r < 34 && c.see >= 1) shadows.push(c); if (r < 95) { const M = this.spot.instanceMatrix.array, o = nb++ * 16, k = .86 * c.see; M[o] = k; M[o + 5] = 1; M[o + 10] = k; M[o + 12] = c.x; M[o + 13] = c.y + .012; M[o + 14] = c.z; M[o + 15] = 1; }
    }
    for (const c of shadows) this.write(this.shade, ns++, c, 2); this.shade.userData.near = ns; const send = (im, n, at = n) => { im.count = n; im.visible = at > 0; if (!at) return; for (const [a, w] of [[im.instanceMatrix, 16], ...(im === this.spot ? [] : ['aA', 'aC', 'aL'].map((k) => [im.geometry.attributes[k], 4]))]) { a.clearUpdateRanges(); a.addUpdateRange(0, at * w); a.needsUpdate = true; } }; this.close.forEach((im, i) => send(im, N[i])); send(this.far, nf); send(this.mirror, nm); send(this.shade, 0, ns); send(this.spot, nb);
  }
  /** The street lamp that lights somebody: posts stand every 26 m on alternate sides, as the road draws them. */
  light(c) { const R = this.R, n = Math.round(c.s / LAMP), sg = c.sd ? 1 : -1; let best = 1e9; for (let k = n - 1; k <= n + 1; k++) { const j = R.i(Math.round(k * LAMP / STEP)); if (R.tun[j]) continue; const side = ((k % 2) + 2) % 2 ? 1 : -1, ds = c.s - k * LAMP, dl = side === sg ? c.d - .6 : c.d + R.w[j] + .6, q = ds * ds + dl * dl; if (q < best) { best = q; if (c.lk !== k) { c.lk = k; R.pos(k * LAMP, side * (R.w[j] / 2 + .6), this.v); c.lx = this.v.x; c.ly = this.v.y + 3.75; c.lz = this.v.z; } c.lw = 34 * R.urb[j]; } } if (best > 1e8) c.lw = 0; }
}
/** Colours that a garment can take, by person: none for those whose clothes stay as photographed. */
const DYES = [[[.62, .60, .55], [.030, .045, .10], [.42, .09, .075], [.10, .19, .17], [.55, .36, .20]], [[.68, .66, .62], [.05, .07, .14], [.60, .30, .27], [.55, .50, .25], [.03, .03, .035]], null, null, [[.70, .69, .66], [.045, .06, .12], [.62, .42, .42], [.22, .28, .23], [.42, .50, .60]], null, null, null];
/** Angle a turned towards b by at most k, the short way round. */
const turn = (a, b, k) => { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + clamp(d, -k, k) * Math.min(1, .35 + Math.abs(d) * 1.4); };
/** Geometry of a loaded node in floats, with its own transform applied. */
function plain(o) { const s = o.geometry, g = new THREE.BufferGeometry(); for (const [k, w] of [['position', 3], ['normal', 3], ['uv', 2], ['skinIndex', 4], ['skinWeight', 4]]) { const a = s.attributes[k], f = new Float32Array(a.count * w); for (let i = 0; i < a.count; i++) for (let c = 0; c < w; c++) f[i * w + c] = a.getComponent(i, c); g.setAttribute(k, new THREE.BufferAttribute(f, w)); } g.setIndex(s.index); return g.applyMatrix4(o.matrixWorld); }

/** Bone matrices of every person in every sampled pose: the movements are shared, the proportions of the body are not. Feet are set on the ground row by row. */
export async function bake(buf) {
  const hl = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), Bn = H.bones, nb = Bn.length, par = H.parent, W = nb * 4 + 4, data = {}, rows = Math.max(...Object.values(H.anim).map((a) => a.rows)), P = H.people; let at = 4 + hl; for (const s of ['f', 'm']) { data[s] = new Int16Array(buf, at, H.anim[s].rows * W); at += H.anim[s].rows * W * 2; }
  const cols = Math.ceil(rows * P.length / 1024), w = cols * nb * 3, out = new Float32Array(w * 1024 * 4), q = new THREE.Quaternion(), D = Array.from({ length: nb }, () => new THREE.Quaternion()), J = Array.from({ length: nb }, () => new THREE.Vector3()), v = new THREE.Vector3(), I = (n) => Bn.indexOf(n), len = (R, a, b) => Math.hypot(R[I(a)][0] - R[I(b)][0], R[I(a)][1] - R[I(b)][1], R[I(a)][2] - R[I(b)][2]), stride = [], clip = [], feet = [['L Foot', 'L Toe0'], ['R Foot', 'R Toe0']].map((f) => f.map(I));
  for (let p = 0; p < P.length; p++) {
    const { sex, bones: R, rest } = P[p], A = H.anim[sex], F = data[sex], leg = len(R, 'L Thigh', 'L Calf') + len(R, 'L Calf', 'L Foot'), k = leg / A.clips.walk.leg, inv = rest.map((r) => new THREE.Quaternion(...r).conjugate()); clip.push(A.clips); stride.push(Object.fromEntries(['walk', 'stroll'].map((n) => { const c = A.clips[n]; return [n, { go: c.go * k, v: c.go * k / c.sec }]; })));
    for (let r = 0; r < A.rows; r++) {
      if (!(r & 63)) await breath(); const o = r * W, h = o + nb * 4; for (let b = 0; b < nb; b++) { q.set(F[o + b * 4], F[o + b * 4 + 1], F[o + b * 4 + 2], F[o + b * 4 + 3]).normalize(); D[b].copy(q).multiply(inv[b]); if (par[b] < 0) J[b].set(F[h] / 1e4 * k, F[h + 1] / 1e4 * k, F[h + 2] / 1e4 * k); else { const a = R[par[b]], c = R[b]; J[b].set(c[0] - a[0], c[1] - a[1], c[2] - a[2]).applyQuaternion(D[par[b]]).add(J[par[b]]); } }
      let low = 9; for (const [f, t] of feet) { v.set(0, -R[f][1], -.05).applyQuaternion(D[f]); low = Math.min(low, J[f].y + v.y); v.set(0, -R[t][1], .03).applyQuaternion(D[t]); low = Math.min(low, J[t].y + v.y); }
      const g = p * rows + r, x = (g >> 10) * nb * 3, y = g & 1023; for (let b = 0; b < nb; b++) { const { x: i, y: j, z: l, w: n } = D[b], m = [1 - 2 * (j * j + l * l), 2 * (i * j - l * n), 2 * (i * l + j * n), 2 * (i * j + l * n), 1 - 2 * (i * i + l * l), 2 * (j * l - i * n), 2 * (i * l - j * n), 2 * (j * l + i * n), 1 - 2 * (i * i + j * j)], c = R[b], T = [J[b].x, J[b].y - low, J[b].z]; for (let u = 0; u < 3; u++) { const e = (y * w + x + b * 3 + u) * 4; out[e] = m[u * 3]; out[e + 1] = m[u * 3 + 1]; out[e + 2] = m[u * 3 + 2]; out[e + 3] = T[u] - (m[u * 3] * c[0] + m[u * 3 + 1] * c[1] + m[u * 3 + 2] * c[2]); } }
    }
  }
  const tex = new THREE.DataTexture(out, w, 1024, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true; return { tex, rows, stride, clip, lum: P.map((p) => p.lum || 1), H };
}

