// Night sky: a star field placed by right ascension, declination and magnitude, turned with the hour for the latitude of Monaco. No page or renderer needed for the numbers.
import { THREE } from './core.js';
/** Bright stars: right ascension (hours), declination (degrees), magnitude, colour index B-V. Rounded catalogue values (J2000), enough to recognise the constellations. */
export const BRIGHT = [
  [18.62, 38.78, .03, 0], [19.85, 8.87, .77, .22], [20.69, 45.28, 1.25, .09], [20.37, 40.26, 2.23, .67], [19.75, 45.13, 2.87, 0], [20.77, 33.97, 2.48, 1.03], [19.51, 27.96, 3.05, 1.09], [19.94, 35.08, 3.89, 1.02], [18.83, 33.36, 3.52, 0], [18.98, 32.69, 3.25, -.05], [19.77, 10.61, 2.72, 1.51], [19.92, 6.41, 3.71, .86], [19.09, 13.86, 2.99, .01], [19.42, 3.11, 3.36, .32],
  [14.26, 19.18, -.05, 1.23], [14.75, 27.07, 2.37, .97], [14.53, 38.31, 3.04, .19], [15.03, 40.39, 3.49, .96], [15.26, 33.31, 3.46, .96], [13.91, 18.40, 2.68, .58], [15.58, 26.71, 2.22, .03], [15.46, 29.11, 3.66, .32], [15.71, 26.30, 3.81, .02], [16.50, 21.49, 2.78, .95], [16.69, 31.60, 2.81, .65], [16.71, 38.92, 3.48, .92], [17.00, 30.93, 3.92, 0], [17.25, 36.81, 3.16, 1.44], [17.58, 12.56, 2.08, .16],
  [11.06, 61.75, 1.79, 1.06], [11.03, 56.38, 2.37, .03], [11.90, 53.69, 2.44, .04], [12.26, 57.03, 3.31, .08], [12.90, 55.96, 1.76, -.02], [13.40, 54.93, 2.23, .06], [13.79, 49.31, 1.85, -.1], [2.53, 89.26, 1.97, .64], [14.85, 74.16, 2.07, 1.47], [15.35, 71.83, 3.00, .06], [15.73, 77.79, 4.29, .04], [16.77, 82.04, 4.21, .9], [17.54, 86.59, 4.35, .02], [17.94, 51.49, 2.24, 1.52], [17.51, 52.30, 2.79, .95],
  [0.68, 56.54, 2.24, 1.17], [0.15, 59.15, 2.28, .38], [0.95, 60.72, 2.15, -.1], [1.43, 60.24, 2.66, .16], [1.91, 63.67, 3.35, -.15], [21.31, 62.59, 2.45, .26], [21.48, 70.56, 3.23, -.2], [22.83, 66.20, 3.50, 1.05], [23.08, 15.21, 2.48, 0], [23.06, 28.08, 2.44, 1.66], [0.22, 15.18, 2.83, -.19], [21.74, 9.88, 2.38, 1.52], [22.72, 30.22, 2.93, .85], [0.14, 29.09, 2.07, -.04], [1.16, 35.62, 2.07, 1.58], [2.06, 42.33, 2.10, 1.37],
  [3.41, 49.86, 1.79, .48], [3.14, 40.96, 2.09, 0], [5.28, 46.00, .08, .8], [5.99, 44.95, 1.90, .08], [16.49, -26.43, 1.06, 1.87], [16.01, -22.62, 2.29, -.12], [15.98, -26.11, 2.89, -.18], [16.09, -19.81, 2.56, -.06], [16.60, -28.22, 2.82, -.21], [16.84, -34.29, 2.29, 1.14], [17.56, -37.10, 1.62, -.23], [17.62, -43.00, 1.86, .41], [17.71, -39.03, 2.39, -.17],
  [18.40, -34.38, 1.79, -.03], [18.35, -29.83, 2.72, 1.38], [18.47, -25.42, 2.82, 1.02], [18.10, -30.42, 2.98, .98], [18.92, -26.30, 2.05, -.13], [19.04, -29.88, 2.60, .06], [18.76, -26.99, 3.17, -.11], [19.12, -27.67, 3.32, 1.17], [22.96, -29.62, 1.17, .15], [20.63, 15.91, 3.77, -.06], [20.66, 14.60, 3.64, .44], [20.72, 15.07, 4.43, .32], [20.78, 16.12, 3.87, .5], [13.42, -11.16, .98, -.13], [11.82, 14.57, 2.14, .09], [10.14, 11.97, 1.36, -.09], [10.33, 19.84, 2.01, 1.13],
  [6.75, -16.72, -1.46, 0], [5.92, 7.41, .45, 1.85], [5.24, -8.20, .18, -.03], [5.42, 6.35, 1.64, -.22], [5.60, -1.20, 1.69, -.18], [5.68, -1.94, 1.74, -.2], [5.53, -.30, 2.25, -.18], [5.80, -9.67, 2.07, -.17], [4.60, 16.51, .87, 1.54], [5.44, 28.61, 1.65, -.13], [3.79, 24.11, 2.85, -.09], [7.66, 5.22, .40, .43], [7.76, 28.03, 1.16, .99], [7.58, 31.89, 1.58, .03], [6.63, 16.40, 1.93, 0], [6.98, -28.97, 1.50, -.21], [7.14, -26.39, 1.83, .67], [2.12, 23.46, 2.01, 1.15], [0.73, -17.99, 2.04, 1.02],
];
const RAD = Math.PI / 180, LAT = 43.74 * RAD;
/** Unit vector in the equatorial frame: x to the vernal point, z to the celestial pole. */
export const vec = (ra, dec) => { const a = ra * 15 * RAD, d = dec * RAD, c = Math.cos(d); return [c * Math.cos(a), c * Math.sin(a), Math.sin(d)]; };
/** Sidereal hour for a clock time "hh:mm" on a July evening. */
export const sidereal = (clock) => { const [h, m] = clock.split(':'); return (((h * 60 + +m - 1427) / 60 * 1.00274 + 19.1) % 24 + 24) % 24; };
/** Rows of the matrix that turns equatorial into the scene, where x is south, y up, z west. */
export function turn(lst) { const t = lst * 15 * RAD, c = Math.cos(t), s = Math.sin(t), a = Math.sin(LAT), b = Math.cos(LAT); return [[a * c, a * s, -b], [b * c, b * s, a], [s, -c, 0]]; }
/** Colour of a star from its index: blue white below 0, orange above 1.4. */
export const tint = (bv) => { const t = Math.min(1, Math.max(0, (bv + .3) / 2.1)); return [Math.min(1, .66 + t * .75), .80 + .12 * Math.sin(t * 3) - .12 * t, Math.max(.45, 1.06 - t * .62)]; };
/** Bright stars, then faint ones drawn at random: three times as many per magnitude, denser along the Milky Way. */
export function field(n = 3600, seed = 7) {
  let a = seed; const R = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, pole = vec(12.857, 27.13), P = [], M = [], C = [];
  for (const [ra, dec, m, bv] of BRIGHT) { P.push(...vec(ra, dec)); M.push(m); C.push(...tint(bv)); }
  while (M.length < n) { const z = R() * 2 - 1, t = R() * 2 * Math.PI, r = Math.sqrt(1 - z * z), p = [r * Math.cos(t), r * Math.sin(t), z], b = Math.abs(p[0] * pole[0] + p[1] * pole[1] + p[2] * pole[2]); if (R() > .32 + .68 * Math.exp(-b * 5)) continue; const m = 6.3 + Math.log10(R() * .985 + .015) / .48; if (m < 3) continue; P.push(...p); M.push(m); C.push(...tint(R() * R() * 1.9 - .2)); }
  return { p: new Float32Array(P), m: new Float32Array(M), c: new Float32Array(C) };
}
/** Night clouds, shared by the dome and by the stars they hide. */
export const CLOUDS = `uniform sampler2D tCl; uniform float uCover; uniform vec2 uDrift; float veil(vec3 v,out float thick){ vec2 q=v.xz/(v.y+.16); float a=texture2D(tCl,q*.085+uDrift).r,b=texture2D(tCl,q*.31+uDrift*2.3+.37).g; float n=a*.76+b*.24; thick=smoothstep(1.02-uCover,1.42-uCover,n); return thick*smoothstep(.01,.10,v.y); }`;
export function makeStars(u) {
  const f = field(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(f.p, 3)); g.setAttribute('mag', new THREE.BufferAttribute(f.m, 1)); g.setAttribute('color', new THREE.BufferAttribute(f.c, 3));
  const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    vertexShader: `attribute float mag; uniform mat3 uEq; uniform vec3 uSun; uniform float uLim,uStars,uPx,uTime; varying vec3 vC; ${CLOUDS}
      void main(){ vec3 v=uEq*position; float air=.22/(max(v.y,0.)+.07)-.2, m=mag+air, see=smoothstep(uLim+.5,uLim-.7,m)*uStars*smoothstep(.0,.04,v.y); float th, hid=veil(vec3(v.x,max(v.y,.001),v.z),th); see*=(1.-min(1.,hid*1.25))*step(dot(v,uSun),.99995);
        float b=pow(10.,-.30*m), ph=fract(position.x*91.7+position.y*37.3)*6.28; b*=1.+(.05+.10*smoothstep(1.2,.0,v.y+.4))*sin(uTime*(7.+ph)+ph*9.)+.05*sin(uTime*(3.+ph*.4)); vC=color*b*see*1.9; float s=1.9+2.1*sqrt(min(b,2.));
        gl_PointSize=s*uPx; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*(v*10.),1.); gl_Position=gl_Position.xyww;
        #ifdef USE_REVERSED_DEPTH_BUFFER
        gl_Position.z=0.;
        #endif
        if(see<=.001) gl_Position=vec4(3.,3.,3.,1.); }`,
    fragmentShader: 'varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vC*exp(-r*3.2)*(1.-r*r),1.); }' });
  const s = new THREE.Points(g, m); s.frustumCulled = false; s.renderOrder = -9; s.matrixAutoUpdate = false; s.name = 'stars'; return s;
}
/** Seamless cloud pattern: r broad shapes, g detail. Drawn once by the graphics card. */
export function makeClouds(renderer) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 u; float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float n(vec2 p,float w){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); vec4 k=mod(vec4(i,i+1.),w); return mix(mix(h(k.xy),h(k.zy),f.x),mix(h(k.xw),h(k.zw),f.x),f.y); }
    float fb(vec2 p,float w){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n(p*w,w); p+=.173; w*=2.; a*=.52; } return s; }
    void main(){ vec2 k=vec2(fb(u,4.),fb(u+.41,4.))-.5; float a=fb(u+k*.16,5.), b=fb(u+k*.05+.7,9.); gl_FragColor=vec4(smoothstep(.22,.80,a),smoothstep(.2,.8,b),0.,1.); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), s = new THREE.Scene(); s.add(q); const was = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(s, cam); renderer.setRenderTarget(was); m.dispose(); q.geometry.dispose(); return rt.texture;
}
/** The Moon: 82 % lit, with its real seas. l: position in its disc. Drawn about twice its true size, as a long lens shows it. */
export const MOON = `float moonFace(vec2 l){ float s=0.; vec4 S[9]; S[0]=vec4(-.28,.52,.33,.9); S[1]=vec4(.28,.46,.19,.95); S[2]=vec4(.50,.14,.24,1.); S[3]=vec4(.82,.29,.10,1.); S[4]=vec4(.77,-.10,.16,.8); S[5]=vec4(.55,-.26,.10,.8); S[6]=vec4(-.27,-.35,.21,.75); S[7]=vec4(-.60,-.40,.12,.85); S[8]=vec4(-.70,.16,.31,.85);
    vec2 w=l+.05*vec2(sin(l.y*13.+l.x*5.),cos(l.x*11.-l.y*7.)); for(int i=0;i<9;i++) s=max(s,S[i].w*smoothstep(S[i].z*1.25,S[i].z*.62,length(w-S[i].xy))); vec2 t=l-vec2(-.14,-.68); float r=length(t), ray=pow(.5+.5*sin(atan(t.y,t.x)*9.+1.3),6.)*smoothstep(1.1,.05,r); float c=.88-.46*s+.20*ray*(1.-s*.6)+.25*smoothstep(.09,.02,r)+.22*smoothstep(.07,.015,length(l-vec2(-.33,.17))); return c*(.94+.06*sin(l.x*47.)*sin(l.y*53.)); }`;
