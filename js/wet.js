// Water on the car: beads and running drops on glass and paint, falling rain, and the wipers that clear the windscreen.
import { THREE, G, Q, clamp, lerp, smooth } from './core.js';
const V = THREE.Vector3, TAU = Math.PI * 2;

/** What the sky does. wet: water on the road, rain: strength of the rain, over: cloud cover, fog: density of the air against a clear day. */
export const WEATHER = {
  dry: { wet: 0, rain: 0, over: 0, fog: 1 }, cloud: { wet: 0, rain: 0, over: .66, fog: 1.7 }, fog: { wet: 0, rain: 0, over: .80, fog: 15 },
  rain: { wet: 1, rain: .55, over: .78, fog: 3.6 }, storm: { wet: 1, rain: 1, over: .92, fog: 6.5 },
};

/**
 * Drops, in metres on the surface. Each cell of a grid receives a drop, which spreads, shrinks and is replaced by the next one.
 * beads() and runs() return the tilt of the water surface (xy) and its coverage (z).
 */
export const WATER = `uniform float uRain,uRun,uFlow; uniform mat3 normalMatrix;
vec3 beads(vec2 p,float L,float age,float seed){ vec2 q=p/L; vec2 w=fwidth(q); float far=clamp(1.7-max(w.x,w.y)*2.6,0.,1.); if(far<=0.) return vec3(0.); vec2 c=floor(q); float h=h12(c+seed),h2=h12(c+seed+17.3),per=mix(4.,13.,h12(c+seed+41.7))/mix(.35,1.5,uRain),tt=uTime/per+h,ph=fract(tt)*per; if(ph>age) return vec3(0.);
  float n=mod(floor(tt),64.); vec2 j=(vec2(h12(c+n*1.7+seed),h12(c+n*2.3+9.+seed))-.5)*.5; float R=mix(.11,.40,h2*h2)*smoothstep(0.,.06,ph)*(1.-.4*ph/per)*smoothstep(0.,.25,uRain+.1); vec2 d=fract(q)-.5-j; d.y*=mix(1.,.62,abs(uFlow)); d.x*=1.+.25*sin(h*40.+d.y*9.); float r=length(d)/R; return r<1.?vec3(d/R,smoothstep(1.,.78,r)*far):vec3(0.); }
vec3 runs(vec2 p,float W,float age){ float w=fwidth(p.x)/W,far=clamp(1.5-w*5.,0.,1.); if(far<=0.) return vec3(0.); float c=floor(p.x/W),h=h12(vec2(c,3.1)),h2=h12(vec2(c,8.7)),L=mix(.30,.75,h2),y=(p.y-uRun*mix(.55,1.6,h))/L+h*7.,n=floor(y),k=h12(vec2(c,mod(n,97.)));
  if(k>uRain*.85||age<.5) return vec3(0.); float f=(fract(y)-.5)*L,x=(p.x/W-c-.5)*W-(sin(p.y*41.+h*40.)*.10+sin(p.y*17.+k*9.)*.16)*W; float R=mix(.0022,.0040,k/.85); vec2 d=vec2(x,f*.72)/R; float r=length(d); if(r<1.) return vec3(d,smoothstep(1.,.75,r)*far);
  float t=f*(uFlow<0.?1.:-1.)/(L*.5); if(t<0.) return vec3(0.); float ww=R*.50*(1.-t*.8),e=abs(x)/ww; float br=smoothstep(.25,.6,vn(vec2(p.y*230.,c))+.45*(1.-t)); return e<1.?vec3(x/ww*.8,0.,smoothstep(1.,.5,e)*br*(1.-t)*.8*far):vec3(0.); }
vec3 addw(vec3 a,vec3 b){ return a.z>b.z?a:b; }`;

/** Shape of each wiper set, in metres on the windscreen: pivot across the car and up the glass, start and end of the blade, resting and turning angles. Set out by eye from photographs, not from a drawing. */
const SET = {
  svj: { arms: [{ x: 0, s: .0, r0: .16, r1: .76, a: 21, b: 157 }], T: 1.25 }, // one long blade
  rs6: { arms: [{ x: .58, s: .015, r0: .07, r1: .64, a: 5, b: 88 }, { x: -.05, s: .0, r0: .06, r1: .56, a: 5, b: 92 }], T: 1.15 },
};
/** Section of a blade, across it and above the glass: lip, holder, spoiler. */
const SECTION = [[-.0012, .0006], [.0012, .0006], [.0016, .0060], [.0068, .0095], [.0090, .0175], [.0010, .0140], [-.0062, .0095], [-.0016, .0060]];

export class Wipers {
  constructor(car) {
    const m = (car.parts['glassF|glass'] || [])[0], S = this.S = SET[car.type]; this.u = car.mats.glass.userData.u; this.t = 0; this.t0 = -1e3; this.t1 = -2e3; this.run = 0; this.on = false; this.f = -1; this.car = car; if (!m || !S) return;
    // the windscreen as a plane and a smooth height above it
    m.updateMatrix(); const p = m.geometry.attributes.position, v = new V(), P = []; for (let i = 0; i < p.count; i++) P.push(v.fromBufferAttribute(p, i).applyMatrix4(m.matrix).clone()); const mid = P.filter((q) => Math.abs(q.x) < .12); let lo = mid[0], hi = mid[0]; for (const q of mid) { if (q.z > lo.z) lo = q; if (q.z < hi.z) hi = q; }
    this.O = new V(0, lo.y, lo.z); this.U = new V(0, hi.y - lo.y, hi.z - lo.z).normalize(); this.N = new V(0, -this.U.z, this.U.y); const F = (x, s) => [1, x * x, s, s * s, x * x * s, x ** 4], n = 6, A = Array.from({ length: n }, () => new Float64Array(n + 1)); // least squares
    for (const q of P) { if (Math.abs(q.x) > .76) continue; const d = q.clone().sub(this.O), f = F(q.x, d.dot(this.U)), h = d.dot(this.N); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += f[i] * f[j]; A[i][n] += f[i] * h; } }
    for (let i = 0; i < n; i++) { let b = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[b][i])) b = j; [A[i], A[b]] = [A[b], A[i]]; for (let j = 0; j < n; j++) if (j !== i) { const k = A[j][i] / A[i][i]; for (let c = i; c <= n; c++) A[j][c] -= k * A[i][c]; } }
    const K = A.map((r, i) => r[n] / r[i]); this.h = (x, s) => { const f = F(x, s); let y = 0; for (let i = 0; i < n; i++) y += K[i] * f[i]; return y + .0015; };
    this.u.uOrg.value.copy(m.position).sub(this.O); this.u.uSl.value.copy(this.U); this.u.uPane.value = 1; S.arms.forEach((a, i) => { this.u.uWp.value[i].set(a.x, a.s, a.r0, a.r1); this.u.uWa.value[i].set(a.a * TAU / 360, a.b * TAU / 360); });
    // blade and arm: a skin whose points follow the glass at every angle
    this.B = 16; this.A = 9; const c = SECTION.length, per = (this.B + 1) * c + (this.A + 1) * 4, ix = []; this.pos = new Float32Array(per * 3 * S.arms.length); this.per = per; S.arms.forEach((_, k) => { const tube = (o, rows, w) => { for (let i = 0; i < rows; i++) for (let j = 0; j < w; j++) { const a = o + i * w + j, b = o + i * w + (j + 1) % w; ix.push(a, a + w, b, b, a + w, b + w); } for (const e of [o, o + rows * w]) for (let j = 1; j < w - 1; j++) ix.push(e, e + j, e + j + 1); }; tube(k * per, this.B, c); tube(k * per + (this.B + 1) * c, this.A, 4); });
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix); this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: .52, metalness: 0, flatShading: true, side: THREE.DoubleSide, envMapIntensity: .8 })); this.mesh.name = 'wipers'; this.mesh.frustumCulled = false; car.body.add(this.mesh); this.pose(0);
  }
  /** f: 0 at rest, 1 at the far end. */
  pose(f) {
    if (Math.abs(f - this.f) < 1e-5) return; const dir = Math.sign(f - this.f) || 1; this.f = f; const S = this.S, X = this.pos, O = this.O, U = this.U, N = this.N, put = (o, x, s, h) => { X[o] = x; X[o + 1] = O.y + U.y * s + N.y * h; X[o + 2] = O.z + U.z * s + N.z * h; };
    S.arms.forEach((a, k) => {
      const t = lerp(a.a, a.b, f) * TAU / 360, cx = -Math.cos(t), cs = Math.sin(t), ex = cs, es = -cx; let o = k * this.per * 3; // along the blade, then across it
      for (let i = 0; i <= this.B; i++) { const q = i / this.B, r = lerp(a.r0, a.r1, q), x = a.x + cx * r, s = a.s + cs * r, h = this.h(x, s), end = i === 0 || i === this.B ? .55 : 1; for (const [e, y] of SECTION) { const l = e * end - dir * .002 * (y < .003 ? 1 : 0) * (this.moving ? 1 : 0); put(o, x + ex * l, s + es * l, h + y * (y > .01 ? end : 1)); o += 3; } }
      const r1 = lerp(a.r0, a.r1, .52); for (let i = 0; i <= this.A; i++) { const q = i / this.A, r = q * r1, x = a.x + cx * r, s = a.s + cs * r, up = lerp(.030, .019, q) + .010 * Math.sin(q * Math.PI), w = lerp(.0115, .0048, q), base = this.h(clamp(x, -.75, .75), Math.max(s, .02)); for (const [e, y] of [[-w, 0], [w, 0], [w * .8, .007], [-w * .8, .007]]) { put(o, x + ex * e, s + es * e, base + up + y); o += 3; } }
    }); this.g.attributes.position.needsUpdate = true; this.g.computeVertexNormals();
  }
  /** Returns true when a blade turns round, for the sound. */
  update(dt, on, kmh) {
    const rain = G.uRain.value, u = this.u, up = smooth(35, 130, kmh); this.run += dt * lerp(-.035, .85, up) * (rain > .01 ? 1 : 0); G.uRun.value = this.run % 1000; G.uFlow.value = lerp(-.25, 1, up); if (!this.pos) return false; this.t += dt;
    const T = this.S.T * (rain > .8 ? .78 : 1), gap = rain > .8 ? 0 : lerp(2.2, .35, clamp(kmh / 130, 0, 1)), e = this.t - this.t0; let turn = false; if (e > (this.T || T) + gap && on) { this.t1 = this.t0; this.t0 = this.t; this.T = T; turn = true; }
    const q = clamp((this.t - this.t0) / (this.T || T), 0, 1); this.moving = q < 1; if (this.half !== q > .5 && this.moving) { this.half = q > .5; if (this.half) turn = true; } this.pose(.5 - .5 * Math.cos(q * TAU)); u.uWt.value.set(Math.min(60, this.t - this.t0), Math.min(120, this.t - this.t1), this.T || T, this.S.arms.length); return turn;
  }
}

/** Falling rain around the camera: each drop is a thin quad as long as its path during the exposure, lit by the sky and by the headlights, absent from the cabin. Splashes on the ground around the car. */
export class Rain {
  constructor() {
    const n = Q.id === 'low' ? 2600 : 7000, m = Q.id === 'low' ? 160 : 420, quad = (N) => { const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(N * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('r', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = N; return g; };
    this.n = n; this.m = m; this.u = { uCam: G.uCam, uTime: G.uTime, uCarInv: G.uCarInv, uCarPos: G.uCarPos, uCarDir: G.uCarDir, uHead: G.uHead, uRain: G.uRain, uVel: { value: new V() }, uSky: { value: new THREE.Color(.5, .5, .5) }, uPx: { value: 1 / 540 }, uRoof: { value: 1.2 }, uUp: { value: new V(0, 1, 0) } };
    const head = 'attribute vec4 r; uniform vec3 uCam,uVel,uCarPos,uCarDir,uSky,uUp; uniform mat4 uCarInv; uniform float uTime,uPx,uHead,uRain,uRoof; varying float a; varying vec2 q; varying vec3 c; vec3 lit(vec3 w){ vec3 d=w-uCarPos-vec3(0.,.6,0.); float l=length(d),k=dot(d/l,uCarDir); return uSky+vec3(1.,.95,.86)*uHead*smoothstep(.86,.97,k)*smoothstep(1.5,3.,l)*26./(l*l+8.); }';
    const mat = (vs, fs) => new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: head + vs, fragmentShader: 'varying float a; varying vec2 q; varying vec3 c; ' + fs });
    this.fall = new THREE.Mesh(quad(n), mat(`void main(){ vec3 B=vec3(30.,14.,30.),v=vec3(1.1,-8.6,.5)*(.85+.3*r.w)+vec3(sin(uTime*.7+r.x*6.)*.5,0.,0.); vec3 p=r.xyz*B+vec3(1.1,-8.6,.5)*uTime*(1.+.0*r.w); vec3 w=mod(p-uCam+vec3(0.,4.,0.),B)-B*.5-vec3(0.,4.,0.)+vec3(0.,4.,0.)+uCam; vec3 t=w-(v-uVel)*.030; q=position.xy; vec3 l=(uCarInv*vec4(w,1.)).xyz,l2=(uCarInv*vec4(t,1.)).xyz;
      vec4 A=projectionMatrix*viewMatrix*vec4(w,1.),E=projectionMatrix*viewMatrix*vec4(t,1.); float d=min(A.w,E.w); bool in1=abs(l.x)<1.&&l.y<uRoof&&abs(l.z)<2.3,in2=abs(l2.x)<1.&&l2.y<uRoof&&abs(l2.z)<2.3; if(d<.35||in1||in2){ gl_Position=vec4(2.,2.,2.,1.); a=0.; c=vec3(0.); return; }
      vec2 s=E.xy/E.w-A.xy/A.w; float asp=projectionMatrix[1][1]/projectionMatrix[0][0]; vec2 dir=normalize(vec2(s.x*asp,s.y)+1e-5),nn=vec2(-dir.y/asp,dir.x); vec4 P=position.y<.5?A:E; float wd=projectionMatrix[1][1]*mix(.0013,.0030,r.w*r.w)/P.w,mn=uPx*1.1; a=min(1.,wd/mn)*smoothstep(15.,6.,length(w-uCam))*smoothstep(.35,1.4,d)*step(r.w*.999,.25+uRain); P.xy+=nn*position.x*max(wd,mn)*P.w; c=lit(w); gl_Position=P; }`,
    'void main(){ float e=(1.-q.x*q.x)*smoothstep(0.,.15,q.y)*smoothstep(1.,.6,q.y); gl_FragColor=vec4(c*1.25,min(1.,a*e*1.15)); }'));
    this.splash = new THREE.Mesh(quad(m), mat(`void main(){ float T=mix(.16,.30,r.w),k=uTime/T+r.z*9.,n=floor(k),f=k-n; vec2 h=fract(sin(vec2(n*12.99+r.x*78.2,n*39.3+r.y*47.1))*43758.5453); vec2 z=(h-.5)*17.; vec3 w=uCarPos+vec3(z.x,0.,z.y); vec2 o=w.xz-uCam.xz; w.y=uCarPos.y-(uUp.x*z.x+uUp.z*z.y)/uUp.y+.004; vec3 l=(uCarInv*vec4(w,1.)).xyz; q=position.xy; float s=mix(.012,.045,r.w)*(.4+f); vec3 R=normalize(vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])); w+=R*position.x*s+vec3(0.,1.,0.)*position.y*s*1.5*sin(f*3.14159);
      a=(1.-f)*smoothstep(11.,4.,length(o))*step(h.x*.0+r.x,.2+uRain)*((abs(l.x)<1.05&&abs(l.z)<2.45)?0.:1.); c=lit(w); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
    'void main(){ float e=smoothstep(.22,.0,abs(q.y-q.x*q.x*.85)); gl_FragColor=vec4(c,a*e*.6); }'));
    for (const o of [this.fall, this.splash]) { o.frustumCulled = false; o.renderOrder = 7; o.visible = false; }
  }
  update(on, vel, sky, px, roof, up) { this.fall.visible = this.splash.visible = on; if (!on) return; const u = this.u; u.uVel.value.copy(vel); u.uSky.value.setRGB(...sky); u.uPx.value = px; u.uRoof.value = roof; u.uUp.value.copy(up); }
}
