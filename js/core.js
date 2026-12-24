// Core: renderer, quality presets, shared uniforms, asset loading, shader patch helper.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export { THREE };

export const QUALITY = {
  low:    { name: 'Performance', px: .75, msaa: 0, shadow: 1024, ao: 0, cube: 0,  veg: .35, dist: .6, bloom: 1, mblur: 0, ortho: 'lo', reflect: 0 },
  medium: { name: 'Équilibré',   px: 1,   msaa: 2, shadow: 2048, ao: 1, cube: 64, veg: .65, dist: .8, bloom: 1, mblur: 1, ortho: 'lo', reflect: 1 },
  high:   { name: 'Élevé',       px: 1.25, msaa: 4, shadow: 2048, ao: 1, cube: 128, veg: 1, dist: 1, bloom: 1, mblur: 1, ortho: 'hi', reflect: 1 },
  ultra:  { name: 'Ultra',       px: 2,   msaa: 4, shadow: 4096, ao: 1, cube: 256, veg: 1, dist: 1.3, bloom: 1, mblur: 1, ortho: 'hi', reflect: 1 },
};
const store = (() => { try { return window.localStorage; } catch { return null; } })();
export const save = (k, v) => { try { store?.setItem('drive.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
export const load = (k, d) => { try { const v = store?.getItem('drive.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const Q = { id: 'high', ...QUALITY.high };
export function setQuality(id) { Object.assign(Q, QUALITY[id], { id }); save('quality', id); }

// Uniform objects shared by every patched material.
export const G = {
  uTime: { value: 0 }, uWet: { value: 0 }, uNight: { value: 0 },
  uSunDir: { value: new THREE.Vector3(.4, .6, .5) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uCam: { value: new THREE.Vector3() }, uCarPos: { value: new THREE.Vector3(0, -1e4, 0) }, uCarDir: { value: new THREE.Vector3(0, 0, 1) },
  uHead: { value: 0 },
};

// ---- global shader chunk overrides: aerial perspective instead of plain fog
const C = THREE.ShaderChunk;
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

/** Extend a built-in material. Each hook is GLSL; `key` must identify the variant. */
export function patch(mat, o) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, o.uniforms || {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos; varying vec3 vONor; uniform float uTime;\n${o.vhead || ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vnormal || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOPos = position; vONor = normal;\n${o.vert || ''}\n{ vec4 wq = vec4(transformed,1.);
#ifdef USE_INSTANCING
 wq = instanceMatrix*wq;
#endif
 vWPos = (modelMatrix*wq).xyz; }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${o.vend || ''}`);
    let f = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos; varying vec3 vONor; uniform float uTime,uWet,uNight,uHead; uniform vec3 uSunDir,uSunCol,uCam,uCarPos,uCarDir;\n${NOISE}\n${o.head || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.color || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough || ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.metal || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal || ''}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>\n${o.ccnormal || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive || ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${o.after || ''}`)
      .replace('#include <opaque_fragment>', `${o.out || ''}\n#include <opaque_fragment>\n${o.outEnd || ''}`);
    s.fragmentShader = f;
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
const expected = {};
export function expect(list) { for (const [u, b] of list) expected[u] = [0, b]; tick(); }
function tick() { let d = 0, t = 0; for (const k in expected) { d += expected[k][0]; t += expected[k][1]; } progress.done = d; progress.total = t || 1; progress.cb?.(d / (t || 1)); }
export async function fetchBuf(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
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
export async function loadTex(url, { srgb = false, repeat = true, mip = true, flipY = true } = {}) {
  const buf = await fetchBuf(url); const u = URL.createObjectURL(new Blob([buf], { type: url.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }));
  const im = new Image(); im.src = u; await im.decode();
  const t = new THREE.Texture(im); t.flipY = flipY; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true; return t;
}
export const TX = {}; // named textures filled by main.js
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const damp = (a, b, k, dt) => lerp(b, a, Math.exp(-k * dt));
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
