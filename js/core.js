// Core: renderer, quality presets, shared uniforms, asset loading, shader patch helper.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export { THREE };

// pix: internal render budget in megapixels; out: ceiling of the image sent to the screen (8.3 = 4K).
// The temporal pass rebuilds the full output size, so pix can sit below it without visible pixels.
// ssr: steps of the reflection march, cs: contact shadows, vol: scattered light.
export const QUALITY = {
  low:    { name: 'Performance', pix: .95, out: 3.7, msaa: 0, shadow: 1024, ao: 0, cube: 0,  veg: .35, dist: .6, bloom: 1, ortho: 'lo', reflect: 0, ssr: 0, cs: 0, vol: 0 },
  medium: { name: 'Moyen',       pix: 2.1, out: 8.3, msaa: 0, shadow: 2048, ao: 1, cube: 64, veg: .65, dist: .8, bloom: 1, ortho: 'lo', reflect: 1, refl: .6, ssr: 16, cs: 1, vol: 0 },
  high:   { name: 'Élevé',       pix: 3.7, out: 8.3, msaa: 2, shadow: 2048, ao: 1, cube: 128, veg: 1, dist: 1, bloom: 1, ortho: 'hi', reflect: 1, refl: .75, hd: 1, ssr: 26, cs: 1, vol: 1 },
  ultra:  { name: 'Ultra réaliste', pix: 8.3, out: 8.3, msaa: 2, shadow: 4096, ao: 1, cube: 256, veg: 1, dist: 1.3, bloom: 1, ortho: 'hi', reflect: 1, refl: .75, hd: 1, ssr: 40, cs: 1, vol: 1 },
  cine:   { name: 'Cinéma, images fixes', pix: 8.3, out: 8.3, msaa: 4, shadow: 4096, ao: 1, cube: 512, veg: 1, dist: 1.6, bloom: 1, ortho: 'hi', reflect: 1, refl: 1, hd: 1, fixed: 1, ssr: 64, cs: 1, vol: 1 },
};
const store = (() => { try { return window.localStorage; } catch { return null; } })();
export const save = (k, v) => { try { store?.setItem('drive.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
export const load = (k, d) => { try { const v = store?.getItem('drive.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const Q = { id: 'high', ...QUALITY.high };
/** Effects given up when the picture rate cannot be held otherwise: 1 hardware smoothing (the temporal one stays), 2 finer reflections, light shafts and shadows, 3 also screen reflections. */
export function ease(n) { const b = QUALITY[Q.id]; Q.msaa = n > 0 ? 0 : b.msaa; Q.ssr = n > 2 ? 0 : n > 1 ? Math.round(b.ssr * .55) : b.ssr; Q.vol = n > 1 ? 0 : b.vol; Q.shadow = n > 1 ? Math.max(1024, b.shadow / 2) : b.shadow; }
export function setQuality(id) { if (!QUALITY[id]) id = 'high'; Object.assign(Q, { fixed: 0, hd: 0, refl: .5 }, QUALITY[id], { id }); save('quality2', id); }

// Uniform objects shared by every patched material.
export const G = {
  uTime: { value: 0 }, uWet: { value: 0 }, uNight: { value: 0 },
  uSunDir: { value: new THREE.Vector3(.4, .6, .5) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uCam: { value: new THREE.Vector3() }, uCarPos: { value: new THREE.Vector3(0, -1e4, 0) }, uCarDir: { value: new THREE.Vector3(0, 0, 1) },
  uHead: { value: 0 }, uFrame: { value: 0 },
  // cabin openings in car space: A = half width, belt line, roof; C = windscreen header z, rear z, front z, floor
  uCarInv: { value: new THREE.Matrix4() }, uCabA: { value: new THREE.Vector3(.74, .93, 1.33) }, uCabC: { value: new THREE.Vector4(.43, -1.9, 1.1, .32) }, uAmb: { value: new THREE.Color(0, 0, 0) },
  // street or tunnel lamps closest to the car (world position, strength), their colour, and the light its rear lamps throw on the road
  uLamps: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uLampCol: { value: new THREE.Color(1, .72, .42) }, uTail: { value: 0 },
};
/** Direct light of the nearest lamps on a physical material: moving highlights on paint, glass and metal at night. Needs the `lamps` flag of patch(). */
const LAMPLIGHT = { head: 'uniform vec4 uLamps[6]; uniform vec3 uLampCol;', after: `for(int i=0;i<6;i++){ if(uLamps[i].w<=0.) continue; vec3 ld=uLamps[i].xyz-vWPos; float lq=dot(ld,ld); directLight.color=uLampCol*uLamps[i].w/(lq+.3); directLight.direction=normalize((viewMatrix*vec4(ld,0.)).xyz); RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight); }` };

// ---- global shader chunk overrides: aerial perspective instead of plain fog
const C = THREE.ShaderChunk;
// The soft shadow filter turns its sample disk by a fixed per-pixel noise, which stays on screen as a dot pattern.
// Shift it with the sub-pixel camera jitter (it lives in the projection) so the temporal pass averages it out.
{ const from = 'interleavedGradientNoise( gl_FragCoord.xy ) * PI2', k = C.shadowmap_pars_fragment; if (!k.includes(from)) console.warn('Shadow filter changed in three.js: temporal shadow noise is off'); C.shadowmap_pars_fragment = '#ifndef USE_TRANSMISSION\nuniform mat4 projectionMatrix;\n#endif\n' + k.replaceAll(from, '( interleavedGradientNoise( gl_FragCoord.xy ) + fract( projectionMatrix[ 2 ][ 0 ] * 91733. + projectionMatrix[ 2 ][ 1 ] * 37171. ) ) * PI2'); }
// The sun glancing off a window can reach tens of thousands. One such pixel in the live reflection map would light the whole car, so cap it where bloom already saturates.
C.opaque_fragment += '\ngl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 64. ) );\n';
C.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogV;
#endif`;
C.fog_vertex = `#ifdef USE_FOG
vFogV = mvPosition.xyz;
#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor; varying vec3 vFogV;
#ifdef FOG_EXP2
uniform float fogDensity;
#else
uniform float fogNear; uniform float fogFar;
#endif
float airAmount(vec3 wd, float d, float dens){
  const float k = .0021; float h = max(cameraPosition.y, 0.);
  float e = exp(-h*k), s = wd.y*k;
  float l = abs(s*d) > 1e-3 ? (1.-exp(-s*d))/s : d;
  return 1. - exp(-dens*e*l);
}
#endif`;
C.fog_fragment = `#ifdef USE_FOG
{ float fd = length(vFogV); vec3 fv = vFogV/max(fd,1e-4); vec3 fw = (vec4(fv,0.)*viewMatrix).xyz;
  float ff = airAmount(fw, fd, fogDensity); vec3 fc = fogColor;
  #if defined(STANDARD) && NUM_SUN_LIGHTS > 0
  float ph = max(dot(fv, sunLights[0].direction), 0.); fc += sunLights[0].color*(pow(ph,8.)*.10 + pow(ph,2.)*.03);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, ff); }
#endif`;

// Textures sampled half a mip sharper than the hardware default.
const LODB = '#undef texture2D\n#define texture2D(s,u) texture(s,u,-.6)\n';
/** Extend a built-in material. Each hook is GLSL; `key` must identify the variant. */
// Interior shading: outside light only enters through the glass. The live reflection probe sits outside the car,
// so every cabin surface tests its reflection and normal rays against the roof, doors and windows.
export const CABIN = {
  head: `uniform float uIn; uniform mat4 uCarInv; uniform vec3 uCabA,uAmb; uniform vec4 uCabC;
float cabVis(vec3 p,vec3 r,float s){ r+=vec3(1e-4); vec3 q=vec3(r.x>0.?uCabA.x:-uCabA.x,r.y>0.?uCabA.z:uCabC.w,r.z>0.?uCabC.z:uCabC.y), t=max((q-p)/r,0.); float m=min(t.x,min(t.y,t.z)); vec3 e=p+r*m; float w=smoothstep(uCabC.x-s,uCabC.x+s,e.z);
  return t.y<=m ? (r.y>0.?w:0.) : smoothstep(uCabA.y-s,uCabA.y+s,e.y)*mix(1.-smoothstep(uCabA.z-s*1.6,uCabA.z,e.y),1.,w); }`,
  after: `if(uIn>.5){ vec3 cp=(uCarInv*vec4(vWPos,1.)).xyz, cn=normalize(mat3(uCarInv)*inverseTransformDirection(normal,viewMatrix)), cv=normalize(mat3(uCarInv)*(cameraPosition-vWPos)); float rs=material.roughness, cs=cabVis(cp,reflect(-cv,cn),.04+rs*.5);
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect*=mix(.05,.7,cabVis(cp,reflect(-cv,cn),.05));
#endif
  reflectedLight.indirectSpecular*=mix(.10,.8,cs); reflectedLight.indirectDiffuse*=mix(.55,1.1,cabVis(cp,cn,.55));
#ifdef USE_ENVMAP
  reflectedLight.indirectDiffuse+=(getIBLIrradiance(normalize((viewMatrix*vec4(.5,.55,.7,0.)).xyz))+getIBLIrradiance(normalize((viewMatrix*vec4(-.5,.55,-.7,0.)).xyz)))*.46*BRDF_Lambert(diffuseColor.rgb);
#endif
  reflectedLight.indirectDiffuse+=uAmb*diffuseColor.rgb*exp(-abs(cp.y-uCabA.y+.06)*3.2); }`,
};
export function patch(mat, o) {
  if (o.cabin) { (o.uniforms ||= {}).uIn ||= { value: 0 }; o.head = (o.head || '') + CABIN.head; o.after = (o.after || '') + CABIN.after; }
  if (o.lamps) { o.head = (o.head || '') + LAMPLIGHT.head; o.after = (o.cabin ? LAMPLIGHT.after.replace('if(uLamps[i].w<=0.)', 'if(uLamps[i].w<=0.||uIn>.5)') : LAMPLIGHT.after) + (o.after || ''); }
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, o.uniforms || {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos; varying vec3 vONor; uniform float uTime;\n${o.vhead || ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vnormal || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOPos = position*vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz)); vONor = normal;\n${o.vert || ''}\n{ vec4 wq = vec4(transformed,1.);
#ifdef USE_INSTANCING
 wq = instanceMatrix*wq;
#endif
 vWPos = (modelMatrix*wq).xyz; }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${o.vend || ''}`);
    let f = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos; varying vec3 vONor; uniform float uTime,uWet,uNight,uHead,uFrame; uniform vec3 uSunDir,uSunCol,uCam,uCarPos,uCarDir;\n${NOISE}\n${o.head || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.color || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough || ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.metal || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal || ''}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>\n${o.ccnormal || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive || ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${o.after || ''}`)
      .replace('#include <opaque_fragment>', `${o.out || ''}\n#include <opaque_fragment>\n${o.outEnd || ''}`);
    s.fragmentShader = LODB + f;
    mat.userData.shader = s;
  };
  mat.customProgramCacheKey = () => o.key;
  return mat;
}
export const NOISE = `
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=.5; } return s; }
`;

// ---- loading
// Some hosting pages forbid fetch() on blob: URLs; embedded textures then decode through <img> instead.
const blobFetch = fetch(URL.createObjectURL(new Blob(['1']))).then((r) => r.ok, () => false);
export const progress = { done: 0, total: 1, label: '', cb: null };
const expected = {}, version = {};
// Assets with a `_hd` twin: the high tiers load the twin, the others the standard file.
export const texFile = (f, map) => `assets/tex/${f}_${map}${Q.hd && ['asphalt_02', 'concrete_floor_worn_001', 'stone_brick_wall_001', 'painted_plaster_wall', 'white_sandstone_blocks_02', 'clay_roof_tiles_02', 'rectangular_paving'].includes(f) ? '_hd' : ''}.webp`;
export function expect(list) { for (const [u, , h] of list) version[u] = h; const all = new Set(list.map((x) => x[0])); list = list.filter(([u]) => /_hd\./.test(u) ? Q.hd : !(Q.hd && all.has(u.replace(/(\.\w+)$/, '_hd$1')))); for (const [u, b] of list) expected[u] = [0, b]; tick(); }
function tick() { let d = 0, t = 0; for (const k in expected) { d += expected[k][0]; t += expected[k][1]; } progress.done = d; progress.total = t || 1; progress.cb?.(d / (t || 1)); }
export async function fetchBuf(url) {
  const r = await fetch(version[url] ? `${url}?v=${version[url]}` : url); /* a changed file gets a new address, so no visitor keeps the old one from cache */ if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const e = expected[url] || (expected[url] = [0, +r.headers.get('Content-Length') || 1e5]);
  if (!r.body) { const b = await r.arrayBuffer(); e[0] = e[1]; tick(); return b; }
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; e[0] = Math.min(n, e[1]); tick(); }
  e[0] = e[1]; tick();
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
}
// Images inside GLBs go through <img> (blob: images are always allowed by the page policy).
const cib = self.createImageBitmap;
export async function loadGLB(url) {
  const buf = await fetchBuf(url); const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder); if (!(await blobFetch)) L.register((parser) => { const t = new THREE.TextureLoader(); t.setCrossOrigin('anonymous'); parser.textureLoader = t; return { name: 'IMG_FALLBACK' }; });
  self.createImageBitmap = undefined;
  try { return await L.parseAsync(buf, ''); } finally { self.createImageBitmap = cib; }
}
export let maxAniso = 8; export const setAniso = (n) => { maxAniso = n; };
export async function loadTex(url, { srgb = false, repeat = true, mip = true, flipY = true, max = 0 } = {}) {
  const buf = await fetchBuf(url); const u = URL.createObjectURL(new Blob([buf], { type: url.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }));
  let im = new Image(); im.src = u; await im.decode(); if (max && im.naturalWidth > max) { const c = Object.assign(document.createElement('canvas'), { width: max, height: Math.round(max * im.naturalHeight / im.naturalWidth) }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); im = c; URL.revokeObjectURL(u); }
  const t = new THREE.Texture(im); t.flipY = flipY; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true; return t;
}
export const TX = {}; // named textures filled by main.js
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t;
export const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const damp = (a, b, k, dt) => lerp(b, a, Math.exp(-k * dt));
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
