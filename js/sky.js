// Sky presets: HDR panorama dome, sun light, image based lighting, fog.
import { THREE, G, loadTex, Q, lerp, smooth } from './core.js';
import { WEATHER } from './wet.js';
// exp: exposure, key: brightness the eye aims at, sun: intensity multiplier, env: IBL intensity, fog: extinction
export const TIMES = {
  day:    { n: 'Midi', el: 47.9, az: 214.26, sun: [1, .955, .88], si: 5.0, env: 1.7, sky: .85, fog: .000055, fc: [.46, .60, .80], exp: .80, key: .24, night: 0, clock: '13:20' },
  gold:   { n: 'Golden hour', el: 14, az: 236, sun: [1, .66, .36], si: 10.5, env: .72, sky: .85, fog: .000075, fc: [.80, .60, .46], exp: .74, key: .17, night: .05, clock: '19:42' },
  sunset: { n: 'Coucher', el: 4.6, az: 216.0, sun: [1, .36, .13], si: 3.0, env: 1.1, sky: .95, fog: .00010, fc: [.62, .36, .30], exp: .9, key: .14, night: .35, clock: '20:36' },
  dusk:   { n: 'Crépuscule', el: 15.6, az: 218, sun: [.55, .62, 1], si: .22, env: .5, sky: .42, fog: .00009, fc: [.12, .13, .22], exp: 1.35, key: .12, night: .8, clock: '21:14' },
  night:  { n: 'Nuit', el: 38, az: 190, sun: [.55, .68, 1], si: .16, env: .035, sky: .022, fog: .00006, fc: [.0045, .006, .012], exp: 2.0, key: .062, night: 1, clock: '23:47' },
};
/** One day, in the order the hours pass. Mornings reuse the evening skies turned half a circle, so the sun rises opposite to where it sets. */
export const DAY = [['day', 0, 800], ['gold', 0, 1182], ['sunset', 0, 1236], ['dusk', 0, 1274], ['night', 0, 1427], ['dusk', .5, 1788], ['sunset', .5, 1836], ['gold', .5, 1900]];
const mins = (c) => { const [h, m] = c.split(':'); return h * 60 + +m; }, clock = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${m / 60 | 0}`.padStart(2, '0') + ':' + `${m % 60}`.padStart(2, '0'); };
/** Sky between two presets: every quantity slides, the clock too. rot: half turns of each panorama, in turns. */
export function between(a, b, k, ra = 0, rb = 0, ca = mins(TIMES[a].clock), cb = ca) { const A = TIMES[a], B = TIMES[b], o = { n: k < .5 ? A.n : B.n, clock: clock(lerp(ca, cb, k)) }; for (const f of ['el', 'si', 'env', 'sky', 'exp', 'key', 'night']) o[f] = lerp(A[f], B[f], k); for (const f of ['fog']) o[f] = Math.exp(lerp(Math.log(A[f]), Math.log(B[f]), k)); for (const f of ['sun', 'fc']) o[f] = A[f].map((x, i) => lerp(x, B[f][i], k)); let za = A.az + ra * 360, zb = B.az + rb * 360; while (zb - za > 180) zb -= 360; while (zb - za < -180) zb += 360; o.az = lerp(za, zb, k); return o; }
export class Sky {
  constructor() {
    this.tex = {}; this.mist = 0; /* haze that hides the distance, 0 to 1. Monaco comes out of it when it arrives after the garage */ this.u = { tS: { value: null }, tS2: { value: null }, uK: { value: 1 }, uRot: { value: new THREE.Vector2() }, uMix: { value: 0 }, uWind: { value: 1 }, uFC: { value: new THREE.Color() }, uSun: G.uSunDir, uSC: { value: new THREE.Color() }, uDisc: { value: 1 }, uStars: { value: 0 }, uTime: G.uTime, uOver: { value: 0 } };
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 d; void main(){ d=(modelMatrix*vec4(position,0.)).xyz; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*d,1.); gl_Position=p.xyww;\n#ifdef USE_REVERSED_DEPTH_BUFFER\n gl_Position.z=0.;\n#endif\n }',
      fragmentShader: `varying vec3 d; uniform sampler2D tS,tS2; uniform vec2 uRot; uniform float uK,uMix,uWind,uDisc,uStars,uTime,uOver; uniform vec3 uFC,uSun,uSC; float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        // The panorama drifts with the wind: two copies slide and take over from each other, still at the horizon and around the sun.
        vec3 pano(sampler2D t,vec2 uv,vec2 gx,vec2 gy,float w){ if(w<=0.) { vec3 c=textureGrad(t,uv,gx,gy).rgb; return c*c; } float p=uTime/170.; vec2 f=fract(vec2(p,p+.5)); vec3 a=textureGrad(t,uv+vec2((f.x-.5)*w,0.),gx,gy).rgb,b=textureGrad(t,uv+vec2((f.y-.5)*w,0.),gx,gy).rgb; return mix(a*a,b*b,abs(f.x*2.-1.)); }
        void main(){ vec3 v=normalize(d); float u=atan(v.z,v.x)/6.2831853+.5; float e=asin(clamp(v.y,-1.,1.))/3.14159265; float t=clamp((.5-e)/.53,0.,.985); vec2 uv=vec2(u,1.-t); vec2 gx=dFdx(uv),gy=dFdy(uv); gx.x=abs(gx.x)>.5?0.:gx.x; gy.x=abs(gy.x)>.5?0.:gy.x; float wd=uWind*.028*smoothstep(.06,.30,v.y)*(1.-smoothstep(.86,.985,dot(v,uSun))); vec3 c=vec3(0.); if(uMix<1.) c+=(1.-uMix)*pano(tS,uv+vec2(uRot.x,0.),gx,gy,wd); if(uMix>0.) c+=uMix*pano(tS2,uv+vec2(uRot.y,0.),gx,gy,wd); c*=8.;
          float hz=smoothstep(.10,-.01,v.y); c=mix(c*uK,uFC,hz*.75); c=mix(c,uFC*1.05,uOver); float s=dot(v,uSun); c+=uSC*uDisc*(smoothstep(.99990,.99997,s)*60.+pow(max(s,0.),900.)*2.5+pow(max(s,0.),60.)*.10);
          if(uStars>0.&&v.y>0.){ vec3 p=v*170.; vec3 i=floor(p); float r=h(i); if(r>.994){ vec3 o=fract(p)-.5; float q=smoothstep(.3,.0,length(o)); c+=vec3(.8,.9,1.)*q*(r-.994)*26.*uStars*smoothstep(.0,.25,v.y)*(.7+.3*sin(uTime*3.+r*9e3)); } }
          gl_FragColor=vec4(c,1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m); this.dome.frustumCulled = false; this.dome.renderOrder = -10; this.dome.matrixAutoUpdate = false;
  }
  async load(id) { if (!this.tex[id]) this.tex[id] = await loadTex(`assets/env/${id}.webp`, { srgb: false }); const t = this.tex[id]; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; }
  async set(id, renderer, scene, sun, wet = 0) { const tex = await this.load(id); this.id = id; this.day = null; return this.show(TIMES[id], tex, tex, 0, 0, 0, renderer, scene, sun, wet, true); }
  /** Time of the running day: t in stages, 0 = noon preset. Loads what is needed and returns null until it is there. */
  pass(t, renderer, scene, sun, wet, bake) { const n = DAY.length, i = ((Math.floor(t) % n) + n) % n, k0 = t - Math.floor(t), k = smooth(.30, 1, k0), A = DAY[i], B = DAY[(i + 1) % n], ta = this.tex[A[0]], tb = this.tex[B[0]]; if (!ta || !tb) { this.load(A[0]).then(() => this.load(B[0])).catch((e) => console.warn('Sky not loaded', e)); return null; } this.id = k < .5 ? A[0] : B[0]; this.day = t; if (k0 > .5) { const C = DAY[(i + 2) % n][0]; if (!this.tex[C] && !this.ask) this.ask = this.load(C).catch((e) => console.warn('Sky not loaded', e)).finally(() => { this.ask = null; }); } let cb = B[2]; if (cb < A[2]) cb += 1440; const T = between(A[0], B[0], k, A[1], B[1], A[2], lerp(A[2], cb, 1)); T.clock = clock(lerp(A[2], cb, k0 * .3 + k * .7)); return this.show(T, ta, tb, k, A[1], B[1], renderer, scene, sun, wet, bake); }
  show(T, ta, tb, k, ra, rb, renderer, scene, sun, wet, bake) {
    this.T = T; const u = this.u; u.tS.value = ta; u.tS2.value = tb; u.uMix.value = k; u.uRot.value.set(-ra, -rb); u.uK.value = T.sky; u.uFC.value.setRGB(...T.fc); const a = (T.az / 360 - .5) * 2 * Math.PI, e = T.el * Math.PI / 180; G.uSunDir.value.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)); u.uWind.value = Q.id === 'low' ? 0 : 1;
    const W = this.weather = WEATHER[this.w] || WEATHER[wet ? 'rain' : 'dry'], over = W.over; u.uOver.value = over * .8; u.uSC.value.setRGB(...T.sun).multiplyScalar(T.si); u.uDisc.value = (1 - smooth(.42, .72, T.night)) * (1 - over); u.uStars.value = smooth(.82, 1, T.night) * (1 - over); this.si = T.si * (1 - over * .85); sun.position.copy(G.uSunDir.value); sun.updateMatrixWorld(true); sun.color.setRGB(...T.sun); sun.intensity = this.si; G.uSunCol.value.setRGB(...T.sun).multiplyScalar(this.si); G.uNight.value = T.night; G.uWet.value = W.wet;
    scene.fog ||= new THREE.FogExp2(0, 1e-4); scene.fog.color.setRGB(...T.fc); this.fog = T.fog * W.fog * 4; this.air(scene);
    if (!bake && this.env) return T;
    const s = this.envScene ||= new THREE.Scene(); const par = this.dome.parent; s.add(this.dome); const gnd = this.gnd ||= (() => { const g = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()); g.position.y = -4; s.add(g); return g; })();
    gnd.material.color.setRGB(...T.fc).multiplyScalar(.28).lerp(new THREE.Color(...T.sun).multiplyScalar(this.si * .055), .5); par?.add(this.dome); this.env?.dispose(); this.env = this.light(renderer); scene.environment = this.env.texture; scene.environmentIntensity = T.env / T.sky; return T;
  }
  /** Applies the haze. A negative density tells the shaders to leave the room around the camera clear. */
  air(scene, k = this.mist) { this.mist = k; scene.fog.density = k > 0 ? -this.fog * Math.exp(7.6 * k) : this.fog; }
  /** Light of the whole sky, prefiltered. size: edge of the cube. Materials whose reflections have another size need shader programs of their own, so a stand-in must have the size of what it replaces. */
  light(renderer, size = 256) { const pm = this.pmrem ||= new THREE.PMREMGenerator(renderer), u = this.u, s = this.envScene, par = this.dome.parent, d = u.uDisc.value, w = u.uWind.value; s.add(this.dome); u.uDisc.value = u.uWind.value = 0; const rt = pm.fromScene(s, 0, .1, 100, { size }); u.uWind.value = w; u.uDisc.value = d; if (par) par.add(this.dome); else s.remove(this.dome); return rt; }
}
void Q;
