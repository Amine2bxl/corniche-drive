// Sky presets: HDR panorama dome, sun light, image based lighting, fog.
import { THREE, G, loadTex, Q } from './core.js';
// exp: exposure, sun: intensity multiplier, env: IBL intensity, fog: extinction
export const TIMES = {
  day:    { n: 'Midi', el: 47.9, az: 214.26, sun: [1, .955, .88], si: 5.0, env: 1.7, sky: .85, fog: .000055, fc: [.46, .60, .80], exp: .80, night: 0, clock: '13:20' },
  gold:   { n: 'Golden hour', el: 14, az: 236, sun: [1, .66, .36], si: 10.5, env: .72, sky: .85, fog: .000075, fc: [.80, .60, .46], exp: .74, night: .05, clock: '19:42' },
  sunset: { n: 'Coucher', el: 4.6, az: 216.0, sun: [1, .36, .13], si: 3.0, env: 1.1, sky: .95, fog: .00010, fc: [.62, .36, .30], exp: .9, night: .35, clock: '20:36' },
  dusk:   { n: 'Crépuscule', el: 15.6, az: 218, sun: [.55, .62, 1], si: .22, env: .5, sky: .42, fog: .00009, fc: [.12, .13, .22], exp: 1.35, night: .8, clock: '21:14' },
  night:  { n: 'Nuit', el: 38, az: 190, sun: [.55, .68, 1], si: .16, env: .035, sky: .022, fog: .00006, fc: [.0045, .006, .012], exp: 2.0, night: 1, clock: '23:47' },
};
export class Sky {
  constructor() {
    this.tex = {}; this.u = { tS: { value: null }, uK: { value: 1 }, uRot: { value: 0 }, uFC: { value: new THREE.Color() }, uSun: G.uSunDir, uSC: { value: new THREE.Color() }, uDisc: { value: 1 }, uStars: { value: 0 }, uTime: G.uTime, uOver: { value: 0 } };
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 d; void main(){ d=(modelMatrix*vec4(position,0.)).xyz; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*d,1.); gl_Position=p.xyww;\n#ifdef USE_REVERSED_DEPTH_BUFFER\n gl_Position.z=0.;\n#endif\n }',
      fragmentShader: `varying vec3 d; uniform sampler2D tS; uniform float uK,uRot,uDisc,uStars,uTime,uOver; uniform vec3 uFC,uSun,uSC; float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        void main(){ vec3 v=normalize(d); float u=atan(v.z,v.x)/6.2831853+.5+uRot; float e=asin(clamp(v.y,-1.,1.))/3.14159265; float t=clamp((.5-e)/.53,0.,.985); vec2 uv=vec2(u,1.-t); vec2 gx=dFdx(uv),gy=dFdy(uv); gx.x=abs(gx.x)>.5?0.:gx.x; gy.x=abs(gy.x)>.5?0.:gy.x; vec3 c=textureGrad(tS,uv,gx,gy).rgb; c=8.*c*c;
          float hz=smoothstep(.10,-.01,v.y); c=mix(c*uK,uFC,hz*.75); c=mix(c,uFC*1.05,uOver); float s=dot(v,uSun); c+=uSC*uDisc*(smoothstep(.99990,.99997,s)*60.+pow(max(s,0.),900.)*2.5+pow(max(s,0.),60.)*.10);
          if(uStars>0.&&v.y>0.){ vec3 p=v*170.; vec3 i=floor(p); float r=h(i); if(r>.994){ vec3 o=fract(p)-.5; float q=smoothstep(.3,.0,length(o)); c+=vec3(.8,.9,1.)*q*(r-.994)*26.*uStars*smoothstep(.0,.25,v.y)*(.7+.3*sin(uTime*3.+r*9e3)); } }
          gl_FragColor=vec4(c,1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m); this.dome.frustumCulled = false; this.dome.renderOrder = -10; this.dome.matrixAutoUpdate = false;
  }
  async load(id) { if (!this.tex[id]) this.tex[id] = await loadTex(`assets/env/${id}.webp`, { srgb: false }); const t = this.tex[id]; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; }
  async set(id, renderer, scene, sun, wet = 0) {
    const T = this.T = TIMES[id]; this.id = id; const tex = await this.load(id); const u = this.u; u.tS.value = tex; u.uK.value = T.sky; u.uFC.value.setRGB(...T.fc); const a = (T.az / 360 - .5) * 2 * Math.PI, e = T.el * Math.PI / 180; G.uSunDir.value.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const over = wet ? .62 : 0; u.uOver.value = over * .8; u.uSC.value.setRGB(...T.sun).multiplyScalar(T.si); u.uDisc.value = T.night < .6 ? 1 - over : 0; u.uStars.value = T.night > .9 ? 1 - over : 0; this.si = T.si * (1 - over * .85); sun.position.copy(G.uSunDir.value); sun.updateMatrixWorld(true); sun.color.setRGB(...T.sun); sun.intensity = this.si; G.uSunCol.value.setRGB(...T.sun).multiplyScalar(this.si); G.uNight.value = T.night; G.uWet.value = wet;
    scene.fog ||= new THREE.FogExp2(0, 1e-4); scene.fog.color.setRGB(...T.fc); scene.fog.density = T.fog * (wet ? 3.4 : 1) * 4;
    const pm = this.pmrem ||= new THREE.PMREMGenerator(renderer); const s = this.envScene ||= new THREE.Scene(); const par = this.dome.parent; s.add(this.dome); const gnd = this.gnd ||= (() => { const g = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial()); g.position.y = -4; s.add(g); return g; })();
    gnd.material.color.setRGB(...T.fc).multiplyScalar(.28).lerp(new THREE.Color(...T.sun).multiplyScalar(this.si * .055), .5); const d = u.uDisc.value; u.uDisc.value = 0; this.env?.dispose(); this.env = pm.fromScene(s, 0, .1, 100); u.uDisc.value = d; par?.add(this.dome); scene.environment = this.env.texture; scene.environmentIntensity = T.env / T.sky; return T;
  }
}
void Q;
