// Core: renderer, quality presets, shared uniforms, asset loading, shader patch helper.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export { THREE };

// pix: internal render budget in megapixels; out: ceiling of the image sent to the screen (8.3 = 4K, 33.2 = 8K). A definition chosen by the player ignores it.
// The temporal pass rebuilds the full output size, so pix can sit below it without visible pixels.
// ssr: steps of the reflection march, cs: contact shadows, vol: scattered light, gi: light bounced once between the surfaces on screen.
export const QUALITY = {
  low:    { name: 'Performance', gi: 0, pix: .95, out: 3.7, msaa: 0, shadow: 1024, ao: 0, cube: 0,  veg: .35, dist: .6, bloom: 1, ortho: 'lo', reflect: 0, ssr: 0, cs: 0, vol: 0 },
  medium: { name: 'Moyen',       pix: 2.1, out: 8.3, msaa: 0, shadow: 2048, ao: 1, cube: 64, veg: .65, dist: .8, bloom: 1, ortho: 'lo', reflect: 1, refl: .6, ssr: 16, cs: 1, vol: 0 },
  high:   { name: 'Élevé',       pix: 3.7, out: 14.8, msaa: 2, shadow: 2048, ao: 1, cube: 128, veg: 1, dist: 1, bloom: 1, ortho: 'hi', reflect: 1, refl: .75, hd: 1, ssr: 26, cs: 1, vol: 1 },
  ultra:  { name: 'Ultra réaliste', pix: 8.3, out: 33.2, gi: .8, msaa: 2, shadow: 4096, ao: 1, cube: 256, veg: 1, dist: 1.3, bloom: 1, ortho: 'hi', reflect: 1, refl: .75, hd: 1, ssr: 40, cs: 1, vol: 1 },
  cine:   { name: 'Cinéma, images fixes', pix: 8.3, out: 33.2, gi: .8, msaa: 4, shadow: 4096, ao: 1, cube: 512, veg: 1, dist: 1.6, bloom: 1, ortho: 'hi', reflect: 1, refl: 1, hd: 1, fixed: 1, ssr: 64, cs: 1, vol: 1 },
};
const store = (() => { try { return window.localStorage; } catch { return null; } })();
export const save = (k, v) => { try { store?.setItem('drive.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
export const load = (k, d) => { try { const v = store?.getItem('drive.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const Q = { id: 'high', ...QUALITY.high };
/** Effects given up when the picture rate cannot be held otherwise, in the order the eye misses least: 1 hardware smoothing (the temporal one stays), 2 bounced light, light shafts, finer reflections and shadows, 3 screen reflections, 4 occlusion and contact shadows. From 3 on, the live reflections and the mirrors are also redrawn less often, see loop() in main.js. */
export function ease(n) { const b = QUALITY[Q.id]; Q.ease = n; Q.msaa = n > 0 ? 0 : b.msaa; Q.ssr = n > 2 ? 0 : n > 1 ? Math.round(b.ssr * .55) : b.ssr; Q.vol = n > 1 ? 0 : b.vol; Q.gi = n > 1 ? 0 : b.gi || 0; Q.shadow = n > 1 ? Math.max(1024, b.shadow / 2) : b.shadow; Q.ao = n > 3 ? 0 : b.ao; Q.cs = n > 3 ? 0 : b.cs; }
export function setQuality(id) { if (!QUALITY[id]) id = 'high'; Object.assign(Q, { fixed: 0, hd: 0, refl: .5, gi: 0, ease: 0 }, QUALITY[id], { id }); save('quality2', id); }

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
  // sharpness bias of every texture read, in mip levels: about log2(drawn width / shown width) - .5 when the temporal pass rebuilds a larger picture
  uMip: { value: -.6 },
  // 1 while a secondary view is drawn (live reflection map, mirrors): the scenery then takes its cheap path, one read per layer and no relief
  uLite: { value: 0 },
  get tNz() { return this._nz ||= { value: noiseTex() }; }, // made when the first material asks for it
};
Object.defineProperty(G, '_nz', { value: null, writable: true, enumerable: false });
/** Value noise in a small tiling picture: one read stands for the 16 hashes that each fbm() used to cost, and its smaller copies cannot shimmer in the distance.
 *  Over 32 cells: r = four octaves, g = one smooth octave, b = the four octaves twice as fine, a = 1.4 times as fine. */
function noiseTex(n = 512) {
  const R = rng(41), d = new Uint8Array(n * n * 4), ix = new Uint16Array(n), fx = new Float32Array(n);
  [[[32, .5], [64, .25], [128, .125], [256, .0625]], [[32, 1]], [[64, .5], [128, .25], [256, .125], [512, .0625]], [[45, .5], [90, .25], [180, .125], [360, .0625]]].forEach((oct, k) => {
    const F = new Float32Array(n * n), W = new Float32Array(n * 512);
    for (const [c, amp] of oct) { const L = new Float32Array(c * c); for (let i = 0; i < L.length; i++) L[i] = R(); for (let i = 0; i < n; i++) { const q = (i + .5) * c / n, f = q - Math.floor(q); ix[i] = Math.floor(q); fx[i] = f * f * (3 - 2 * f); }
      for (let r = 0; r < c; r++) for (let x = 0; x < n; x++) { const i = r * c + ix[x], j = r * c + (ix[x] + 1) % c; W[r * n + x] = (L[i] + (L[j] - L[i]) * fx[x]) * amp; } // rows of the grid first, then between the rows
      for (let y = 0, o = 0; y < n; y++) { const a = ix[y] * n, b = (ix[y] + 1) % c * n, v = fx[y]; for (let x = 0; x < n; x++, o++) F[o] += W[a + x] + (W[b + x] - W[a + x]) * v; } }
    for (let i = 0; i < F.length; i++) d[i * 4 + k] = F[i] * 255 + .5; });
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
/** Direct light of the nearest lamps on a physical material: moving highlights on paint, glass and metal at night. Needs the `lamps` flag of patch(). */
const LAMPLIGHT = { head: 'uniform vec4 uLamps[6]; uniform vec3 uLampCol;', after: `for(int i=0;i<6;i++){ if(uLamps[i].w<=0.) continue; vec3 ld=uLamps[i].xyz-vWPos; float lq=dot(ld,ld); directLight.color=uLampCol*uLamps[i].w/(lq+.3); directLight.direction=normalize((viewMatrix*vec4(ld,0.)).xyz); RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight); }` };

// ---- global shader chunk overrides: aerial perspective instead of plain fog
const C = THREE.ShaderChunk;
// The soft shadow filter turns its sample disk by a fixed per-pixel noise, which stays on screen as a dot pattern.
// Shift it with the sub-pixel camera jitter (it lives in the projection) so the temporal pass averages it out.
{ const from = 'interleavedGradientNoise( gl_FragCoord.xy ) * PI2', k = C.shadowmap_pars_fragment; if (!k.includes(from)) console.warn('Shadow filter changed in three.js: temporal shadow noise is off'); C.shadowmap_pars_fragment = '#ifndef USE_TRANSMISSION\nuniform mat4 projectionMatrix;\n#endif\n' + k.replaceAll(from, '( interleavedGradientNoise( gl_FragCoord.xy ) + fract( projectionMatrix[ 2 ][ 0 ] * 91733. + projectionMatrix[ 2 ][ 1 ] * 37171. ) ) * PI2'); }
// The sun glancing off a window can reach tens of thousands. One such pixel in the live reflection map would light the whole car, so cap it where bloom already saturates.
// A value that is not a number (a degenerate far triangle) would be spread by every later pass as a pattern of black dots.
C.opaque_fragment += '\ngl_FragColor.rgb = any( isnan( gl_FragColor.rgb ) ) ? vec3( 0. ) : min( gl_FragColor.rgb, vec3( 64. ) );\n';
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
  float ff = airAmount(fw, fogDensity < 0. ? max(fd - 16., 0.) : fd, abs(fogDensity)); vec3 fc = fogColor; // negative: haze that stays out of the garage
  #if defined(STANDARD) && NUM_SUN_LIGHTS > 0
  float ph = max(dot(fv, sunLights[0].direction), 0.); fc += sunLights[0].color*(pow(ph,8.)*.10 + pow(ph,2.)*.03);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, ff); }
#endif`;

// Textures are read with the shared sharpness bias, see G.uMip.
const LODB = 'uniform float uMip,uLite;\n#undef texture2D\n#define texture2D(s,u) texture(s,u,uMip)\n';
// Relief finer than a pixel becomes roughness, so that a highlight spreads instead of flickering (after Kaplanyan and Tokuyoshi).
const SPECAA = `{ vec3 nu=dFdx(normal),nv=dFdy(normal); float nr=min(.5*(dot(nu,nu)+dot(nv,nv)),.18), r2=material.roughness*material.roughness; material.roughness=sqrt(sqrt(r2*r2+nr)); }\n`;
/** Extend a built-in material. `raw`: the sparkle of the relief is wanted (paint). Each hook is GLSL; `key` must identify the variant. */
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
    if (!o.raw) f = f.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${SPECAA}`);
    s.fragmentShader = LODB + f;
    mat.userData.shader = s;
  };
  mat.customProgramCacheKey = () => o.key;
  return mat;
}
export const NOISE = `
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
uniform sampler2D tNz;
float vn(vec2 p){ return texture(tNz,p*.03125).g; }
float fbm(vec2 p){ return texture(tNz,p*.03125).r; }
float vnL(vec2 p){ return textureLod(tNz,p*.03125,0.).g; } // inside a branch, where the card cannot tell the size of a pixel
`;

// ---- loading
// Some hosting pages forbid fetch() on blob: URLs; embedded textures then decode through <img> instead.
const blobFetch = fetch(URL.createObjectURL(new Blob(['1']))).then((r) => r.ok, () => false);
export const progress = { done: 0, total: 1, label: '', cb: null };
const expected = {}, version = {};
// Assets with a `_hd` twin: the high tiers load the twin, the others the standard file.
export const texFile = (f, map) => `assets/tex/${f}_${map}${Q.hd && ['asphalt_02', 'concrete_floor_worn_001', 'stone_brick_wall_001', 'painted_plaster_wall', 'white_sandstone_blocks_02', 'clay_roof_tiles_02', 'rectangular_paving'].includes(f) ? '_hd' : ''}.webp`;
const sizes = {};
export function expect(list) { for (const [u, b, h] of list) { version[u] = h; sizes[u] = b; } }
/** Starts a stage of the loading: the bar follows the files asked for from here on. The sizes are known in advance, so it never runs backwards once they are all asked for. */
export function stage() { for (const k in expected) delete expected[k]; progress.done = 0; }
function tick() { let d = 0, t = 0; for (const k in expected) { d += expected[k][0]; t += expected[k][1]; } progress.done = d; progress.total = t || 1; progress.cb?.(d / (t || 1)); }
export async function fetchBuf(url) {
  if (sizes[url]) expected[url] ||= [0, sizes[url]]; const r = await fetch(version[url] ? `${url}?v=${version[url]}` : url); /* a changed file gets a new address, so no visitor keeps the old one from cache */ if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const e = expected[url] ||= [0, +r.headers.get('Content-Length') || 1e5];
  if (!r.body) { const b = await r.arrayBuffer(); e[0] = e[1]; tick(); return b; }
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; e[0] = Math.min(n, e[1]); tick(); }
  e[0] = e[1]; tick();
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
}
const cib = self.createImageBitmap, bitmaps = [], models = {};
/** A model file, read once however many parts of the game ask for it. */
export const loadGLB = (url) => models[url] ||= readGLB(url).catch((e) => { delete models[url]; throw e; });
async function readGLB(url) {
  const buf = await fetchBuf(url), L = new GLTFLoader(), ok = await blobFetch; L.setMeshoptDecoder(MeshoptDecoder); if (!ok) L.register((parser) => { const t = new THREE.TextureLoader(); t.setCrossOrigin('anonymous'); parser.textureLoader = t; return { name: 'IMG_FALLBACK' }; });
  const parse = () => L.parseAsync(buf, ''); if (ok) { const g = await parse(); g.parser.associations.forEach((_, o) => { if (o.isTexture) own(o); }); return g; }
  self.createImageBitmap = undefined; /* read by the parser when it is made, so it is put back at once */ let p; try { p = parse(); } finally { self.createImageBitmap = cib; } return p;
}
/** Decoded pictures weigh far more than their files. They are let go once the graphics card has them, see release(). */
function own(t) { if (t.image instanceof ImageBitmap) bitmaps.push(t); }
/** Frees the decoded pictures that the graphics card has received. A picture still shared with a texture that has not been drawn yet is kept. */
export function release(renderer) { let n = 0; for (let i = bitmaps.length - 1; i >= 0; i--) { const t = bitmaps[i], P = renderer.properties.get(t); if (!P.__webglTexture || P.__version !== t.version) continue; t.image.close(); bitmaps.splice(i, 1); n++; } return n; }
export let maxAniso = 8; export const setAniso = (n) => { maxAniso = n; };
/** Picture decoded away from the main thread, stored exactly as in the file: no colour conversion, no multiplication by alpha. */
async function picture(blob, flipY, max) {
  const o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: flipY ? 'flipY' : 'none' };
  if (cib && await blobFetch) try { const b = await cib(blob, o); if (!max || b.width <= max) return b; const s = await cib(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: max, resizeHeight: Math.round(max * b.height / b.width), resizeQuality: 'high' }); b.close(); return s; } catch (e) { console.warn('Picture decoded on the main thread', e); }
  const u = URL.createObjectURL(blob), im = new Image(); im.src = u; await im.decode(); if (!max || im.naturalWidth <= max) return im; const c = Object.assign(document.createElement('canvas'), { width: max, height: Math.round(max * im.naturalHeight / im.naturalWidth) }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); return c;
}
export async function loadTex(url, { srgb = false, repeat = true, mip = true, flipY = true, max = 0 } = {}) {
  const t = new THREE.Texture(await picture(new Blob([await fetchBuf(url)], { type: url.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }), flipY, max)); own(t); t.flipY = flipY; /* a bitmap is already the right way up, the card ignores this for them */ if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true; return t;
}
/** Long building work in slices, so that the page keeps drawing: call breath() often, it hands the thread back when the slice (in ms) is used up. A machine that draws slowly gets longer slices, or the work would never end. */
export const work = { slice: 40, cut: 40, t: 0 }; let line = null; const turns = [];
/** Lets everything that waits have its turn. A message, because timers are held back: 4 ms each, a second in a hidden page. */
const turn = () => new Promise((r) => { if (!line) { line = new MessageChannel(); line.port1.onmessage = () => turns.shift()(); } turns.push(r); line.port2.postMessage(0); });
export async function breath() { const a = performance.now(); if (a - work.t < work.cut) return; await turn(); work.t = performance.now(); work.cut = document.hidden ? 200 : clamp((work.t - a) * .5, work.slice, 300); }
/** Named textures, filled by main.js then world.js. The garage is built before the world is read: asking for a texture too early must stop there, not draw a black wall. */
export const TX = new Proxy({}, { get(o, k) { if (typeof k === 'string' && !(k in o)) throw new Error(`Texture ${k} asked for before it is loaded`); return o[k]; } });
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t;
export const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const damp = (a, b, k, dt) => lerp(b, a, Math.exp(-k * dt));
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Sharpness of the textures, in mip levels: set by post.js from the share of the picture computed in 3D, so that they keep the detail of the finished picture.
G.uMip ||= { value: -.6 };
/** Materials that nothing extends, such as those of the model files (number plate, dashboard, street furniture), follow it too. A material that goes through patch() has its own. */
THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (s) { s.uniforms.uMip = G.uMip; s.fragmentShader = 'uniform float uMip;\n#undef texture2D\n#define texture2D(s,u) texture(s,u,uMip)\n' + s.fragmentShader; };
