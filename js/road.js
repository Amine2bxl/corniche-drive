// Road network data (real Monaco / Eze / La Turbie loop), surface meshes, walls, rails, tunnels, projection helpers.
import { THREE, G, TX, Q, patch, clamp, lerp, smooth, rng } from './core.js';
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
  /** Surface height at lateral offset. */
  hAt(p) { const a = Math.abs(p.lat) - p.w / 2; if (a <= 0) return p.y; const kerb = p.tun ? .14 : .13 * p.urb, sd = p.lat < 0 ? 0 : 1; if (a < 1.65) return p.y + kerb * smooth(0, .12, a); for (let o = 1; o < 9; o++) { const u = this.st(p.i, sd, o - 1), v = this.st(p.i, sd, o), l = Math.abs(p.lat); if (l < v[0]) return p.y + clamp(lerp(u[1], v[1], clamp((l - u[0]) / (v[0] - u[0]), 0, 1)), -2, 2); } return p.y; }
  pos(s, lat, v = new THREE.Vector3()) { const q = s / STEP, b = this.i(Math.floor(q)), f = q - Math.floor(q), c = this.i(b + 1), tx = lerp(this.tx[b], this.tx[c], f), tz = lerp(this.tz[b], this.tz[c], f); return v.set(lerp(this.x[b], this.x[c], f) - tz * lat, this.yAt(b, f), lerp(this.z[b], this.z[c], f) + tx * lat); }
  /** Tunnel centre line around index i0 for the terrain cut-out: xyz + half width (0 = open air). Returns the number of covered points. */
  tunnelPath(i0, d, out) { let n = 0; for (let j = 0; j < out.length; j++) { const i = this.i(i0 + (j - 5) * 5 * d), t = this.tun[i] || this.tun[this.i(i - 2)] || this.tun[this.i(i + 2)]; if (t) n++; out[j].set(this.x[i], this.y[i], this.z[i], t ? this.w[i] / 2 + 1.1 : 0); } return n; }
  place(i) { const x = this.x[i], y = this.y[i], z = this.z[i]; if (this.tun[i]) return 'Tunnel'; if (this.gp[i]) return 'Monte-Carlo · Circuit'; if (x > 1500 && y < 130) return 'Monaco'; if (x > 1200 && y >= 130) return y > 330 ? 'Grande Corniche' : 'Beausoleil'; if (x < -1900) return 'Èze'; if (y > 400 && x > 300) return 'La Turbie'; if (y > 250) return 'Grande Corniche'; if (y > 80) return 'Moyenne Corniche'; return 'Basse Corniche'; }
}

// ---------------------------------------------------------------- materials
export const LIGHTPOOL = `
float lampPool(float s, float lat, float hw, float y){ float t=0.; float b=floor(s/${LAMP}.+.5); for(int i=-1;i<=1;i++){ float n=b+float(i); float sd=mod(n,2.)<.5?-1.:1.; vec3 d=vec3(lat-sd*(hw-.6),3.75-y,s-n*${LAMP}.); float q=dot(d,d); t+=max(d.y,.25)/(q*sqrt(q)); } return t; }
float tunPool(float s, float lat, float y){ float d1=mod(s,8.)-4.; vec2 p=vec2(abs(lat)-2.4,4.6-y); float q=dot(p,p)+d1*d1; return max(p.y,.4)/(q*sqrt(q))*5.+.035; }`;
const RV = 'attribute vec4 aR; varying vec4 vR; varying vec2 vS;', RVV = 'vR=aR; vS=uv;';
const nmap = (tex, uv, k) => `{ vec3 mt=texture2D(${tex},${uv}).xyz*2.-1.; mt.xy*=${k}; vec3 T=normalize(cross(vec3(0.,1.,0.),vec3(-uDirFix,0.,0.))); }`; void nmap;

export function roadMaterials(ortho) {
  const u = { tA: { value: TX.asphalt_d }, tN: { value: TX.asphalt_n }, tR: { value: TX.asphalt_r }, tStone: { value: TX.stone_d }, tStoneN: { value: TX.stone_n }, tConc: { value: TX.wall_d }, tConcN: { value: TX.wall_n }, tRock: { value: TX.rock_d }, tRockN: { value: TX.rock_n }, tGrass: { value: TX.grass_d }, tGrassN: { value: TX.grass_n }, tDry: { value: TX.dry_d }, tDryN: { value: TX.dry_n }, tOrtho: { value: ortho }, uB: { value: new THREE.Vector4() } };
  const HD = `varying vec4 vR; varying vec2 vS; uniform sampler2D tA,tN,tR,tStone,tStoneN,tConc,tConcN,tRock,tRockN,tGrass,tGrassN,tDry,tDryN,tOrtho; uniform vec4 uB; ${LIGHTPOOL}
    vec3 perturb(vec3 n, vec3 t, vec3 p, vec2 uv){ vec3 q0=dFdx(p),q1=dFdy(p); vec2 s0=dFdx(uv),s1=dFdy(uv); vec3 q1p=cross(q1,n),q0p=cross(n,q0); vec3 T=q1p*s0.x+q0p*s1.x,B=q1p*s0.y+q0p*s1.y; float d=max(dot(T,T),dot(B,B)); float sc=d==0.?0.:inversesqrt(d); return normalize(T*(t.x*sc)+B*(t.y*sc)+n*t.z); }`;
  // vR = (urban, half width, tunnel, curvature*10 + gp*100)
  const road = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), { key: 'road', uniforms: u, vhead: RV, vend: RVV, head: HD,
    color: `float lat=vS.x,s=vS.y,hw=vR.y,urb=vR.x; float al=abs(lat); vec2 auv=vec2(lat,s)*.36; float cd=length(vViewPosition); vec3 a1=texture2D(tA,auv).rgb; vec3 a2=texture2D(tA,auv*.27+.37).rgb; float m1=fbm(vec2(lat*.22,s*.035)), m2=vn(vec2(lat*.9+4.,s*.11));
      vec3 as=mix(a1,a2,smoothstep(8.,60.,cd)*.6+.12)*mix(.50,.74,m1); as=mix(vec3(dot(as,vec3(.333))),as,.45)*vec3(1.42,1.38,1.30); as*=mix(1.,.86,smoothstep(.55,.0,abs(al-hw*.5-.0)-.55)*.0+smoothstep(.45,.1,abs(abs(al-hw*.48)-.78)));
      float pat=step(.80,h12(vec2(floor(s/11.),step(0.,lat)+floor(s/53.))))*step(.12,fract(s/11.))*smoothstep(.0,.03,al-.15)*step(al,hw-.5); as*=1.-.28*pat*(.7+.6*m2);
      float cr=vn(vec2(s*.55,lat*2.6)+fbm(vec2(lat,s)*1.3)*2.2); float crk=smoothstep(.009+.4*fwidth(cr),.0,abs(cr-.5))*smoothstep(.60,.72,m1); as*=1.-.30*crk*smoothstep(35.,8.,cd);
      float wear=smoothstep(.28,.62,fbm(vec2(lat*3.1,s*1.7)+9.)*.75+.25*a1.g*2.); float aa=fwidth(lat)*.8+.004, as2=fwidth(s)*.8+.004; float gp=step(50.,vR.w), kk=abs(vR.w-gp*100.)*.1;
      float line=smoothstep(aa,-aa,abs(lat)-.065); float dash=mix(step(fract(s/13.),.231),1.,smoothstep(.028,.034,kk)); dash=mix(dash,step(fract(s/4.5),.55),urb*(1.-smoothstep(.028,.034,kk))); float mk=line*dash;
      float el=smoothstep(aa,-aa,abs(al-(hw-.24))-.055); mk=max(mk,el*mix(1.,.0,urb*(1.-vR.z)*(1.-gp)));
      float zb=floor(s/182.); float zs=s-zb*182.-60.-60.*h12(vec2(zb,3.)); if(urb>.75&&vR.z<.5&&kk<.03){ float zc=step(abs(zs),1.75)*step(al,hw-.35)*smoothstep(-.02,.02,abs(fract(lat/1.0)-.5)-.25); mk=max(mk*step(1.9,abs(zs)),zc); mk=max(mk,step(abs(abs(zs)-3.6)-.0,.17)*step(0.,lat*sign(-zs))*step(al,hw-.4)); }
      mk*=mix(.35,.97,wear); vec3 pc=vec3(.62,.61,.57); 
      float gb=floor(s/474.); float gs=s-gb*474.-200.; if(gp>.5&&abs(gs)<4.&&vR.z<.5){ float gy=mod(gs+4.,8.); float sb=step(abs(al-hw*.5),.95)*step(abs(al-hw*.5)-.80,.0); sb=step(abs(abs(al-hw*.5)-.95),.06)*step(gy,2.6)+step(abs(gy-2.6),.06)*step(abs(al-hw*.5),.95); mk=max(mk,sb*.8*step(0.,-lat)); }
      diffuseColor.rgb=mix(as,pc,mk); float man=length(vec2(lat-hw*.42*sign(h12(vec2(floor(s/47.),1.))-.5),mod(s,47.)-23.)); if(urb>.4) { float mm=smoothstep(.32,.30,man); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05)*(1.+.6*step(.5,fract(man*18.))),mm); }
      float wetm=uWet*(1.-vR.z*.85); float pud=smoothstep(.50,.62,fbm(vec2(lat*.33+7.,s*.085))+.10*smoothstep(hw-1.4,hw,al))*wetm; diffuseColor.rgb*=1.-.45*wetm;`,
    rough: `roughnessFactor=clamp(texture2D(tR,auv).g*.55+.42,.45,1.); roughnessFactor=mix(roughnessFactor,.55,mk*.6); roughnessFactor=mix(roughnessFactor,.30,wetm*.8); roughnessFactor=mix(roughnessFactor,.035,pud);`,
    normal: `{ vec3 tn=texture2D(tN,auv).xyz*2.-1.; tn.xy*=mix(1.1,.12,pud)*mix(1.,.5,wetm)*smoothstep(70.,8.,cd); if(pud>.2){ vec2 rp=vWPos.xz*7.; vec2 rc=floor(rp); float rt=fract(uTime*1.3+h12(rc)*7.); vec2 rf=fract(rp)-.5; float rl=length(rf); tn.xy+=rf/max(rl,.01)*sin((rl-rt*.5)*46.)*.12*(1.-rt)*step(rl,rt*.5)*uWet; } normal=perturb(normal,normalize(tn),-vViewPosition,vec2(lat,s)); }`,
    emissive: `{ float lp=lampPool(s,lat,hw+1.2,0.)*urb*(1.-vR.z); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*lp*34.*uNight; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,lat,0.)*vR.z*2.6; }`,
    after: `reflectedLight.indirectDiffuse*=mix(1.,.10,vR.z); reflectedLight.indirectSpecular*=mix(1.,.05,vR.z); { vec2 cp=(vWPos-uCarPos).xz; vec2 cf=uCarDir.xz; vec2 q=vec2(dot(cp,vec2(cf.y,-cf.x)),dot(cp,cf)); vec2 d=max(abs(q)-vec2(.72,2.0),0.); float o=1.-smoothstep(0.,.85,length(d)); o*=step(abs(vWPos.y-uCarPos.y),1.5); reflectedLight.indirectDiffuse*=1.-.86*o; reflectedLight.indirectSpecular*=1.-.8*o; }` });
  const side = patch(new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, side: THREE.DoubleSide }), { key: 'side', uniforms: u, vhead: RV, vend: RVV, head: HD,
    color: `float lat=vS.x,s=vS.y,hw=vR.y,urb=vR.x,a=abs(lat)-hw; float gp=step(50.,vR.w), kk=abs(vR.w-gp*100.)*.1; vec3 cc=texture2D(tConc,vec2(lat,s)*.5).rgb; vec2 pv=vec2(a/.42,s/.62); pv.x+=0.; vec2 pf=abs(fract(pv+vec2(0.,mod(floor(pv.x),2.)*.5))-.5); float jt=smoothstep(.485,.497,max(pf.x,pf.y)); vec3 walk=mix(vec3(.30,.285,.265),cc,.5)*mix(.85,1.1,h12(floor(pv+vec2(0.,mod(floor(pv.x),2.)*.5))))*(1.-.4*jt); walk*=mix(.8,1.05,fbm(vec2(lat,s)*.4));
      vec3 kb=cc*1.05*(1.-.5*step(.97,fract(s/1.0))); if(gp>.5&&kk>.012){ kb=mix(vec3(.55,.03,.03),vec3(.72),step(.5,fract(s/2.4))); } 
      vec3 gr=texture2D(tDry,vWPos.xz*.33).rgb; gr=mix(vec3(dot(gr,vec3(.333))),gr,.35)*vec3(.98,.95,.90); float k=step(a,.17); diffuseColor.rgb=mix(gr,mix(walk,kb,k),smoothstep(.35,.6,urb+vR.z)); diffuseColor.rgb*=1.-.35*uWet*(1.-vR.z);`,
    rough: `roughnessFactor=mix(.92,.4,uWet*.7*(1.-vR.z));`,
    emissive: `{ float lp=lampPool(s,lat,hw+1.2,.1)*urb*(1.-vR.z); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*lp*34.*uNight+diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,lat,.1)*vR.z*2.6; }`,
    after: `reflectedLight.indirectDiffuse*=mix(1.,.10,vR.z); reflectedLight.indirectSpecular*=mix(1.,.05,vR.z);` });
  // walls: uv = (s, height), vR.x urban, vR.z kind (0 retaining, 1 parapet stone, 2 tunnel)
  const wall = patch(new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0, side: THREE.DoubleSide }), { key: 'wall', uniforms: u, vhead: RV, vend: RVV, head: HD,
    color: `float s=vS.x,y=vS.y,kind=vR.z; float big=smoothstep(.45,.55,vn(vec2(floor(s/64.),3.))+vR.x*.35); vec2 wuv=vec2(s,y)*.45; vec3 st=texture2D(tStone,wuv).rgb; float sl=dot(st,vec3(.333)); st=mix(vec3(sl),st,.5)*2.1+.11*smoothstep(.02,.12,sl); st*=vec3(1.06,.97,.82); vec3 rk=texture2D(tRock,vec2(s,y)*.2).rgb*1.25+.02; vec3 col=mix(rk*vec3(1.0,.97,.92),st*vec3(1.02,.96,.86),big); float st1=fbm(vec2(s*.5,y*.12)); col*=mix(.62,1.05,st1); col*=mix(.72,1.,smoothstep(.0,.7,y)); float cap=step(.5,kind)*step(kind,1.5); col=mix(col,st*vec3(1.05,1.,.92),cap); 
      if(kind>1.5){ vec3 cc=texture2D(tConc,vec2(s,y)*.25).rgb; float tl=step(y,2.3); vec2 t=vec2(s/.6,y/.3); vec2 f=abs(fract(t)-.5); float j=smoothstep(.47,.49,max(f.x,f.y)); vec3 tile=vec3(.55,.54,.50)*(1.-.35*j)*(.9+.15*h12(floor(t))); col=mix(cc*.55,tile,tl); col=mix(col,vec3(.50,.02,.02),step(abs(y-2.42),.07)); col*=.7+.3*fbm(vec2(s*.3,y)); }
      vec3 od=texture2D(tOrtho,(vWPos.xz-uB.xy)*uB.zw).rgb; diffuseColor.rgb=col; float ivy=smoothstep(.56,.66,fbm(vec2(s*.23,y*.35)+31.)+.10*y*.3)*(1.-step(1.5,kind))*(1.-cap); vec3 gl=texture2D(tGrass,vec2(s,y)*.8).rgb*vec3(.42,.62,.26); diffuseColor.rgb=mix(diffuseColor.rgb,gl,ivy*.85);`,
    rough: `roughnessFactor=kind>1.5&&y<2.3?.38:mix(.95,.6,uWet*.5);`,
    normal: `{ vec3 t1=texture2D(tStoneN,wuv).xyz*2.-1., t2=texture2D(tRockN,vec2(s,y)*.2).xyz*2.-1.; vec3 tn=kind>1.5?vec3(0.,0.,1.):mix(t2*vec3(1.5,1.5,1.),t1,big); normal=perturb(normal,normalize(tn),-vViewPosition,vec2(s,y)); }`,
    emissive: `if(kind>1.5){ float lt=step(abs(y-4.15),.10)*step(abs(mod(s,8.)-4.),.75); totalEmissiveRadiance+=vec3(1.,.82,.58)*14.*lt; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.80,.55)*tunPool(s,3.6,y)*2.6; } else { float lp=lampPool(s,vR.y+1.5,vR.y+1.2,clamp(y,0.,3.))*vR.x; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*min(lp,.12)*26.*uNight; }`,
    after: `if(kind>1.5){ reflectedLight.indirectDiffuse*=.08; reflectedLight.indirectSpecular*=.04; reflectedLight.directDiffuse*=.12; reflectedLight.directSpecular*=.1; }` });
  const nat = patch(new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0, side: THREE.DoubleSide }), { key: 'nat', uniforms: u, head: `${HD.replace('varying vec4 vR; varying vec2 vS;', '')}${TERR}`, color: 'vec3 gN=normalize(cross(dFdx(vWPos),dFdy(vWPos))); if(gN.y<0.) gN=-gN; diffuseColor.rgb=terr(gN);', rough: 'roughnessFactor=mix(.95,.7,uWet*.5);', normal: 'normal=normalize((viewMatrix*vec4(gTN,0.)).xyz);' });
  return { road, side, wall, nat, u };
}
// shared terrain shading: aerial photo tint + close-range detail
export const TERR = `
vec3 gTN;
vec3 terr(vec3 n){ float cd=length(vViewPosition); vec3 od=texture2D(tOrtho,(vWPos.xz-uB.xy)*uB.zw).rgb; float near=smoothstep(260.,30.,cd); float steep=smoothstep(.80,.62,n.y); vec3 w=pow(abs(n),vec3(5.)); w/=w.x+w.y+w.z;
  vec3 pr=vWPos*.13; vec3 rk=texture2D(tRock,pr.zy).rgb*w.x+texture2D(tRock,pr.xz).rgb*w.y+texture2D(tRock,pr.xy).rgb*w.z; vec3 rkF=texture2D(tRock,pr.xy*.17+pr.z*.17).rgb; vec2 gu=vWPos.xz*.42; vec3 gr=texture2D(tGrass,gu).rgb, dr=texture2D(tDry,gu*.8).rgb; dr=mix(vec3(dot(dr,vec3(.333))),dr,.45); float gm=fbm(vWPos.xz*.11); gr=gr*vec3(.80,.95,.62);
  float green=smoothstep(-.03,.03,od.g-max(od.r,od.b)*.98); vec3 flatc=mix(dr*vec3(.95,.92,.86),gr,smoothstep(.25,.6,gm*.7+green*.45)); vec3 det=mix(flatc,rk*vec3(1.05,1.,.93),steep); float dl=dot(det,vec3(.333))+.02; vec3 tint=od/(dot(od,vec3(.333))+.02);
  float cl=smoothstep(.46,.62,fbm(vWPos.xz*.23+4.)); det=mix(det,rk*vec3(1.12,1.06,.98),smoothstep(.58,.70,fbm(vWPos.xz*.07+40.))*.75); det*=mix(1.,.62,cl*(1.-steep)); vec3 nc=det*mix(vec3(1.),tint,.45)*mix(.7,1.15,fbm(vWPos.xz*.05)); nc=mix(vec3(dot(nc,vec3(.3,.5,.2))),nc,.62)*vec3(.95,1.02,.94); vec3 res; vec3 fc=od*mix(1.,.55+.9*dl/.25*.5,.35)*mix(1.,.85+.6*(dot(rkF,vec3(.333))-.2),steep); res=mix(fc,nc,near*.82)*(1.-.3*uWet);
  vec3 tx=texture2D(tRockN,pr.zy).xyz*2.-1.,tz=texture2D(tRockN,pr.xy).xyz*2.-1.; vec3 ty=mix(texture2D(tGrassN,gu).xyz,texture2D(tRockN,pr.xz).xyz,steep)*2.-1.; float k=near*mix(.8,1.3,steep); tx.xy*=k; ty.xy*=k; tz.xy*=k;
  vec3 a=vec3(tx.xy+n.zy,tx.z*n.x),b=vec3(ty.xy+n.xz,ty.z*n.y),c=vec3(tz.xy+n.xy,tz.z*n.z); gTN=normalize(a.zyx*w.x+b.xzy*w.y+c.xyz*w.z); return res; }`;

// ---------------------------------------------------------------- meshes
export function buildRoad(R, mats) {
  const grp = new THREE.Group(), M = R.M, CH = 120; const chunks = [];
  const mk = (n, fill, idx, mat, nm, o = {}) => { const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), aR = new Float32Array(n * 4); let c = 0; const push = (x, y, z, nx, ny, nz, u, v, a, b, d, e) => { pos[c * 3] = x; pos[c * 3 + 1] = y; pos[c * 3 + 2] = z; nor[c * 3] = nx; nor[c * 3 + 1] = ny; nor[c * 3 + 2] = nz; uv[c * 2] = u; uv[c * 2 + 1] = v; aR[c * 4] = a; aR[c * 4 + 1] = b; aR[c * 4 + 2] = d; aR[c * 4 + 3] = e; return c++; };
    fill(push); if (!c) return null; const g = new THREE.BufferGeometry(); const cut = (a, k) => new THREE.BufferAttribute(a.slice(0, c * k), k); g.setAttribute('position', cut(pos, 3)); g.setAttribute('normal', cut(nor, 3)); g.setAttribute('uv', cut(uv, 2)); if (!o.noR) g.setAttribute('aR', cut(aR, 4)); g.setIndex(idx); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = nm; m.receiveShadow = true; m.castShadow = !!o.cast; m.matrixAutoUpdate = false; grp.add(m); return m; };
  const rw = (i) => R.k[i] * 10 + R.gp[i] * 100;
  for (let c0 = 0; c0 < M; c0 += CH) {
    const n = Math.min(CH, M - c0); const N = 8;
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
    { const idx = []; mk((n + 1) * 2 * 9, (P) => { for (let sd = 0; sd < 2; sd++) { const sg = sd ? 1 : -1; let pv = -1; for (let j = 0; j <= n; j++) { const i = R.i(c0 + j); if (R.tun[i]) { pv = -1; continue; } const rx = -R.tz[i] * sg, rz = R.tx[i] * sg, L = R.L[sd][i], H = R.wallH[sd][i], D = R.drop[sd][i]; let b0 = -1; const st = L + (H ? H * .07 + .3 : D ? .33 : 0); for (let o = 0; o < OFF; o++) { let [l, h] = R.st(i, sd, o); l = Math.max(l, st + o * .02); if (o === 0) { l = st; h = H ? H - .02 : D ? h : .12 * R.urb[i]; } else if (H && o < 4) h = Math.max(h, H - .02); if (o === OFF - 1) h -= .15; const id = P(R.x[i] + rx * l, R.y[i] + h, R.z[i] + rz * l, 0, 1, 0, 0, 0, 0, 0, 0, 0); if (!o) b0 = id; }
          if (pv >= 0) for (let q = 0; q < OFF - 1; q++) { const a = pv + q, b = b0 + q; if (sd) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); } pv = b0; } } }, idx, mats.nat, 'nat', { noR: true }); }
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
