// Road network data (real Monaco / Eze / La Turbie loop), surface meshes, walls, rails, tunnels, projection helpers.
import { THREE, G, TX, Q, patch, clamp, lerp, smooth, rng, breath } from './core.js';
export const STEP = 2, LAMP = 26, OFF = 9;
const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

export class Road {
  constructor(buf, strip, meta, bld) {
    const f = new Float32Array(buf), M = this.M = f.length / 8, A = (n) => new Float32Array(n || M); this.meta = meta; Object.assign(this, { x: A(), y: A(), z: A(), w: A(), k: A(), tun: new Uint8Array(M), tx: A(), tz: A(), urb: A(), L: [A(), A()], wallH: [A(), A()], drop: [new Uint8Array(M), new Uint8Array(M)], lim: [A(), A()], gp: new Uint8Array(M) });
    for (let i = 0; i < M; i++) { const o = i * 8; this.x[i] = f[o]; this.y[i] = f[o + 1]; this.z[i] = f[o + 2]; this.w[i] = f[o + 3]; this.tun[i] = f[o + 6] === 1 ? 1 : 0; this.k[i] = f[o + 7]; }
    for (let i = 0; i < M; i++) { const a = this.i(i - 1), b = this.i(i + 1), dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1; this.tx[i] = dx / l; this.tz[i] = dz / l; }
    this.strip = new Int16Array(strip); // [M][2][9][lat cm, dh*50]
    // urban density from nearby building footprints
    const g = new Map(), key = (x, z) => ((x / 40) | 0) * 4096 + ((z / 40) | 0); for (let b = 0; b < bld.length; b += 16) { const k = key(bld[b] + 8000, bld[b + 1] + 8000); g.set(k, (g.get(k) || 0) + 1); }
    const raw = A(); for (let i = 0; i < M; i++) { let n = 0; for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) n += g.get(key(this.x[i] + 8000 + a * 40, this.z[i] + 8000 + c * 40)) || 0; raw[i] = clamp((n - 3) / 6, 0, 1); }
    let s = 0; const R = 45; for (let i = -R; i <= R; i++) s += raw[this.i(i)]; for (let i = 0; i < M; i++) { this.urb[i] = smooth(.3, .7, s / (2 * R + 1)); s += raw[this.i(i + R + 1)] - raw[this.i(i - R)]; }
    for (let i = 0; i < M; i++) this.gp[i] = this.x[i] > 1500 && this.z[i] > -350 && this.z[i] < 900 && this.y[i] < 62 ? 1 : 0;
    for (let i = 0; i < M; i++) if (this.gp[i] || (this.x[i] > 1500 && this.y[i] < 75)) this.urb[i] = 1; for (let k = 0; k < 2; k++) { const c = this.urb.slice(); for (let i = 0; i < M; i++) { let a = 0; for (let j = -6; j <= 6; j++) a += c[this.i(i + j)]; this.urb[i] = a / 13; } }
    this.sides(); this.P = { i: 0, f: 0, lat: 0, y: 0, s: 0 };
  }
  i(n) { n %= this.M; return n < 0 ? n + this.M : n; }
  st(i, sd, o) { const q = (i * 18 + sd * 9 + o) * 2; return [this.strip[q] / 100, this.strip[q + 1] / 50]; }
  sides() {
    const M = this.M; for (let sd = 0; sd < 2; sd++) {
      const wh = this.wallH[sd], dr = this.drop[sd], raw = new Float32Array(M), rd = new Uint8Array(M);
      for (let i = 0; i < M; i++) { let mx = -9, mn = 9; for (let o = 0; o < 5; o++) { const h = this.st(i, sd, o)[1]; if (o < 4) mx = Math.max(mx, h); mn = Math.min(mn, h); } raw[i] = mx > 1 ? mx : 0; rd[i] = mn < -1.1 && mx < 1 ? 1 : 0; }
      const close = (a, n) => { let run = 0; for (let i = 0; i < M; i++) { if (a[i]) { if (run && run <= n) for (let j = 1; j <= run; j++) a[i - j] = a[i]; run = 0; } else run++; } }, open = (a, n) => { let run = 0; for (let i = 0; i <= M; i++) { if (i < M && a[i]) run++; else { if (run && run < n) for (let j = 1; j <= run; j++) a[i - j] = 0; run = 0; } } };
      close(raw, 6); open(raw, 8); for (let i = 0; i < M; i++) if (raw[i]) rd[i] = 0; close(rd, 10); for (let i = 0; i < M; i++) if (raw[i]) rd[i] = 0; open(rd, 5);
      for (let i = 0; i < M; i++) { let a = 0, n = 0; for (let j = -4; j <= 4; j++) { const v = raw[this.i(i + j)]; if (v) { a += v; n++; } } wh[i] = raw[i] && !this.tun[i] ? Math.min(a / n, 9) : 0; dr[i] = this.tun[i] ? 0 : rd[i]; }
      { const e = new Float32Array(M).fill(99); for (let p = 0; p < 2; p++) for (let i = 0; i < M; i++) { e[i] = wh[i] ? Math.min(e[i], e[this.i(i - 1)] + 1) : this.tun[i] ? 99 : 0; } for (let p = 0; p < 2; p++) for (let i = M - 1; i >= 0; i--) if (wh[i]) e[i] = Math.min(e[i], e[this.i(i + 1)] + 1); for (let i = 0; i < M; i++) if (wh[i]) wh[i] = Math.max(.12, wh[i] * smooth(0, 7, e[i])); }
      for (let i = 0; i < M; i++) { const hw = this.w[i] / 2, u = this.urb[i]; this.L[sd][i] = hw + (this.tun[i] ? .8 : lerp(1.05, 1.75, u)); let l = this.L[sd][i]; if (!(wh[i] || dr[i] || this.tun[i])) { l = hw + 5.5; for (let o = 1; o < 6; o++) { const a = this.st(i, sd, o - 1), b = this.st(i, sd, o); if (Math.abs(b[1] - a[1]) > .55 * (b[0] - a[0]) + .1) { l = Math.max(hw + 1.6, a[0]); break; } } } if (!(wh[i] || dr[i] || this.tun[i])) l = Math.min(l, hw + lerp(2.3, .5, clamp(u * 1.6, 0, 1))); else if (u > .5 && !this.tun[i]) l = Math.min(l, hw + .5); /* kerbs hold the car off lamp posts and trees */ this.lim[sd][i] = l - .06; }
      const c = this.lim[sd].slice(); for (let i = 0; i < M; i++) { let m = c[i]; for (let j = 1; j < 9; j++) { m = Math.min(m, c[this.i(i + j)] + j * .35, c[this.i(i - j)] + j * .35); } this.lim[sd][i] = m; }
    }
  }
  /** Project a point on the centre line. `hint` is the previous sample index (or -1 for a global search). */
  project(x, z, hint = -1, out = this.P) {
    const M = this.M; let b = 0, bd = 1e18; const t = (i) => { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } };
    if (hint < 0) for (let i = 0; i < M; i++) t(i); else { for (let j = -8; j <= 8; j++) t(this.i(hint + j)); }
    let f = ((x - this.x[b]) * this.tx[b] + (z - this.z[b]) * this.tz[b]) / STEP; if (f < 0) { b = this.i(b - 1); f += 1; } f = clamp(f, 0, 1); const c = this.i(b + 1);
    const px = lerp(this.x[b], this.x[c], f), pz = lerp(this.z[b], this.z[c], f); let tx = lerp(this.tx[b], this.tx[c], f), tz = lerp(this.tz[b], this.tz[c], f); const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    out.i = b; out.f = f; out.lat = (x - px) * -tz + (z - pz) * tx; out.tx = tx; out.tz = tz; out.y = this.yAt(b, f); out.s = (b + f) * STEP; out.w = lerp(this.w[b], this.w[c], f); out.k = lerp(this.k[b], this.k[c], f); out.tun = this.tun[b]; out.urb = lerp(this.urb[b], this.urb[c], f); out.limL = lerp(this.lim[0][b], this.lim[0][c], f); out.limR = lerp(this.lim[1][b], this.lim[1][c], f); return out;
  }
  yAt(b, f) { return cr(this.y[this.i(b - 1)], this.y[b], this.y[this.i(b + 1)], this.y[this.i(b + 2)], f); }
  /** Pave the strip between the pavement and the building fronts: `front[side][i]` = distance from the centre line to the first facade (0 = none). */
  setFronts(front) {
    const M = this.M; this.front = front; this.pave = [new Float32Array(M), new Float32Array(M)]; for (let sd = 0; sd < 2; sd++) { const F = front[sd], ok = new Uint8Array(M), W = this.pave[sd]; let last = -1e9; // short gaps between two fronts are paved too
      for (let q = -8; q < M + 8; q++) { const i = this.i(q); if (!F[i]) continue; if (q - last > 1 && q - last < 6) for (let j = last + 1; j < q; j++) F[this.i(j)] = Math.max(F[this.i(last)], F[i]); last = q; }
      const at = (i, l) => { for (let o = 1; o < 9; o++) { const a = this.st(i, sd, o - 1), b = this.st(i, sd, o); if (l < b[0]) return lerp(a[1], b[1], clamp((l - a[0]) / (b[0] - a[0]), 0, 1)); } return this.st(i, sd, 8)[1]; };
      for (let i = 0; i < M; i++) { if (!F[i] || this.tun[i] || this.wallH[sd][i] || this.drop[sd][i] || this.urb[i] < .25) continue; const g = F[i] - this.w[i] / 2; if (Math.abs(at(i, F[i])) < .9 + .10 * g) ok[i] = 1; }
      for (let i = 0; i < M; i++) { let a = 0; for (let j = -3; j <= 3; j++) a += ok[this.i(i + j)]; W[i] = ok[i] ? smooth(.2, .75, a / 7) : 0; }
      const deep = F.map((f, i) => { if (!W[i]) return f; for (let j = -4; j <= 4; j++) { const k = this.i(i + j); if (W[k]) f = Math.max(f, F[k]); } return f; }); // level the ground up to the deepest front around, so no mound is left at a set-back
      for (let i = 0; i < M; i++) { if (!W[i]) continue; const hw = this.w[i] / 2, k = .12 * this.urb[i], h = clamp(at(i, F[i]), k - .05 * (F[i] - hw), k + .06 * (F[i] - hw)); for (let o = 0; o < 9; o++) { const q = (i * 18 + sd * 9 + o) * 2, l = this.strip[q] / 100; if (o && this.strip[q - 2] / 100 > deep[i] + .2) break; this.strip[q + 1] = Math.round(50 * lerp(this.strip[q + 1] / 50, k + (h - k) * clamp((l - hw - 1.7) / Math.max(.5, F[i] - hw - 1.7), 0, 1), W[i])); } } }
  }
  /** Ground of the verge mesh at a projected point. */
  surf(p) { const sd = p.lat < 0 ? 0 : 1, l = Math.abs(p.lat), H = this.wallH[sd][p.i]; for (let o = 1; o < 9; o++) { const u = this.st(p.i, sd, o - 1), v = this.st(p.i, sd, o); if (l < v[0]) { const h = lerp(u[1], v[1], clamp((l - u[0]) / (v[0] - u[0]), 0, 1)); return p.y + (H && o < 4 ? Math.max(h, H) : h); } } return p.y + this.st(p.i, sd, 8)[1]; }
  /** Surface height at lateral offset. */
  hAt(p) { const a = Math.abs(p.lat) - p.w / 2; if (a <= 0) return p.y; const kerb = p.tun ? .14 : .13 * p.urb, sd = p.lat < 0 ? 0 : 1; if (a < 1.65) return p.y + kerb * smooth(0, .12, a); for (let o = 1; o < 9; o++) { const u = this.st(p.i, sd, o - 1), v = this.st(p.i, sd, o), l = Math.abs(p.lat); if (l < v[0]) return p.y + clamp(lerp(u[1], v[1], clamp((l - u[0]) / (v[0] - u[0]), 0, 1)), -2, 2); } return p.y; }
  pos(s, lat, v = new THREE.Vector3()) { const q = s / STEP, b = this.i(Math.floor(q)), f = q - Math.floor(q), c = this.i(b + 1), tx = lerp(this.tx[b], this.tx[c], f), tz = lerp(this.tz[b], this.tz[c], f); return v.set(lerp(this.x[b], this.x[c], f) - tz * lat, this.yAt(b, f), lerp(this.z[b], this.z[c], f) + tx * lat); }
  /** Tunnel centre line around index i0 for the terrain cut-out: xyz + half width (0 = open air). Returns the number of covered points; `out.box` receives their extent (x, z, x, z) so that the ground outside is not tested. */
  tunnelPath(i0, d, out) { let n = 0; const B = out.box; B?.set(1e9, 1e9, -1e9, -1e9); for (let j = 0; j < out.length; j++) { const i = this.i(i0 + (j - 5) * 5 * d), t = this.tun[i] || this.tun[this.i(i - 2)] || this.tun[this.i(i + 2)]; if (t) n++; out[j].set(this.x[i], this.y[i], this.z[i], t ? this.w[i] / 2 + 1.1 : 0); if (t && B) { const w = out[j].w; B.set(Math.min(B.x, this.x[i] - w), Math.min(B.y, this.z[i] - w), Math.max(B.z, this.x[i] + w), Math.max(B.w, this.z[i] + w)); } } return n; }
  place(i) { const x = this.x[i], y = this.y[i], z = this.z[i]; if (this.tun[i]) return 'Tunnel'; if (this.gp[i]) return 'Monte-Carlo · Circuit'; if (x > 1500 && y < 130) return 'Monaco'; if (x > 1200 && y >= 130) return y > 330 ? 'Grande Corniche' : 'Beausoleil'; if (x < -1900) return 'Èze'; if (y > 400 && x > 300) return 'La Turbie'; if (y > 250) return 'Grande Corniche'; if (y > 80) return 'Moyenne Corniche'; return 'Basse Corniche'; }
}

// ---------------------------------------------------------------- materials
export const LIGHTPOOL = `
float lampPool(float s, float lat, float hw, float y){ float t=0.; float b=floor(s/${LAMP}.+.5); for(int i=-1;i<=1;i++){ float n=b+float(i); float sd=mod(n,2.)<.5?-1.:1.; vec3 d=vec3(lat-sd*(hw-.6),3.75-y,s-n*${LAMP}.); float q=dot(d,d); t+=max(d.y,.25)/(q*sqrt(q)); } return t; }
uniform float uTail;
vec3 tailPool(vec3 p, vec3 cp, vec3 cd){ if(uTail<=0.) return vec3(0.); vec3 d=p-cp; float x=dot(d.xz,vec2(cd.z,-cd.x)), z=-dot(d.xz,cd.xz)-2.42; if(z<-.6||z>16.) return vec3(0.); float t=0.; for(int i=0;i<2;i++){ float q=x+(i==0?.72:-.72), r=q*q+z*z+.55; t+=max(z+.25,0.)*.74/(r*r); } return vec3(1.,.035,.018)*t*uTail; }
float tunPool(float s, float lat, float y){ float d1=mod(s,8.)-4.; vec2 p=vec2(abs(lat)-2.4,4.6-y); float q=dot(p,p)+d1*d1; return max(p.y,.4)/(q*sqrt(q))*5.+.035; }`;
const RV = 'attribute vec4 aR; varying vec4 vR; varying vec2 vS;', RVV = 'vR=aR; vS=uv;';
const nmap = (tex, uv, k) => `{ vec3 mt=texture2D(${tex},${uv}).xyz*2.-1.; mt.xy*=${k}; vec3 T=normalize(cross(vec3(0.,1.,0.),vec3(-uDirFix,0.,0.))); }`; void nmap;

export function roadMaterials(ortho) {
  // Slanted reads cost up to 16 samples each: all of them for the road under the eye, fewer for relief, rock and the aerial photograph, where the difference cannot be seen.
  for (const [t, n] of [[TX.asphalt_n, 8], [TX.asphalt_r, 4], [TX.stone_d, 8], [TX.stone_n, 4], [TX.rock_d, 4], [TX.rock_n, 4], [TX.grass_d, 8], [TX.grass_n, 4], [TX.dry_d, 8], [TX.dry_n, 4], [TX.paving_d, 8], [TX.paving_n, 4], [TX.plaster2_d, 8], [TX.plaster2_n, 4], [TX.ashlar_n, 4], [TX.tile_d, 8], [TX.tile_n, 4], [ortho, 4]]) if (t) t.anisotropy = Math.min(t.anisotropy, n);
  const u = { tA: { value: TX.asphalt_d }, tN: { value: TX.asphalt_n }, tR: { value: TX.asphalt_r }, tStone: { value: TX.stone_d }, tStoneN: { value: TX.stone_n }, tConc: { value: TX.wall_d }, tConcN: { value: TX.wall_n }, tRock: { value: TX.rock_d }, tRockN: { value: TX.rock_n }, tGrass: { value: TX.grass_d }, tGrassN: { value: TX.grass_n }, tDry: { value: TX.dry_d }, tDryN: { value: TX.dry_n }, tOrtho: { value: ortho }, tPv: { value: TX.paving_d }, tPvN: { value: TX.paving_n }, uB: { value: new THREE.Vector4() } };
  const HD = `varying vec4 vR; varying vec2 vS; uniform sampler2D tA,tN,tR,tStone,tStoneN,tConc,tConcN,tRock,tRockN,tGrass,tGrassN,tDry,tDryN,tOrtho; uniform vec4 uB; ${LIGHTPOOL}
    vec3 perturb(vec3 n, vec3 t, vec3 q0, vec3 q1, vec2 s0, vec2 s1){ vec3 q1p=cross(q1,n),q0p=cross(n,q0); vec3 T=q1p*s0.x+q0p*s1.x,B=q1p*s0.y+q0p*s1.y; float d=max(dot(T,T),dot(B,B)); float sc=d==0.?0.:inversesqrt(d); return normalize(T*(t.x*sc)+B*(t.y*sc)+n*t.z); }
    vec3 perturb(vec3 n, vec3 t, vec3 p, vec2 uv){ return perturb(n,t,dFdx(p),dFdy(p),dFdx(uv),dFdy(uv)); }`;
  // vR = (urban, half width, tunnel, curvature*10 + gp*100)
  const MARK = `float cov(float d,float w){ return clamp(d/w+.5,0.,1.); } // share of a pixel w wide that lies inside an edge at distance d
    float bar(float x,float per,float len,float w){ float m=mod(x,per),e=m<len?min(m,len-m):-min(m-len,per-m); return mix(cov(e,w),len/per,smoothstep(per*.6,per*1.4,w)); } // same for marks of length len every per, down to their mean when they are smaller than a pixel`;
  const road = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), { key: 'road', uniforms: u, vhead: RV, vend: RVV, head: HD + MARK,
    color: `float lat=vS.x,s=vS.y,hw=vR.y,urb=vR.x; float al=abs(lat); vec2 auv=vec2(lat,s)*.36; float cd=length(vViewPosition); vec2 wx=dFdx(auv)*exp2(uMip),wy=dFdy(auv)*exp2(uMip); vec3 a1=texture2D(tA,auv).rgb; if(cd<9.) a1*=mix(1.,.45+5.1*dot(textureGrad(tA,auv*3.7+.21,wx*3.7,wy*3.7).rgb,vec3(.333)),smoothstep(9.,3.,cd)*.6); /* finer grain close to the eye, where the picture is stretched */ vec3 a2=texture2D(tA,auv*.27+.37).rgb; float m1=fbm(vec2(lat*.22,s*.035)), m2=vn(vec2(lat*.9+4.,s*.11));
      vec3 as=mix(a1,a2,smoothstep(8.,60.,cd)*.6+.12)*mix(.50,.74,m1); as=mix(vec3(dot(as,vec3(.333))),as,.45)*vec3(1.42,1.38,1.30); as*=mix(1.,.86,smoothstep(.55,.0,abs(al-hw*.5-.0)-.55)*.0+smoothstep(.45,.1,abs(abs(al-hw*.48)-.78)));
      float pat=step(.80,h12(vec2(floor(s/11.),step(0.,lat)+floor(s/53.))))*step(.12,fract(s/11.))*smoothstep(.0,.03,al-.15)*step(al,hw-.5); as*=1.-.28*pat*(.7+.6*m2);
      float cr=vn(vec2(s*.55,lat*2.6)+fbm(vec2(lat,s)*1.3)*2.2); float crk=smoothstep(.009+.4*fwidth(cr),.0,abs(cr-.5))*smoothstep(.60,.72,m1); as*=1.-.30*crk*smoothstep(35.,8.,cd);
      float wear=smoothstep(.28,.62,fbm(vec2(lat*3.1,s*1.7)+9.)*.75+.25*a1.g*2.); float aa=fwidth(lat)*.8+.004, as2=fwidth(s)*.8+.004; float gp=step(50.,vR.w), kk=abs(vR.w-gp*100.)*.1;
      float line=smoothstep(aa,-aa,abs(lat)-.065); float dash=mix(bar(s,13.,3.,as2),1.,smoothstep(.028,.034,kk)); dash=mix(dash,bar(s,4.5,2.475,as2),urb*(1.-smoothstep(.028,.034,kk))); float mk=line*dash;
      float el=smoothstep(aa,-aa,abs(al-(hw-.24))-.055); mk=max(mk,el*mix(1.,.0,urb*(1.-vR.z)*(1.-gp)));
      float zb=floor(s/182.); float zs=s-zb*182.-60.-60.*h12(vec2(zb,3.)); if(urb>.75&&vR.z<.5&&kk<.03){ float zc=cov(1.75-abs(zs),as2)*cov(hw-.35-al,aa)*bar(lat+.25,1.,.5,aa); mk=max(mk*step(1.9,abs(zs)),zc); mk=max(mk,cov(.17-abs(abs(zs)-3.6),as2)*step(0.,lat*sign(-zs))*cov(hw-.4-al,aa)); }
      mk*=mix(.35,.97,wear); vec3 pc=vec3(.62,.61,.57); 
      float gb=floor(s/474.); float gs=s-gb*474.-200.; if(gp>.5&&abs(gs)<4.&&vR.z<.5){ float gy=mod(gs+4.,8.); float sb=step(abs(al-hw*.5),.95)*step(abs(al-hw*.5)-.80,.0); sb=step(abs(abs(al-hw*.5)-.95),.06)*step(gy,2.6)+step(abs(gy-2.6),.06)*step(abs(al-hw*.5),.95); mk=max(mk,sb*.8*step(0.,-lat)); }
      diffuseColor.rgb=mix(as,pc,mk); float man=length(vec2(lat-hw*.42*sign(h12(vec2(floor(s/47.),1.))-.5),mod(s,47.)-23.)); if(urb>.4) { float mm=smoothstep(.32,.30,man); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05)*(1.+.6*step(.5,fract(man*18.))),mm); }
      float wetm=uWet*(1.-vR.z*.85); float pud=smoothstep(.50,.62,fbm(vec2(lat*.33+7.,s*.085))+.10*smoothstep(hw-1.4,hw,al))*wetm; diffuseColor.rgb*=1.-.45*wetm;`,
    rough: `roughnessFactor=.87; if(cd<90.&&uLite<.5) roughnessFactor=mix(.87,clamp(textureGrad(tR,auv,wx,wy).g*.55+.42,.45,1.),smoothstep(90.,50.,cd)); roughnessFactor=mix(roughnessFactor,.55,mk*.6); roughnessFactor=mix(roughnessFactor,.30,wetm*.8); roughnessFactor=mix(roughnessFactor,.035,pud);`,
    normal: `vec3 qx=dFdx(-vViewPosition),qy=dFdy(-vViewPosition); vec2 sx=dFdx(vS),sy=dFdy(vS); if(cd<70.&&uLite<.5){ vec3 tn=textureGrad(tN,auv,wx,wy).xyz*2.-1.; float ns=mix(1.1,.12,pud)*mix(1.,.5,wetm),nl=dot(tn,tn),r2=roughnessFactor*roughnessFactor; roughnessFactor=sqrt(sqrt(r2*r2+ns*ns*clamp((1.-nl)/nl,0.,.35)*.5)); /* grain that the smaller copies of the picture have averaged away comes back as roughness */ tn.xy*=ns*smoothstep(70.,8.,cd); if(pud>.2){ vec2 rp=vWPos.xz*7.; vec2 rc=floor(rp); float rt=fract(uTime*1.3+h12(rc)*7.); vec2 rf=fract(rp)-.5; float rl=length(rf); tn.xy+=rf/max(rl,.01)*sin((rl-rt*.5)*46.)*.12*(1.-rt)*step(rl,rt*.5)*uWet; } normal=perturb(normal,normalize(tn),qx,qy,sx,sy); }`,
    emissive: `{ if(uNight>0.&&urb>0.) totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*lampPool(s,lat,hw+1.2,0.)*urb*(1.-vR.z)*34.*uNight; if(vR.z>0.) totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,lat,0.)*vR.z*2.6; totalEmissiveRadiance+=diffuseColor.rgb*tailPool(vWPos,uCarPos,uCarDir); }`,
    after: `reflectedLight.indirectDiffuse*=mix(1.,.10,vR.z); reflectedLight.indirectSpecular*=mix(1.,.05,vR.z); { vec2 cp=(vWPos-uCarPos).xz; vec2 cf=uCarDir.xz; vec2 q=vec2(dot(cp,vec2(cf.y,-cf.x)),dot(cp,cf)); vec2 d=max(abs(q)-vec2(.72,2.0),0.); float o=1.-smoothstep(0.,.85,length(d)); o*=step(abs(vWPos.y-uCarPos.y),1.5); reflectedLight.indirectDiffuse*=1.-.86*o; reflectedLight.indirectSpecular*=1.-.8*o; }`,
    outEnd: `gl_FragColor.a=1.-max(max(pud*.97,wetm*.62),.07*(1.-wetm)*(1.-.5*mk)); /* gloss for the reflection pass: puddles, film of water, polished tarmac at grazing angles */` });
  const side = patch(new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, side: THREE.DoubleSide }), { key: 'side', uniforms: u, vhead: RV, vend: RVV, head: HD,
    color: `float lat=vS.x,s=vS.y,hw=vR.y,urb=vR.x,a=abs(lat)-hw,cd=length(vViewPosition),pb=exp2(uMip),um=smoothstep(.35,.6,urb+vR.z),wn=fbm(vS*.4); vec2 bx=dFdx(vS),by=dFdy(vS),gx=dFdx(vWPos.xz),gy=dFdy(vWPos.xz),fw=abs(bx)+abs(by); float gp=step(50.,vR.w), kk=abs(vR.w-gp*100.)*.1; vec3 gr=vec3(0.),pv3=gr;
      if(um>.004){ vec3 cc=textureGrad(tConc,vS*.5,bx*.5*pb,by*.5*pb).rgb; if(cd<9.) cc*=mix(1.,.3+3.17*dot(textureGrad(tConc,vS*2.3+.3,bx*2.3*pb,by*2.3*pb).rgb,vec3(.333)),smoothstep(9.,3.,cd)); // finer grain close to the eye
        if(a>.16-fw.x){ vec2 pv=vec2(a/.42,s/.62); pv.y+=mod(floor(pv.x),2.)*.5; vec2 aw=max(fw/vec2(.42,.62),1e-4),pf=.5-abs(fract(pv)-.5),jv=clamp((.009+aw*.5-pf)/aw,0.,1.)*clamp(.018/aw,0.,1.); float jt=max(jv.x,jv.y); vec3 walk=mix(vec3(.30,.285,.265),cc,.5)*mix(.85,1.1,mix(h12(floor(pv)),.5,clamp(max(aw.x,aw.y)*1.4-.4,0.,1.)))*(1.-.4*jt); pv3=walk*mix(.8,1.05,wn); }
        if(a<.18+fw.x){ float js=max(fw.y,1e-4),fj=fract(s); vec3 kb=cc*1.05*(1.-.5*clamp((.015+js*.5-min(abs(fj-.985),fj+.015))/js,0.,1.)*min(1.,.03/js)); if(gp>.5&&kk>.012){ float q=abs(fract(s/2.4)-.5)*2.4; q=min(q,1.2-q); kb=mix(vec3(.55,.03,.03),vec3(.72),fract(s/2.4)<.5?clamp(.5-q/js,0.,.5):clamp(.5+q/js,.5,1.)); } pv3=mix(pv3,kb,clamp((.17-a)/max(fw.x,1e-4)+.5,0.,1.)); } }
      if(um<.996){ gr=textureGrad(tDry,vWPos.xz*.33,gx*.33*pb,gy*.33*pb).rgb; gr=mix(vec3(dot(gr,vec3(.333))),gr,.35)*vec3(.98,.95,.90); } diffuseColor.rgb=mix(gr,pv3,um)*(1.-.35*uWet*(1.-vR.z));`,
    rough: `roughnessFactor=mix(.92,.4,uWet*.7*(1.-vR.z));`,
    emissive: `{ float lp=uNight>0.&&urb>0.&&vR.z<1.?lampPool(s,lat,hw+1.2,.1)*urb*(1.-vR.z):0.; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*lp*34.*uNight; if(vR.z>0.) totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,lat,.1)*vR.z*2.6; }`,
    after: `reflectedLight.indirectDiffuse*=mix(1.,.10,vR.z); reflectedLight.indirectSpecular*=mix(1.,.05,vR.z);` });
  // walls: uv = (s, height), vR.x urban, vR.z kind (0 retaining, 1 parapet stone, 2 tunnel)
  const wall = patch(new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, side: THREE.DoubleSide }), { key: 'wall', uniforms: u, vhead: RV, vend: RVV, head: HD,
    color: `float s=vS.x,y=vS.y,kind=vR.z,cd=length(vViewPosition),pb=exp2(uMip); vec3 qx=dFdx(-vViewPosition),qy=dFdy(-vViewPosition); vec2 wx=dFdx(vS),wy=dFdy(vS),bx=wx*pb,by=wy*pb,wuv=vS*.45,ruv=vS*.2; float big=smoothstep(.45,.55,h12(vec2(floor(s/64.),3.))+vR.x*.35),cap=step(.5,kind)*step(kind,1.5),stn=fbm(vec2(s*.5,y*.12)),ivn=fbm(vec2(s*.23,y*.35)+31.),grn=fbm(vec2(s*.3,y)); vec3 col;
      if(kind>1.5){ vec3 cc=textureGrad(tConc,vS*.25,bx*.25,by*.25).rgb; vec2 t=vec2(s/.6,y/.3),aw=vec2(length(vec2(wx.x,wy.x))/.6,length(vec2(wx.y,wy.y))/.3),f=(.5-abs(fract(t)-.5)); vec2 jv=clamp((vec2(.02)+aw*.5-f)/max(aw,1e-4),0.,1.)*clamp(.04/max(aw,1e-4),0.,1.); float j=max(jv.x,jv.y); vec3 tile=vec3(.55,.54,.50)*(1.-.35*j)*(.9+.15*mix(h12(floor(t)),.5,clamp(max(aw.x,aw.y)*1.4-.4,0.,1.))); float ew=max(aw.y*.3,.002); col=mix(cc*.55,tile,clamp((2.3-y)/ew+.5,0.,1.)); col=mix(col,vec3(.50,.02,.02),clamp((.07-abs(y-2.42))/ew+.5,0.,1.)); col*=.7+.3*grn; }
      else { float sw=max(big,cap); col=vec3(0.); vec3 st=vec3(0.); if(sw>.004){ st=textureGrad(tStone,wuv,bx*.45,by*.45).rgb; float sl=dot(st,vec3(.333)); st=mix(vec3(sl),st,.5)*2.1+.11*smoothstep(.02,.12,sl); st*=vec3(1.06,.97,.82); }
        if(sw<.996){ vec3 rk=textureGrad(tRock,ruv,bx*.2,by*.2).rgb; if(cd<14.) rk*=mix(1.,.35+4.2*dot(textureGrad(tRock,ruv*5.3+.4,bx*1.06,by*1.06).rgb,vec3(.333)),smoothstep(14.,4.,cd)); /* finer grain close to the eye */ col=(rk*1.25+.02)*vec3(1.0,.97,.92); }
        col=mix(col,st*vec3(1.02,.96,.86),big); col*=mix(.62,1.05,stn); col*=mix(.72,1.,smoothstep(.0,.7,y)); col=mix(col,st*vec3(1.05,1.,.92),cap);
        float ivy=smoothstep(.56,.66,ivn+.03*y)*(1.-cap)*.85; if(ivy>.004) col=mix(col,textureGrad(tGrass,vS*.8,bx*.8,by*.8).rgb*vec3(.42,.62,.26),ivy); }
      diffuseColor.rgb=col;`,
    rough: `roughnessFactor=kind>1.5&&y<2.3?.38:mix(.95,.6,uWet*.5);`,
    // the joints are still drawn far away, their relief is not: a wall 90 m away is smaller than its bumps
    normal: `if(kind<1.5&&uLite<.5){ float nk=smoothstep(140.,50.,cd); if(nk>.01){ vec3 t1=vec3(0.,0.,1.),t2=t1; float sw=max(big,cap); if(sw>.004) t1=textureGrad(tStoneN,wuv,bx*.45,by*.45).xyz*2.-1.; if(sw<.996) t2=(textureGrad(tRockN,ruv,bx*.2,by*.2).xyz*2.-1.)*vec3(1.5,1.5,1.); vec3 tn=mix(t2,t1,sw); tn.xy*=nk; normal=perturb(normal,normalize(tn),qx,qy,wx,wy); } }`,
    emissive: `if(kind>1.5){ float lt=step(abs(y-4.15),.10)*step(abs(mod(s,8.)-4.),.75); totalEmissiveRadiance+=vec3(1.,.82,.58)*14.*lt; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,3.6,y)*2.6; } else if(uNight>0.&&vR.x>0.){ float lp=lampPool(s,vR.y+1.5,vR.y+1.2,clamp(y,0.,3.))*vR.x; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*min(lp,.12)*26.*uNight; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.78,.55)*(.30*exp(-max(y,0.)*.20))*vR.x*uNight; /* thrown back by the lit road, so that no wall between two lamps is a black hole */ }`,
    after: `if(kind>1.5){ reflectedLight.indirectDiffuse*=.08; reflectedLight.indirectSpecular*=.04; reflectedLight.directDiffuse*=.12; reflectedLight.directSpecular*=.1; }` });
  const nat = patch(new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0, side: THREE.DoubleSide }), { key: 'nat', uniforms: u, vhead: RV, vend: RVV, head: `uniform sampler2D tPv,tPvN; ${HD}${TERR}`,
    color: `vec3 wx=dFdx(vWPos),wy=dFdy(vWPos); vec2 ux=dFdx(vS)*.5,uy=dFdy(vS)*.5; vec3 gN=normalize(cross(wx,wy)); if(gN.y<0.) gN=-gN; float cd=length(vViewPosition),al=abs(vS.x),pw=smoothstep(.35,.65,vR.x+.25*(vn(vWPos.xz*1.3)-.5)),kn=smoothstep(60.,8.,cd)*pw; vec2 pu=vS*.5; float wn=fbm(vWPos.xz*.45),pb=exp2(uMip); vec3 gw=vec3(0.); gTN=gN;
      if(pw<.996) gw=terr(gN,wx,wy); // open ground, not read under the paving
      if(pw>.004){ vec3 pt=textureGrad(tPv,pu,ux*pb,uy*pb).rgb,wk=mix(vec3(dot(pt,vec3(.333))),pt,.35)*1.75; wk*=mix(.74,1.06,wn)*mix(.62,1.,smoothstep(0.,.9,vR.w-al)); float ch=smoothstep(.10,.06,abs(al-vR.y-2.0)); wk=mix(wk,vec3(.27,.255,.235),ch*.7); gw=mix(gw,wk*(1.-.35*uWet),pw); }
      diffuseColor.rgb=gw;`,
    rough: 'roughnessFactor=mix(mix(.95,.7,uWet*.5),mix(.86,.35,uWet*.8),pw);', normal: '{ vec3 vn1=normalize((viewMatrix*vec4(gTN,0.)).xyz); if(kn>.01&&uLite<.5){ vec3 tn=textureGrad(tPvN,pu,ux*pb,uy*pb).xyz*2.-1.; tn.xy*=kn; vn1=mix(vn1,perturb(normalize((viewMatrix*vec4(gN,0.)).xyz),normalize(tn),(viewMatrix*vec4(wx,0.)).xyz,(viewMatrix*vec4(wy,0.)).xyz,ux,uy),pw); } normal=vn1; }',
    emissive: 'if(uNight>0.&&vR.z>.1){ float lp=lampPool(vS.y,vS.x,vR.y+1.2,.1)*smoothstep(.1,.5,vR.z); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*lp*34.*uNight; }' });
  return { road, side, wall, nat, u };
}
// shared terrain shading: aerial photo tint + close-range detail. Every layer is read only where it shows: `w` weighs the three sides of the rock, a side under 8 % is left out.
// The size of a pixel on the ground is taken once, before any branch: a read inside a branch could not know it and would flicker along the edges.
export const TERR = `
vec3 gTN;
vec3 triLod(sampler2D t,vec3 p,vec3 w,float l){ vec3 c=vec3(0.); if(w.x>0.) c+=textureLod(t,p.zy,l).rgb*w.x; if(w.y>0.) c+=textureLod(t,p.xz,l).rgb*w.y; if(w.z>0.) c+=textureLod(t,p.xy,l).rgb*w.z; return c; }
// How a layer is read, by the slant of the surface: 0 one read at the size of the pixel, 1 two reads along its long side, 2 the full slanted read of the card (up to 16 samples), only under the eye.
int gRd; bool gMaj;
vec3 rd(sampler2D t,vec2 u,vec2 a,vec2 b,float l){ if(gRd>1) return textureGrad(t,u,a,b).rgb; if(gRd<1) return textureLod(t,u,l).rgb; vec2 m=(gMaj?a:b)*.36; return .5*(textureLod(t,u+m,l).rgb+textureLod(t,u-m,l).rgb); }
vec3 triGrad(sampler2D t,vec3 p,vec3 w,vec3 a,vec3 b,float l){ vec3 c=vec3(0.); if(w.x>0.) c+=rd(t,p.zy,a.zy,b.zy,l)*w.x; if(w.y>0.) c+=rd(t,p.xz,a.xz,b.xz,l)*w.y; if(w.z>0.) c+=rd(t,p.xy,a.xy,b.xy,l)*w.z; return c; }
vec3 terr(vec3 n,vec3 dx,vec3 dy){ gTN=n; float cd=length(vViewPosition), steep=smoothstep(.80,.62,n.y), wet=1.-.3*uWet;
  // An aerial photograph has almost no pixels on a cliff: they stretch into streaks. Steep faces take its blurred colour, over rock laid on their three sides at two sizes.
  float la=dot(dx,dx),lb=dot(dy,dy),mj=max(la,lb),mn=min(la,lb); gMaj=la>lb; gRd=mj>mn*4.?cd<20.?2:1:0; float px=.5*log2(max(mn,mj*(gRd>0?.06:.25))+1e-12)+uMip; // width of a pixel, in powers of two of a metre
  vec2 ou=(vWPos.xz-uB.xy)*uB.zw; float ol=px+log2(uB.z*float(textureSize(tOrtho,0).x)); vec3 od; if(uLite>.5||steep>.3||ol<-1.||gRd<1) od=textureLod(tOrtho,ou,uLite>.5?ol+1.:mix(ol,max(ol,0.)+4.5,steep)).rgb; else { vec2 m=(gMaj?dx.xz:dy.xz)*uB.zw*.25; od=.5*(textureLod(tOrtho,ou+m,ol+4.5*steep).rgb+textureLod(tOrtho,ou-m,ol+4.5*steep).rgb); }
  vec3 w=pow(abs(n),vec3(5.)); w/=w.x+w.y+w.z; w=max(w-.08,0.); w/=w.x+w.y+w.z;
  if(uLite>.5){ if(steep>.02){ vec3 a=abs(n),q=vWPos*.021; float l=dot(textureLod(tRock,a.x>a.y&&a.x>a.z?q.zy:a.y>a.z?q.xz:q.xy,px+4.43).rgb,vec3(.333)); od=mix(od*.93,od*(.13+2.74*l),steep); } else od*=.93; return od*wet; }
  float near=smoothstep(260.,30.,cd), fw=1.-near*.82, dl=.14; vec3 nc=vec3(0.), g=vec3(0.), tx=vec3(0.,0.,1.), ty=tx, tz=tx;
  if(near>.004){ float mb=exp2(uMip); vec3 pr=vWPos*.13,pa=dx*(.13*mb),pb=dy*(.13*mb); vec2 np=vWPos.xz;
    vec4 nB=textureLod(tNz,np*.0015625,px-.32); float pt=smoothstep(.58,.70,nB.a)*.75, fk=(1.-steep)*(1.-pt); vec3 det=vec3(0.);
    if(fk>.004){ vec4 nA=textureLod(tNz,np*.0034375,px+.82); float green=smoothstep(-.03,.03,od.g-max(od.r,od.b)*.98), fl=smoothstep(.25,.6,nA.r*.7+green*.45); vec2 gu=np*.42,ga=dx.xz*(.42*mb),gb=dy.xz*(.42*mb); vec3 c=vec3(0.);
      if(fl<.99){ vec3 dr=rd(tDry,gu*.8,ga*.8,gb*.8,px+8.43); c+=mix(vec3(dot(dr,vec3(.333))),dr,.45)*vec3(.95,.92,.86)*(1.-fl); }
      if(fl>.01) c+=rd(tGrass,gu,ga,gb,px+8.75)*vec3(.80,.95,.62)*fl;
      det=c*fk*mix(1.,.62,smoothstep(.46,.62,nA.b));
      if(cd<120.&&w.y>0.){ ty=rd(tGrassN,gu,ga,gb,px+8.75)*2.-1.; ty.xy*=smoothstep(120.,50.,cd)*(1.-steep); } }
    float rw=1.-fk; if(rw>.004){ vec3 rk=triGrad(tRock,pr,w,pa,pb,px+7.06); if(cd<14.) rk*=mix(1.,.35+4.2*dot(triLod(tRock,pr*5.3+.4,w,px+9.46),vec3(.333)),smoothstep(14.,4.,cd)); /* finer grain close to the eye, where the picture is stretched */ det+=rk*mix(vec3(1.12,1.06,.98)*pt,vec3(1.05,1.,.93),steep); }
    float k=near*mix(.8,1.3,steep); ty.xy*=k;
    if(steep>.01){ if(w.x>0.){ tx=rd(tRockN,pr.zy,pa.zy,pb.zy,px+7.06)*2.-1.; tx.xy*=k; } if(w.z>0.){ tz=rd(tRockN,pr.xy,pa.xy,pb.xy,px+7.06)*2.-1.; tz.xy*=k; } if(w.y>0.){ vec3 r=rd(tRockN,pr.xz,pa.xz,pb.xz,px+7.06)*2.-1.; ty=mix(ty,vec3(r.xy*k,r.z),steep); } }
    dl=mix(dl,dot(det,vec3(.333))+.02,near); nc=det*mix(vec3(1.),od/(dot(od,vec3(.333))+.02),.45)*mix(.7,1.15,nB.r); nc=mix(vec3(dot(nc,vec3(.3,.5,.2))),nc,.62)*vec3(.95,1.02,.94); }
  vec3 fc=od*(.8425+.63*dl);
  if(steep>.004){ if(near<.98){ vec3 q=vWPos*.021; vec3 r1=triLod(tRock,q,w,px+4.43); float l1=dot(r1,vec3(.333)),l2=dot(triLod(tRock,vWPos*.0051+.37,w,px+2.39),vec3(.333)),kf=(1.-near)*steep*1.5; fc=mix(fc*.82,mix(od,vec3(dot(od,vec3(.333))),.25)*(.18+2.3*l1+1.5*l2)*.72*mix(vec3(1.),r1/(l1+.02),.4),steep);
      if(w.x>0.) tx.xy+=(textureLod(tRockN,q.zy,px+4.43).xy*2.-1.)*kf; if(w.z>0.) tz.xy+=(textureLod(tRockN,q.xy,px+4.43).xy*2.-1.)*kf; } else fc*=mix(1.,.82,steep); }
  if(w.x>0.) g+=vec3(tx.z*n.x,tx.y+n.y,tx.x+n.z)*w.x; if(w.y>0.) g+=vec3(ty.x+n.x,ty.z*n.y,ty.y+n.z)*w.y; if(w.z>0.) g+=vec3(tz.x+n.x,tz.y+n.y,tz.z*n.z)*w.z; gTN=normalize(g);
  return mix(fc,nc,1.-fw)*wet; }`;

// ---------------------------------------------------------------- meshes
export async function buildRoad(R, mats) {
  const grp = new THREE.Group(), M = R.M, CH = 120; const chunks = [];
  const mk = (n, fill, idx, mat, nm, o = {}) => { const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), aR = new Float32Array(n * 4); let c = 0; const push = (x, y, z, nx, ny, nz, u, v, a, b, d, e) => { pos[c * 3] = x; pos[c * 3 + 1] = y; pos[c * 3 + 2] = z; nor[c * 3] = nx; nor[c * 3 + 1] = ny; nor[c * 3 + 2] = nz; uv[c * 2] = u; uv[c * 2 + 1] = v; aR[c * 4] = a; aR[c * 4 + 1] = b; aR[c * 4 + 2] = d; aR[c * 4 + 3] = e; return c++; };
    fill(push); if (!c) return null; const g = new THREE.BufferGeometry(); const cut = (a, k) => new THREE.BufferAttribute(a.slice(0, c * k), k); g.setAttribute('position', cut(pos, 3)); g.setAttribute('normal', cut(nor, 3)); g.setAttribute('uv', cut(uv, 2)); if (!o.noR) g.setAttribute('aR', cut(aR, 4)); g.setIndex(idx); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = nm; m.receiveShadow = true; m.castShadow = !!o.cast; m.matrixAutoUpdate = false; grp.add(m); return m; };
  const rw = (i) => R.k[i] * 10 + R.gp[i] * 100;
  for (let c0 = 0; c0 < M; c0 += CH) {
    await breath(); const n = Math.min(CH, M - c0); const N = 8;
    { const idx = []; mk((n + 1) * (N + 1), (P) => { for (let j = 0; j <= n; j++) { const i = R.i(c0 + j), rx = -R.tz[i], rz = R.tx[i], hw = R.w[i] / 2, a = R.i(i - 1), b = R.i(i + 1), sl = (R.y[b] - R.y[a]) / (2 * STEP), nl = Math.hypot(1, sl); for (let k = 0; k <= N; k++) { const l = lerp(-hw, hw, k / N); P(R.x[i] + rx * l, R.y[i], R.z[i] + rz * l, -R.tx[i] * sl / nl, 1 / nl, -R.tz[i] * sl / nl, l, (c0 + j) * STEP, R.urb[i], hw, R.tun[i], rw(i)); } } for (let j = 0; j < n; j++) for (let k = 0; k < N; k++) { const a = j * (N + 1) + k, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); } }, idx, mats.road, 'road'); }
    // kerb + pavement
    { const idx = []; mk((n + 1) * 2 * 8, (P) => { for (let sd = 0; sd < 2; sd++) { const sg = sd ? 1 : -1; let prev = -1; for (let j = 0; j <= n; j++) { const i = R.i(c0 + j), rx = -R.tz[i] * sg, rz = R.tx[i] * sg, hw = R.w[i] / 2, u = R.urb[i], t = R.tun[i], kh = t ? .14 : .13 * u, L = R.L[sd][i]; let b0 = -1; const pr = [[0, 0, 1], [.015, kh, 1], [.015, kh, 0], [.17, kh, 0], [.17, kh, 0], [L - hw + .05, kh + .01, 0]]; pr.forEach(([o, h, v], q) => { const l = hw + o; const id = P(R.x[i] + rx * l, R.y[i] + h, R.z[i] + rz * l, v ? -rx : 0, v ? 0 : 1, v ? -rz : 0, l * sg, (c0 + j) * STEP, u, hw, t, rw(i)); if (!q) b0 = id; });
          if (j) for (const q of [0, 2, 4]) { const a = prev + q, b = b0 + q; if (sd) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); } prev = b0; } } }, idx, mats.side, 'side'); }
    // retaining walls / parapets / tunnel tube
    { const idx = []; mk((n + 1) * 40, (P) => { for (let sd = 0; sd < 2; sd++) { const sg = sd ? 1 : -1; let pv = null; for (let j = 0; j <= n; j++) { const i = R.i(c0 + j), rx = -R.tz[i] * sg, rz = R.tx[i] * sg, hw = R.w[i] / 2, S = (c0 + j) * STEP, L = R.L[sd][i]; const v = (l, h, nx, ny, kind, vy = h) => P(R.x[i] + rx * l, R.y[i] + h, R.z[i] + rz * l, rx * nx, ny, rz * nx, S, vy, R.urb[i], hw, kind, 0); let cur = null;
          if (R.tun[i]) { const W = L; cur = { t: 'T', q: [[v(W, 0, -1, 0, 2), v(W, 3.4, -1, 0, 2)], [v(W, 3.4, -1, 0, 2), v(W - .5, 4.4, -.8, -.6, 2)], [v(W - .5, 4.4, -.8, -.6, 2), v(W - 1.7, 5.15, -.4, -.9, 2)], [v(W - 1.7, 5.15, -.4, -.9, 2), v(0, 5.45, 0, -1, 2)]] }; }
          else if (R.wallH[sd][i] > 0) { const H = R.wallH[sd][i], bt = L + H * .07; cur = { t: 'W', q: [[v(L, 0, -1, .07, 0), v(bt, H, -1, .07, 0)], [v(bt - .04, H, 0, 1, 1), v(bt + .5, H, 0, 1, 1)]] }; }
          else if (R.drop[sd][i]) { let mn = 0; for (let o = 0; o < 6; o++) mn = Math.min(mn, R.st(i, sd, o)[1]); const stone = R.y[i] < 215 && R.urb[i] < .5; const D = Math.min(mn, -.6) - .5; cur = { t: stone ? 'P' : 'D', q: stone ? [[v(L, 0, -1, 0, 1), v(L, .78, -1, 0, 1)], [v(L, .78, 0, 1, 1), v(L + .34, .78, 0, 1, 1)], [v(L + .34, .78, 1, 0, 0, 3), v(L + .34, D, 1, 0, 0, D)]] : [[v(L, .02, 0, 1, 1), v(L + .34, .02, 0, 1, 1)], [v(L + .34, .02, 1, 0, 0, 3), v(L + .34, D, 1, 0, 0, D)]] }; }
          if (cur && pv && cur.t === pv.t) cur.q.forEach((q, k) => { const p = pv.q[k]; if (sd) idx.push(p[0], q[0], p[1], p[1], q[0], q[1]); else idx.push(p[0], p[1], q[0], p[1], q[1], q[0]); }); pv = cur; } } }, idx, mats.wall, 'wall', { cast: true }); }
    // natural verge out to the terrain mesh
    { const idx = []; mk((n + 1) * 2 * 9, (P) => { for (let sd = 0; sd < 2; sd++) { const sg = sd ? 1 : -1; let pv = -1; for (let j = 0; j <= n; j++) { const i = R.i(c0 + j); if (R.tun[i]) { pv = -1; continue; } const rx = -R.tz[i] * sg, rz = R.tx[i] * sg, L = R.L[sd][i], H = R.wallH[sd][i], D = R.drop[sd][i], pv0 = R.pave ? R.pave[sd][i] : 0; let b0 = -1; const st = L + (H ? H * .07 + .3 : D ? .33 : 0); for (let o = 0; o < OFF; o++) { let [l, h] = R.st(i, sd, o); l = Math.max(l, st + o * .02); if (o === 0) { l = st; h = H ? H - .02 : D ? h : .12 * R.urb[i]; } else if (H && o < 4) h = Math.max(h, H - .02); if (o === OFF - 1) h -= .15; const id = P(R.x[i] + rx * l, R.y[i] + h, R.z[i] + rz * l, 0, 1, 0, l * sg, (c0 + j) * STEP, pv0, R.w[i] / 2, R.urb[i], R.front ? R.front[sd][i] : 0); if (!o) b0 = id; }
          if (pv >= 0) for (let q = 0; q < OFF - 1; q++) { const a = pv + q, b = b0 + q; if (sd) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); } pv = b0; } } }, idx, mats.nat, 'nat'); }
  }
  void chunks; buildRails(R, grp); buildPortals(R, grp, mats); return grp;
}
function railTex() { // balustrade: alpha tested bars
  const c = Object.assign(document.createElement('canvas'), { width: 256, height: 128 }), x = c.getContext('2d'); x.clearRect(0, 0, 256, 128); x.fillStyle = '#fff'; x.fillRect(0, 2, 256, 12); x.fillRect(0, 104, 256, 8); x.fillRect(0, 28, 256, 5); for (let i = 0; i < 16; i++) x.fillRect(4 + i * 16, 14, 5, 92); x.fillRect(0, 0, 13, 128); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t; }
function buildRails(R, grp) {
  const M = R.M, bal = { p: [], n: [], u: [], i: [] }, beam = { p: [], n: [], u: [], i: [] }, posts = []; const WP = [[0, .42, 0], [.05, .47, .5], [.05, .53, -.5], [0, .575, 0], [.05, .62, .5], [.05, .68, -.5], [0, .73, 0]];
  const flush = (o, mat, name) => { if (!o.i.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); g.setIndex(o.i); const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; m.name = name; grp.add(m); o.p = []; o.n = []; o.u = []; o.i = []; };
  const mb = new THREE.MeshStandardMaterial({ map: railTex(), alphaTest: .4, side: THREE.DoubleSide, roughness: .45, metalness: .3, color: 0xc9cccc }), ms = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: .42, metalness: .85, side: THREE.DoubleSide });
  for (let c0 = 0; c0 < M; c0 += 240) { for (let sd = 0; sd < 2; sd++) { const sg = sd ? 1 : -1; let pb = -1, pw = -1; for (let j = 0; j <= Math.min(240, M - c0); j++) { const i = R.i(c0 + j), rx = -R.tz[i] * sg, rz = R.tx[i] * sg, L = R.L[sd][i]; if (!R.drop[sd][i] || (R.y[i] < 215 && R.urb[i] < .5)) { pb = pw = -1; continue; } const x = R.x[i], y = R.y[i], z = R.z[i];
        if (R.urb[i] >= .5) { pw = -1; const b = bal.p.length / 3, l = L + .12; bal.p.push(x + rx * l, y + .02, z + rz * l, x + rx * l, y + 1.07, z + rz * l); bal.n.push(-rx, 0, -rz, -rx, 0, -rz); bal.u.push((c0 + j) * STEP / 2, 0, (c0 + j) * STEP / 2, 1); if (pb >= 0) bal.i.push(pb, b, pb + 1, pb + 1, b, b + 1); pb = b; }
        else { pb = -1; const b = beam.p.length / 3; for (const [o, h, nn] of WP) { const l = L - .02 - o; beam.p.push(x + rx * l, y + h, z + rz * l); const q = Math.hypot(1, nn); beam.n.push(-rx / q, nn / q, -rz / q); beam.u.push(0, 0); } if (pw >= 0) for (let k = 0; k < WP.length - 1; k++) beam.i.push(pw + k, b + k, pw + k + 1, pw + k + 1, b + k, b + k + 1); pw = b; if (j % 2 === 0) posts.push([x + rx * (L + .06), y + .36, z + rz * (L + .06), Math.atan2(rx, rz)]); } } } flush(bal, mb, 'bal'); flush(beam, ms, 'beam'); }
  if (posts.length) { const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.1, .72, .12), ms, posts.length), m = new THREE.Matrix4(); posts.forEach((p, k) => { m.makeRotationY(p[3]); m.setPosition(p[0], p[1], p[2]); im.setMatrixAt(k, m); }); im.name = 'posts'; im.frustumCulled = false; grp.add(im); }
}
function buildPortals(R, grp, mats) {
  for (const [a, b] of R.meta.tunnels) for (const [i0, dir] of [[a, -1], [b, 1]]) { const i = R.i(i0), W = R.L[0][i], sh = new THREE.Shape(); const X = W + 9, H = 10.5; sh.moveTo(-X, -4); sh.lineTo(X, -4); sh.lineTo(X, H); sh.lineTo(-X, H); const h = new THREE.Path(); h.moveTo(-W, -.02); h.lineTo(-W, 3.4); h.lineTo(-W + .5, 4.4); h.lineTo(-W + 1.7, 5.15); h.lineTo(0, 5.45); h.lineTo(W - 1.7, 5.15); h.lineTo(W - .5, 4.4); h.lineTo(W, 3.4); h.lineTo(W, -.02); sh.holes.push(h); const g = new THREE.ExtrudeGeometry(sh, { depth: 1.1, bevelEnabled: false }); const n = g.attributes.position.count, ar = new Float32Array(n * 4); for (let k = 0; k < n; k++) { ar[k * 4] = 1; ar[k * 4 + 1] = W; ar[k * 4 + 2] = 1; } g.setAttribute('aR', new THREE.BufferAttribute(ar, 4)); const m = new THREE.Mesh(g, mats.wall); m.position.set(R.x[i], R.y[i], R.z[i]); m.rotation.y = Math.atan2(R.tx[i] * dir, R.tz[i] * dir); m.position.x += R.tx[i] * dir * -.3; m.position.z += R.tz[i] * dir * -.3; m.castShadow = m.receiveShadow = true; m.name = 'portal'; grp.add(m); }
}
void Q; void G; void rng;
