// Car assembly: binds GLB parts to materials, applies a configuration, animates wheels/lights/steering/screens.
import { THREE, G, Q, TX, maxAniso, loadGLB, loadTex, clamp, lerp, damp, smooth, patch } from './core.js';
import * as M from './materials.js';
import { PAINTS, RIM_COL, RIMS, CALIPERS, TIRE_TXT, TRIM_EXT, LEATHER, TRIMS, BELTS, AMBIENT, EXH, TINT, PACKS, DEFAULT, byId } from './catalog.js';
import { Cluster, PRINT } from './screens.js';
import { Wipers } from './wet.js';

export const SPEC = {
  rs6: { f: { x: .975, y: .369, z: 1.575, R: .300, T: .369, W: .285 }, r: { x: .975, y: .369, z: -1.352, R: .300, T: .369, W: .285 }, disc: .212, discX: .905,
    eye: [.372, 1.150, .035], look: [.355, .985, 1.4], hood: [0, 1.17, 1.42], wheelR: .183, wheelN: [0, .383, -.924], pivot: [.375, .944, .502], cab: { a: [.74, .935, 1.33], c: [.43, -1.9, 1.1, .32] }, len: 4.995, wid: 1.96, hgt: 1.48, seatShoulder: [[.55, 1.02, -.16], [.19, 1.02, -.16]], exh: [[.66, .33, -2.42], [-.66, .33, -2.42]] },
  svj: { f: { x: .980, y: .3235, z: 1.212, R: .270, T: .3235, W: .265 }, r: { x: 1.006, y: .356, z: -1.452, R: .300, T: .356, W: .355 }, disc: .202, discX: .871,
    eye: [.372, .900, .015], look: [.35, .805, 1.4], hood: [0, .97, 1.45], wheelR: .177, wheelN: [.028, .224, -.974], pivot: [.380, .812, .391], cab: { a: [.72, .72, 1.075], c: [.42, -.42, 1.25, .18] }, len: 4.943, wid: 2.098, hgt: 1.136, seatShoulder: [[.55, .80, -.24], [.19, .80, -.24]], exh: [[.17, .60, -2.40], [-.17, .60, -2.40]] },
};
const lib = {};
const FILES = { rs6: { rs6: ['rs6', 'rs6_hd'], cabin: ['rs6_cabin'] }, svj: { svj: ['svj'] } };
/** Reads what one car needs: its body and cabin, the rims and the shadow shapes shared by both. */
export async function loadCar(id) {
  const want = { ...FILES[id], rims: ['rims'], proxy: ['proxy'] }, sheet = (n, max) => loadTex(`assets/tex/${n}.webp`, { srgb: true, flipY: false, max }), art = id === 'svj' ? [sheet('svj_interior', Q.out > 8 ? 4096 : 2048), sheet('svj_engine', 2048)] : [];
  await Promise.all([...Object.entries(want).map(async ([k, [n, hd]]) => { lib[k] = await loadGLB(`assets/models/${Q.hd && hd || n}.glb`); }), ...art]); if (id !== 'svj') return;
  // artwork redrawn at 4096 px replaces the 1024 px sheets of the source model
  const [seat, engine] = await Promise.all(art), hd = { Interior: seat, Logo_on_Seats: seat, Engine: engine }; lib.svj.scene.traverse((o) => { const t = o.isMesh && hd[o.material.name]; if (t) { o.material.map?.dispose(); o.material.map = t; } });
}
const keyOf = (o) => { let n = o.name; if (!n.includes('|') && o.parent) n = o.parent.name; return n.replace(/_\d+$/, ''); };
const V3 = THREE.Vector3;

export class Car {
  constructor(type) {
    this.type = type; this.spec = SPEC[type]; this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body);
    this.parts = {}; this.mats = this.makeMats(); this.steerAngle = 0; this.lights = { drl: 1, low: 0, brake: 0, left: 0, right: 0, rev: 0 };
    const steer = [], meshes = []; for (const src of type === 'rs6' ? [lib.rs6.scene, lib.cabin.scene] : [lib.svj.scene]) { src.updateMatrixWorld(true); src.traverse((o) => { if (o.isMesh) meshes.push(o); }); }
    for (const m of meshes) {
      const k = keyOf(m); const c = new THREE.Mesh(m.geometry, this.matFor(k, m.material)); c.name = k; m.matrixWorld.decompose(c.position, c.quaternion, c.scale);
      const [g, cat] = k.split('|'); c.receiveShadow = true; c.castShadow = false;
      (this.parts[k] ||= []).push(c);
      if (g === 'WF' || g === 'WR') continue;
      if (g === 'steer') { c.userData.q0 = c.quaternion.clone(); steer.push(c); }
      if (cat.includes('glass')) c.renderOrder = g === 'body' ? 3 : 5;
      this.body.add(c);
    }
    this.steer = steer; { // rim circle centre from the widest steering part (flat-bottomed rims are not centred on their bounds)
      let b = null, w = 0; for (const o of steer) { o.geometry.computeBoundingBox(); const g = o.geometry.boundingBox, hx = (g.max.x - g.min.x) / 2 * o.scale.x; if (hx > w) { w = hx; b = o; } } const g = b.geometry.boundingBox, hz = (g.max.z - g.min.z) / 2 * b.scale.z, n = new V3(0, 1, 0).applyQuaternion(b.userData.q0).normalize(), up = new V3(0, 1, 0); up.addScaledVector(n, -up.dot(n)).normalize(); this.rim = { n, up, R: w - .0165, c: g.getCenter(new V3()).multiply(b.scale).applyQuaternion(b.quaternion).add(b.position).addScaledVector(up, -(w - hz)) }; for (const o of steer) o.userData.p0 = o.position.clone(); }
    this.paddleSetup(); this.wheels = []; this.buildCorners();
    const pr = lib.proxy.scene.getObjectByName('sh_' + type), sm = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); pr.updateMatrixWorld(true); const sh = new THREE.Mesh(pr.geometry, sm); pr.matrixWorld.decompose(sh.position, sh.quaternion, sh.scale); sh.castShadow = true; sh.name = 'shadowproxy'; sh.renderOrder = -5; const dm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); dm.polygonOffset = true; dm.polygonOffsetFactor = 2; dm.polygonOffsetUnits = 400; sh.customDepthMaterial = dm; this.body.add(sh);
    for (const w of this.wheels) { const c = new THREE.Mesh(new THREE.CylinderGeometry(w.a.T * .96, w.a.T * .96, w.a.W * .74, 28).rotateZ(Math.PI / 2), sm); c.position.x = (w.left ? -1 : 1) * w.a.W * .57; /* well inside the tyre: any closer and the sidewall shadows itself in a ragged ring */ c.castShadow = true; c.name = 'shadowproxy'; c.customDepthMaterial = dm; w.steer.add(c); }
    if (type === 'rs6') this.mats.li.userData.u.uSpan.value.set(.5, .95); this.cluster = new Cluster(type); this.applyScreens();
    this.mirrorSetup(); this.sideSetup(); this.wipers = new Wipers(this);
    this.ambient = new THREE.Color();
  }
  makeMats() {
    const rs = this.type === 'rs6';
    const m = {
      paint: M.paint(), roof: M.paint(), hoodc: M.paint(), trimExt: M.hard({ rough: .14, cc: 1 }), black: M.hard({ color: 0x070708, rough: .16, cc: 1 }), matte: M.hard({ color: 0x161617, rough: .62 }), grille: M.hard({ color: 0x08080a, rough: .3, metal: .3 }),
      badge: M.hard({ color: 0x0c0c0d, rough: .18, metal: .8 }), crest: M.hard({ color: 0xd0a24a, rough: .24, metal: 1 }), icrest: M.hard({ color: 0xd0a24a, rough: .3, metal: 1 }), ibadge: M.hard({ color: 0x0b0b0c, rough: .22, cc: 1 }), red: M.hard({ color: 0x9a0a0c, rough: .25, cc: 1 }), chrome: M.hard({ color: 0x9fa2a6, metal: 1, rough: .1 }), mirror: M.hard({ color: 0xdfe3e6, metal: 1, rough: .02 }), mcap: M.paint(),
      rails: M.hard({ color: 0x0a0a0b, rough: .22, cc: 1 }), exh: M.hard({ metal: 1, rough: .2 }), plate: new THREE.MeshStandardMaterial({ roughness: .45 }),
      glass: M.glass({ opacity: .3, rain: 1 }), glassR: M.glass({ opacity: .6, rain: 1 }), lens: M.glass({ opacity: .08 }), lensR: M.glass({ color: 0x3a0204, opacity: .55 }),
      lf: M.emitter('#e8f1ff', 0x9aa0a6), lr: M.emitter('#ff1206', 0x3a0406), lb: M.emitter('#ff1a08', 0x3a0406), li: M.indicator(), lv: M.emitter('#f4f6ff', 0x88888c), lg: M.emitter('#e8f1ff', 0x9aa0a6), refl: M.hard({ color: 0x5a0508, rough: .2, cc: 1 }),
      cal: M.hard({ rough: .28, cc: 1 }), calm: M.hard({ color: 0x8e9296, metal: 1, rough: .35 }), rimMain: M.hard({ metal: .5, rough: .2 }), rimAcc: M.hard({ metal: .5, rough: .2 }), rimCap: M.hard({ color: 0x0a0a0b, rough: .25, cc: 1 }), bolt: M.hard({ color: 0x9a9da1, metal: 1, rough: .28 }), logo: M.hard({ color: 0xc8cacc, metal: 1, rough: .2 }), tire: M.rubber(),
      letter: new THREE.MeshStandardMaterial({ alphaMap: TX.tyre, transparent: true, roughness: .7, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }),
      paddle: M.hard({ color: 0x0d0d0e, metal: .5, rough: .34 }), disc: M.hard({ color: 0x4a4b4e, metal: .85, rough: .42 }), hat: M.hard({ color: 0x1a1a1c, metal: .5, rough: .5 }), barrel: M.hard({ color: 0x0c0c0d, metal: .6, rough: .35, side: THREE.DoubleSide }),
      seat: null, dash: null, dash2: null, wheel: M.leather({ scale: 9 }), plastic: M.leather({ scale: 11, color: 0x1f1f21 }), gloss: M.hard({ color: 0x060607, rough: .1, cc: 1 }), head: M.leather({ color: 0x3c3c40, scale: 8 }), belt: M.leather({ scale: 14 }), ichrome: M.hard({ color: 0x8c9094, metal: 1, rough: .28 }), trim: M.hard({ rough: .3, cc: 1 }),
      screen: null, engine: null, carpet: M.leather({ color: 0x1b1b1d, scale: 14 }), print: M.emitter('#f2f5f8', 0xd9dcdf), printr: M.emitter('#ff2214', 0xb01810), amb: M.emitter('#ff1a10', 0x050505), metalp: M.hard({ color: 0xa4a8ac, metal: 1, rough: .38 }), stitch: M.hard({ color: 0xa01010, rough: .7 }), perf: M.hard({ color: 0x8d9195, metal: .9, rough: .42 }), fg: M.hard({ color: 0x0a7a2a }), fw: M.hard({ color: 0xe8e8e8 }), fr: M.hard({ color: 0xb00c10 }),
    };
    m.head.userData.u.uAlc.value = 1; m.seat = M.leather({ scale: 7 }); m.dash = M.leather({ scale: 8 }); m.dash2 = M.leather({ scale: 8 }); m.panel = M.leather({ scale: 8 });
    m.plastic.sheen = 0; m.perf.userData.u.uCarb.value = 5; for (const k of ['paint', 'roof', 'black', 'trimExt', 'matte', 'glass']) { m[k].side = THREE.DoubleSide; } m.glass.forceSinglePass = true; /* or three.js prepares this material again twice per picture */ void rs; return m;
  }
  matFor(k, src) {
    const m = this.mats, [g, c] = k.split('|');
    if (g === 'body') return { paint: m.paint, accent: m.trimExt, carbon: m.trimExt, gloss: m.black, grille: m.grille, chrome: m.badge, badge: m.badge, crest: m.crest, badge_red: m.red, wintrim: m.black, mirrorcap: m.mcap, mirror: m.mirror, plastic: m.matte, dark: m.matte, reflector: m.refl, light_front: m.lf, light_rear: m.lr, light_brake: m.lb, light_ind: m.li, light_fog: m.lg, light_rev: m.lv, glass_light: m.lens, glass_red: m.lensR, lens: m.mirror, flag_g: m.fg, flag_w: m.fw, flag_r: m.fr }[c] || m.matte;
    if (g === 'hood') return this.type === 'svj' ? m.hoodc : m.paint; if (g === 'spoiler') return m.paint; if (g === 'roof') return m.roof; if (g === 'ehood') return c === 'paint' ? m.paint : m.trimExt; if (g === 'wing') return m.trimExt; if (g === 'rails') return m.rails;
    if (g === 'roofpanel') return c === 'paint' ? m.roof : c === 'leather' ? m.head : c === 'metal' ? m.ichrome : m.black;
    if (g === 'glassF') return m.glass; if (g.startsWith('glass')) return m.glassR; if (g.startsWith('exh') || c === 'exhaust') return m.exh; if (g.startsWith('kit')) return c === 'gloss' ? m.black : m.trimExt; if (g.startsWith('plate')) return m.plate;
    if (g === 'WF' || g === 'WR') return c === 'caliper' ? m.cal : m.calm;
    if (g === 'seats' && c === 'metal') return m.trim;
    const map = src.map || null, at = (n, scale) => { if (!map) return m[n]; const key = n + 'M'; if (!m[key]) { map.anisotropy = maxAniso; m[key] = M.leather({ map, scale, atlas: this.type === 'svj' }); (this.mapped ||= {})[key] = n; } return m[key]; };
    if (g === 'seats') return at('seat', 7); if (g === 'steer') return { crest: m.icrest, badge: m.ibadge, chrome: m.ichrome, gloss: m.gloss, plastic: m.plastic, print: m.print, printr: m.printr }[c] || (c === 'screen' ? this.screenMat(src) : at('wheel', 9));
    if (g === 'int') {
      if (c === 'screen') return this.screenMat(src);
      if (c === 'engine') return m.engine ||= new THREE.MeshStandardMaterial({ map: src.map, roughness: .4, metalness: .35 });
      return { plastic: m.plastic, gloss: m.gloss, leather: at('dash', 8), leather2: m.dash2, headliner: m.head, belt: m.belt, chrome: m.ichrome, metal: m.trim, trim: m.trim, mesh: m.grille, carpet: m.carpet, mirror: m.mirror, print: m.print, printr: m.printr, amb: m.amb, metalp: m.metalp, stitch: m.stitch, perf: m.perf }[c] || m.plastic;
    }
    return m.matte;
  }
  screenMat(src) {
    if (this.mats.screen) return this.mats.screen; const map = src.map; map.anisotropy = maxAniso; const off = () => ({ value: new THREE.Vector4(9, 9, 10, 10) });
    const u = this.su = { tG: { value: null }, tM: { value: null }, tA: { value: null }, tP: { value: null }, uRG: off(), uRM: off(), uRA: off(), uPS: { value: PRINT.map((p) => new THREE.Vector4(...p[0])) }, uPD: { value: PRINT.map(() => new THREE.Vector4()) }, uPrint: { value: 0 } };
    const m = this.mats.screen = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: .10, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1 });
    u.uIn = { value: 1 }; m.userData.u = u;
    return patch(m, { key: 'screen', cabin: 1, uniforms: u, head: `uniform sampler2D tG,tM,tA,tP; uniform vec4 uRG,uRM,uRA,uPS[${PRINT.length}],uPD[${PRINT.length}]; uniform float uPrint;
bool inR(vec2 uv,vec4 r){ return all(greaterThan(uv,r.xy))&&all(lessThan(uv,r.zw)); }
// explicit gradients: no mip seams where two source rectangles meet
vec3 samp(sampler2D t,vec2 uv,vec4 r,vec4 d){ vec2 k=(d.zw-d.xy)/(r.zw-r.xy); return textureGrad(t,d.xy+(uv-r.xy)*k,dFdx(uv)*k*.6,dFdy(uv)*k*.6).rgb; }`,
      emissive: `vec2 eu=vEmissiveMapUv; const vec4 FULL=vec4(0.,0.,1.,1.); vec3 em=uPrint>.5?vec3(0.):max(texture2D(emissiveMap,eu).rgb-.012,0.);
if(uPrint>.5) for(int i=0;i<${PRINT.length};i++) if(inR(eu,uPS[i])){ vec3 pr=samp(tP,eu,uPS[i],uPD[i]); float lum=max(pr.r,max(pr.g,pr.b)); diffuseColor.rgb=pr*.55; em=pr*smoothstep(.75,.95,lum)*.22; roughnessFactor=i==0?.34:.12; }
if(inR(eu,uRG)) em=samp(tG,eu,uRG,FULL); if(inR(eu,uRM)) em=samp(tM,eu,uRM,FULL); if(inR(eu,uRA)) em=samp(tA,eu,uRA,FULL); totalEmissiveRadiance=em*emissive;` });
  }
  applyScreens() {
    if (!this.su) return; const c = this.cluster, u = this.su; u.tG.value = c.gauge.tex; u.tM.value = c.map.tex; u.tA.value = (c.aux || c.map).tex; u.tP.value = (c.print || c.map).tex;
    // rects in glTF uv space (v grows downwards in the image; artwork is stored upside-down)
    if (this.type === 'rs6') { u.uRG.value.set(.020, .848, .345, .992); u.uRM.value.set(.046, .688, .337, .822); u.uRA.value.set(0, .395, .378, .724); u.uPrint.value = 1; PRINT.forEach(([, d], i) => u.uPD.value[i].set(d[0] / 2048, 1 - d[3] / 512, d[2] / 2048, 1 - d[1] / 512)); } else { u.uRG.value.set(.010, .006, .993, .392); u.uRM.value.set(0, .731, .552, .929); }
  }
  buildCorners() {
    const s = this.spec; const rims = lib.rims.scene; this.rimSrc = {}; rims.updateMatrixWorld(true); rims.traverse((o) => { if (o.isMesh) (this.rimSrc[keyOf(o).split('|')[0]] ||= []).push(o); });
    for (const [ax, left] of [['f', 1], ['f', 0], ['r', 1], ['r', 0]]) {
      const a = s[ax], hub = new THREE.Group(), steer = new THREE.Group(), spin = new THREE.Group(), side = left ? 1 : -1;
      hub.position.set(a.x * side, a.y, a.z); hub.add(steer); steer.add(spin); this.root.add(hub);
      const face = new THREE.Group(); if (!left) face.rotation.y = Math.PI; spin.add(face);
      for (const c of this.parts[ax === 'f' ? 'WF|caliper' : 'WR|caliper'] || []) this.addCal(steer, c, a, left); for (const c of this.parts[ax === 'f' ? 'WF|calmetal' : 'WR|calmetal'] || []) this.addCal(steer, c, a, left);
      // tyre: remap radii so the bead meets the rim
      const w = { ax, left, a, hub, steer, spin, face, rim: null }; const rin = a.R / a.T;
      for (const o of this.rimSrc.tire) { const g = o.geometry.clone(), p = g.attributes.position, n = p.count, arr = new Float32Array(n * 3); const let_ = keyOf(o).endsWith('letter'); const v = new V3();
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); const r = Math.hypot(v.y, v.z), r2 = lerp(rin - .012, 1, clamp((r - .835) / .165, 0, 1)), k = r2 / r * a.T; arr[i * 3] = v.x * (let_ ? a.T * .62 : a.W / .977) + (let_ ? .002 : 0); arr[i * 3 + 1] = v.y * k; arr[i * 3 + 2] = v.z * k * (let_ ? -1 : 1); } /* the lettering reads backwards in the source: mirror it, faces included */
        if (let_) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } }
        g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, let_ ? this.mats.letter : this.mats.tire); m.receiveShadow = true; if (let_) { m.renderOrder = 2; w.letter = m; } face.add(m);
        if (let_) { // the source tyre has no outer sidewall under the lettering, only a hole: close it with rubber of the same shape, tucked under the tread edge
          const q = g.clone(), a2 = q.attributes.position.array; for (let i = 0; i < a2.length; i += 3) { const r = Math.hypot(a2[i + 1], a2[i + 2]) / a.T, k = 1 + .012 * smooth(.905, .925, r); a2[i] -= .0026 + .002 * smooth(.905, .925, r); a2[i + 1] *= k; a2[i + 2] *= k; } const wall = new THREE.Mesh(q, this.mats.tire); wall.receiveShadow = true; face.add(wall); } }
      const hot = w.disc = M.hard({ color: 0x4a4b4e, metal: .85, rough: .42 }), brake = new THREE.Group(); if (!left) brake.rotation.y = Math.PI; spin.add(brake);
      for (const o of this.rimSrc.disc) { const m = new THREE.Mesh(o.geometry, keyOf(o).endsWith('hat') ? this.mats.hat : hot); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld).premultiply(new THREE.Matrix4().makeScale(s.disc * .55, s.disc, s.disc)).premultiply(new THREE.Matrix4().makeTranslation(s.discX - a.x, 0, 0)); brake.add(m); }
      this.wheels.push(w);
    }
  }
  addCal(steer, c, a, left) { const m = new THREE.Mesh(c.geometry, c.material); const h = new THREE.Group(); m.position.copy(c.position).sub(new V3(a.x, a.y, a.z)); m.quaternion.copy(c.quaternion); m.scale.copy(c.scale); h.add(m); if (!left) h.scale.x = -1; steer.add(h); }
  setRim(id) {
    if (this.rimId === id) return; this.rimId = id; const src = this.rimSrc[id] || this.rimSrc.rs; let depth = 0;
    const bb = new THREE.Box3(); for (const o of src) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); depth = Math.max(depth, -bb.min.x); }
    for (const w of this.wheels) {
      if (w.rim) w.face.remove(w.rim); w.rim = new THREE.Group(); const R = w.a.R, W = w.a.W; const sx = depth > .6 ? Math.min(R * 1.05, (W - .015) / depth) : R;
      for (const o of src) { const role = keyOf(o).split('|')[1]; const m = new THREE.Mesh(o.geometry, { main: this.mats.rimMain, accent: this.mats.rimAcc, cap: this.mats.rimCap, bolt: this.mats.bolt, logo: this.mats.logo }[role] || this.mats.rimMain); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld).premultiply(new THREE.Matrix4().makeScale(sx, R, R)); m.receiveShadow = true; w.rim.add(m); }
      if (depth < .6) { const pts = [[1, -.004], [.985, -.012], [.955, -.05], [.93, -.09], [.9, -.12], [.9, -W + .03], [.96, -W + .012], [1, -W + .004]].map(([r, x]) => new THREE.Vector2(r * R, x)); const g = new THREE.LatheGeometry(pts, 72); g.rotateZ(-Math.PI / 2); const m = new THREE.Mesh(g, this.mats.barrel); m.receiveShadow = true; w.rim.add(m); }
      w.rim.position.x = -.006; w.face.add(w.rim);
    }
  }
  bodyHex(cfg) { const L = PAINTS[this.type]; return cfg.custom || byId(L, cfg.paint).c; }
  apply(cfg) {
    this.cfg = cfg; const m = this.mats, P = byId(PAINTS[this.type], cfg.paint), hex = cfg.custom || P.c, fin = cfg.finish || P.f, c2 = cfg.custom ? null : P.c2;
    M.setPaint(m.paint, hex, fin, c2); const lay = (mat, v) => v === 'carbone' ? M.setPaint(mat, 'carbon', fin) : v === 'forge' ? M.setPaint(mat, 'forged', fin) : v === 'noir' ? M.setPaint(mat, '#060607', 'uni') : M.setPaint(mat, hex, fin, c2);
    lay(m.roof, cfg.pack === 's63' ? 'carbone' : cfg.roof); lay(m.hoodc, cfg.pack === 's63' ? 'carbone' : 'body'); lay(m.mcap, cfg.mirrors);
    M.setHard(m.trimExt, byId(TRIM_EXT, cfg.trimExt), hex); if (cfg.trimExt === 'body') { m.trimExt.metalness = m.paint.metalness; m.trimExt.roughness = m.paint.roughness; m.trimExt.clearcoat = m.paint.clearcoat; m.trimExt.clearcoatRoughness = m.paint.clearcoatRoughness; }
    M.setHard(m.badge, cfg.badge === 'chrome' ? { c: '#b9bcc0', m: 1, r: .12 } : { c: '#0b0b0c', m: .4, r: .2 }, hex);
    M.setHard(m.rimMain, byId(RIM_COL, cfg.rimMain), hex); M.setHard(m.rimAcc, byId(RIM_COL, cfg.rimAcc), hex); if (cfg.rim === 'bbs' && cfg.rimAcc === cfg.rimMain) M.setHard(m.rimAcc, byId(RIM_COL, 'poli'), hex);
    M.setHard(m.cal, byId(CALIPERS, cfg.caliper), hex); const tt = byId(TIRE_TXT, cfg.tire); m.letter.color.set(tt.c || '#2b2b2c'); m.letter.roughness = tt.c ? .7 : .45; /* no colour: the same marks, moulded in black */
    M.setHard(m.exh, byId(EXH, cfg.exh), hex); m.glassR.opacity = byId(TINT, cfg.tint).v; m.glass.opacity = .16;
    this.setRim(cfg.rim);
    const L = byId(LEATHER, cfg.leather).c, A = byId(LEATHER, cfg.accent).c, S = byId(LEATHER, cfg.stitch).c; const L2 = (mat, hexc, mode) => mat && M.setLeather(mat, hexc, S, A, mode);
    L2(m.seat, L, cfg.seat); L2(m.seatM, L, cfg.seat); L2(m.dash, L, 'lisse'); L2(m.dashM, L, 'lisse'); L2(m.dash2, L, 'lisse'); if (this.type === 'svj') m.head.color.set('#29292b'); /* black alcantara, like the pillars */ L2(m.wheel, byId(LEATHER, cfg.wheel).c, cfg.seat === 'alcan' ? 'alcan' : 'lisse'); L2(m.wheelM, byId(LEATHER, cfg.wheel).c, cfg.seat === 'alcan' ? 'alcan' : 'lisse');
    L2(m.belt, byId(BELTS, cfg.belts).c, 'lisse'); M.setHard(m.trim, byId(TRIMS, cfg.trim), hex);
    m.stitch.color.set(S); const am = byId(AMBIENT, cfg.ambient).c; this.ambient.set(am || '#000'); m.amb.emissive.set(am || '#000'); this.ambientOn = am ? 1 : 0;
    m.lf.emissive.set(cfg.drl === 'jaune' ? '#ffc21a' : cfg.drl === 'bleu' ? '#8fb4ff' : cfg.drl === 'rouge' ? '#ff2010' : '#e8f1ff'); m.lg.emissive.copy(m.lf.emissive);
    // packs
    const v = (k, on) => { for (const o of this.parts[k] || []) o.visible = on; }, pk = cfg.pack;
    if (this.type === 'rs6') { const kits = { abt: pk === 'abt', mtm: pk === 'mtm', gt: pk === 'gt' }; for (const k in kits) { v(`kit_${k}|carbon`, kits[k]); v(`kit_${k}|exhaust`, kits[k]); } v('exh_stock|exhaust', !(kits.abt || kits.mtm)); }
    else { const g = pk === 'gintani', r = pk === 'roadster'; v('kit_gintani|carbon', g); v('kit_gintani|exhaust', g); v('exh_stock|exhaust', !g); v('kit_roadster|gloss', r); for (const c of ['paint', 'leather', 'gloss', 'metal']) v('roofpanel|' + c, !r); }
    this.body.position.y = -(cfg.height || 0) / 100; this.setPlate(cfg.plate, cfg.plateStyle || 'mc');
    this.power = byId(PACKS[this.type], pk);
  }
  setPlate(txt, style) {
    const k = txt + style; if (this.plateKey === k) return; this.plateKey = k; const c = this.pc ||= Object.assign(document.createElement('canvas'), { width: 1024, height: 224 }), x = c.getContext('2d');
    x.fillStyle = '#eceae4'; x.fillRect(0, 0, 1024, 224); x.strokeStyle = '#1a1a1c'; x.lineWidth = 6; x.strokeRect(7, 7, 1010, 210); let l = 30, col = '#101014';
    const band = (cc, f) => { x.fillStyle = '#0b3aa8'; x.fillRect(10, 10, 96, 204); x.fillStyle = '#f5d000'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; x.beginPath(); x.arc(58 + Math.cos(a) * 28, 70 + Math.sin(a) * 28, 4.5, 0, 7); x.fill(); } x.fillStyle = '#fff'; x.font = 'bold 58px "Arial Narrow",Arial,sans-serif'; x.textAlign = 'center'; x.fillText(cc, 58, 188); l = 120; void f; };
    if (style === 'mc') { col = '#12389a'; x.fillStyle = '#c8102e'; x.beginPath(); x.moveTo(34, 38); x.lineTo(122, 38); x.lineTo(122, 120); x.quadraticCurveTo(118, 168, 78, 188); x.quadraticCurveTo(38, 168, 34, 120); x.fill(); x.fillStyle = '#fff'; for (let j = 0; j < 7; j++) for (let i = 0; i < 4; i++) { const px = 45 + i * 22, py = 52 + j * 20; if (py > 160 && (i === 0 || i === 3)) continue; x.beginPath(); x.moveTo(px, py - 10); x.lineTo(px + 7, py); x.lineTo(px, py + 10); x.lineTo(px - 7, py); x.fill(); } l = 140; }
    else if (style === 'fr') band('F'); else if (style === 'de') band('D'); else if (style === 'ae') { x.fillStyle = '#b3131b'; x.font = 'bold 44px Arial'; x.textAlign = 'left'; x.fillText('DUBAI', 24, 128); l = 190; } else if (style === 'ch') { x.fillStyle = '#d8151d'; x.fillRect(28, 60, 90, 104); x.fillStyle = '#fff'; x.fillRect(64, 78, 18, 68); x.fillRect(39, 103, 68, 18); l = 140; }
    x.fillStyle = col; x.textAlign = 'center'; x.textBaseline = 'middle'; let s = 176; const t = (txt || '').toUpperCase().slice(0, 9); do { x.font = `700 ${s}px "DIN Condensed","Arial Narrow","Roboto Condensed",Arial,sans-serif`; s -= 6; } while (x.measureText(t).width > 1000 - l - 20 && s > 40); x.fillText(t, (l + 1004) / 2, 120); x.textBaseline = 'alphabetic';
    if (!this.mats.plate.map) { const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = maxAniso; tx.flipY = false; this.mats.plate.map = tx; this.mats.plate.needsUpdate = true; } this.mats.plate.map.needsUpdate = true;
  }
  /** The shift paddles come welded into the steering meshes. Cut them out as parts of their own. On the RS6 they turn with the wheel, on the SVJ they are fixed to the column. */
  paddleSetup() {
    const R = this.rim, v = new V3(), M = new THREE.Matrix4(), out = this.paddles = []; for (const o of [...this.steer]) {
      const g = o.geometry, p = g.attributes.position, n = p.count, ix = g.index ? g.index.array : Uint32Array.from({ length: n }, (_, i) => i), par = Uint32Array.from({ length: n }, (_, i) => i), f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, key = new Map(), P = new Float32Array(n * 3); M.compose(o.position, o.quaternion, o.scale);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M).sub(R.c); v.toArray(P, i * 3); const k = `${Math.round(v.x * 2e4)},${Math.round(v.y * 2e4)},${Math.round(v.z * 2e4)}`, q = key.get(k); if (q === undefined) key.set(k, i); else par[f(i)] = f(q); } for (let i = 0; i < ix.length; i += 3) { par[f(ix[i])] = f(ix[i + 1]); par[f(ix[i + 1])] = f(ix[i + 2]); }
      const box = new Map(); for (let i = 0; i < n; i++) { const r = f(i); let b = box.get(r); if (!b) box.set(r, b = { n: 0, x0: 9, x1: -9, y0: 9, y1: -9, z1: -9 }); b.n++; b.x0 = Math.min(b.x0, P[i * 3]); b.x1 = Math.max(b.x1, P[i * 3]); b.y0 = Math.min(b.y0, P[i * 3 + 1]); b.y1 = Math.max(b.y1, P[i * 3 + 1]); b.z1 = Math.max(b.z1, P[i * 3 + 2]); }
      const ids = [...box].filter(([, b]) => b.n > 100 && b.n < 400 && b.x0 * b.x1 > 0 && Math.min(Math.abs(b.x0), Math.abs(b.x1)) > .05 && b.x1 - b.x0 > .08 && b.y1 - b.y0 > .09 && b.y0 > -.04 && b.z1 > .02); if (ids.length !== 2) continue;
      const rest = [], cut = new Map(ids.map(([r]) => [r, []])); for (let i = 0; i < ix.length; i += 3) (cut.get(f(ix[i])) || rest).push(ix[i], ix[i + 1], ix[i + 2]);
      for (const [r, b] of ids) { const gg = new THREE.BufferGeometry(); for (const a in g.attributes) gg.setAttribute(a, g.attributes[a]); gg.setIndex(cut.get(r)); const m = new THREE.Mesh(gg, this.type === 'svj' ? this.mats.paddle : o.material), left = b.x0 > 0; m.name = 'steer|paddle'; m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); m.receiveShadow = true; m.userData = { q0: o.userData.q0.clone(), p0: o.position.clone(), hinge: left ? b.x0 : b.x1, k: 0, v: 0 }; this.body.add(m); out[left ? 0 : 1] = m; if (this.type === 'rs6') this.steer.push(m); }
      if (rest.length) { const gg = new THREE.BufferGeometry(); for (const a in g.attributes) gg.setAttribute(a, g.attributes[a]); gg.setIndex(rest); o.geometry = gg; } else { o.visible = false; } break;
    }
  }
  /** A finger pulls the right paddle to go up, the left one to go down. */
  pull(up) { const m = this.paddles[up ? 1 : 0]; if (m) m.userData.k = 1; }
  /** Paddles spring back once released: eight millimetres of travel at the tip, towards the driver. */
  paddleStep(dt) { const R = this.rim, q = this._pq ||= new THREE.Quaternion(), u = this._pu ||= new V3(); for (const m of this.paddles) { if (!m) continue; const d = m.userData, to = d.k > .35 ? 1 : 0; d.k = Math.max(0, d.k - dt * 5); d.v += (to - d.v) * (1 - Math.exp(-(to ? 60 : 32) * dt)); if (this.type === 'svj') { m.quaternion.copy(d.q0); m.position.copy(d.p0); } if (d.v < .002) continue; const a = d.v * .085 * Math.sign(d.hinge); u.copy(R.up); if (this.type === 'rs6') u.applyAxisAngle(R.n, this.steerAngle); const h = this._ph ||= new V3(); h.set(d.hinge, 0, 0); if (this.type === 'rs6') h.applyAxisAngle(R.n, this.steerAngle); h.add(R.c); q.setFromAxisAngle(u, a); m.quaternion.premultiply(q); m.position.sub(h).applyQuaternion(q).add(h).addScaledVector(R.n, d.v * .002); } }
  /** Steering wheel rotation in radians, positive = left. */
  setSteer(a) { this.steerAngle = a; const q = this._q ||= new THREE.Quaternion(); q.setFromAxisAngle(this.rim.n, a); for (const o of this.steer) { o.quaternion.copy(q).multiply(o.userData.q0); o.position.copy(o.userData.p0).sub(this.rim.c).applyQuaternion(q).add(this.rim.c); } }
  /** Discs glow from about 500 degrees: dull red, then cherry, then orange. t: temperatures from the simulation, FL FR RL RR. */
  heat(t) { for (let i = 0; i < 4; i++) { const m = this.wheels[i].disc, k = clamp((t[i] - 480) / 520, 0, 1); m.emissive.setRGB(1, .015 + .22 * k * k, .003 + .03 * k * k * k); m.emissiveIntensity = k * k * 6 + k * .4; } }
  /** Interior mirror showing a real rear view (render target filled by the main loop). */
  mirrorSetup() {
    const rt = this.mirrorRT = new THREE.WebGLRenderTarget(Q.id === 'low' ? 512 : 1024, Q.id === 'low' ? 150 : 300, { type: THREE.HalfFloatType, samples: 0 }); rt.texture.minFilter = THREE.LinearFilter; const c = this.type === 'rs6' ? { p: [0, 1.227, .572], w: .236, h: .062 } : null; let mesh; if (c) { const sh = new THREE.Shape(), w = c.w / 2, h = c.h / 2, r = .028; sh.moveTo(-w + r, -h); sh.lineTo(w - r, -h); sh.quadraticCurveTo(w, -h, w, -h + r); sh.lineTo(w, h - r); sh.quadraticCurveTo(w, h, w - r, h); sh.lineTo(-w + r, h); sh.quadraticCurveTo(-w, h, -w, h - r); sh.lineTo(-w, -h + r); sh.quadraticCurveTo(-w, -h, -w + r, -h); mesh = new THREE.Mesh(new THREE.ShapeGeometry(sh, 8)); mesh.position.set(...c.p); this.body.add(mesh); mesh.name = 'int|mirrorglass'; } else mesh = (this.parts['int|mirror'] || [])[0]; if (!mesh) return; this.mirrorMesh = mesh;
    mesh.geometry.computeBoundingBox(); const bb = mesh.geometry.boundingBox.clone(); const u = { tMir: { value: rt.texture }, uBB: { value: new THREE.Vector4(bb.min.x, bb.min.y, bb.max.x, bb.max.y) } }; mesh.material = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: u, vertexShader: 'varying vec2 q; uniform vec4 uBB; void main(){ q=(position.xy-uBB.xy)/(uBB.zw-uBB.xy); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `varying vec2 q; uniform sampler2D tMir; void main(){ gl_FragColor=vec4(texture2D(tMir,clamp(${c ? 'vec2(1.-q.x,q.y)' : 'q'},0.,1.)).rgb*.82,1.); }` }); if (c) { const e = this.spec.eye, d = new V3(...e).sub(mesh.position).normalize(), o = new V3(0, .02, -1).normalize(); mesh.lookAt(mesh.position.clone().add(d.add(o).normalize())); }
  }
  /** Door mirrors: the glass looks up a rear view by the direction it reflects, so what it shows moves with the driver's head. Slightly convex, as on the road. */
  sideSetup() {
    const m = (this.parts['body|mirror'] || [])[0]; if (!m) return; if (this.type === 'svj') m.position.z -= .004; /* the model has a chrome backing over its glass */ const p = m.geometry.attributes.position, v = new V3(), M = new THREE.Matrix4().compose(m.position, m.quaternion, m.scale), B = [new THREE.Box3(), new THREE.Box3()]; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); B[v.x > 0 ? 0 : 1].expandByPoint(v); } if (B[0].isEmpty() || B[1].isEmpty()) return;
    const hd = Q.id === 'ultra' || Q.id === 'cine', eye = new V3(...this.spec.eye), S = this.sides = B.map((b, i) => { const c = b.getCenter(new V3()), sg = i ? -1 : 1, F = new V3(sg * .13, -.045, -1).normalize(), R = new V3().crossVectors(F, new V3(0, 1, 0)).normalize(), U = new V3().crossVectors(R, F), n = eye.clone().sub(c).normalize().add(F).normalize(); return { c, F, R, U, n, rt: new THREE.WebGLRenderTarget(hd ? 768 : 512, hd ? 480 : 320, { type: THREE.HalfFloatType, samples: 0 }), at: c.clone().addScaledVector(F, .05).add(new V3(sg * .03, 0, 0)) }; });
    this.sideFov = 34; const ty = Math.tan(this.sideFov * Math.PI / 360), pair = (k) => ({ value: S.map((s) => s[k]) }), mat = this.sideMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { tA: { value: S[0].rt.texture }, tB: { value: S[1].rt.texture }, uC: pair('c'), uF: pair('F'), uR: pair('R'), uU: pair('U'), uN: pair('n'), uEye: { value: new V3() }, uT: { value: new THREE.Vector2(ty * 1.6, ty) }, uM: { value: M } }, vertexShader: 'varying vec3 b; uniform mat4 uM; void main(){ b=(uM*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `varying vec3 b; uniform sampler2D tA,tB; uniform vec3 uC[2],uF[2],uR[2],uU[2],uN[2],uEye; uniform vec2 uT;
      void main(){ int i=b.x>0.?0:1; vec3 C=i==0?uC[0]:uC[1],F=i==0?uF[0]:uF[1],R=i==0?uR[0]:uR[1],U=i==0?uU[0]:uU[1],N=i==0?uN[0]:uN[1]; vec3 d=b-C; d-=N*dot(d,N); vec3 n=normalize(N+d/1.4); vec3 r=reflect(normalize(b-uEye),n); float z=max(dot(r,F),.05); vec2 u=vec2(dot(r,R),dot(r,U))/(z*uT)*.5+.5; vec2 q=clamp(u,.002,.998); vec3 c=i==0?texture2D(tA,q).rgb:texture2D(tB,q).rgb; float e=smoothstep(.0,.03,min(min(u.x,1.-u.x),min(u.y,1.-u.y))+.03); gl_FragColor=vec4(c*vec3(.74,.77,.80)*mix(.25,1.,e),1.); }` }); m.userData.plain = m.material; this.sideMesh = m; void mat;
    for (const k in this.parts) if (/^body\|(paint|accent|gloss|plastic|wintrim|carbon|dark|badge)$/.test(k)) for (const o of this.parts[k]) o.layers.enable(2); for (const w of this.wheels) w.hub.traverse((o) => o.layers.enable(2));
  }
  /** Inside, the glass shows the rendered rear view. From outside it reflects the surroundings like the rest of the body. */
  /** Panes seen from the seat or from outside. */
  seat(on) { for (const k of ['glass', 'glassR']) this.mats[k].userData.u.uSeat.value = on ? 1 : 0; }
  sideMode(inside, cam) { const m = this.sideMesh; if (!m) return; const mat = inside ? this.sideMat : m.userData.plain; if (m.material !== mat) m.material = mat; if (inside) this.sideMat.uniforms.uEye.value.copy(cam).applyMatrix4((this._bi ||= new THREE.Matrix4()).copy(this.body.matrixWorld).invert()); }
  updateLights(night) {
    const l = this.lights, m = this.mats, k = lerp(1, .55, night); m.lf.emissiveIntensity = (l.drl * 5 + l.low * 12 + (l.high || 0) * 14) * k; m.lg.emissiveIntensity = l.low * 6 * k; m.lr.emissiveIntensity = (l.low * 1.6 + l.brake * 8) * k; m.lb.emissiveIntensity = l.brake * 12 * k; m.li.emissiveIntensity = Math.max(l.left, l.right) * 9 * k; m.li.userData.u.uSide.value.set(l.left, l.right); m.li.userData.u.uSweep.value = this.type === 'rs6' ? l.sweep ?? 1 : 1; m.lv.emissiveIntensity = l.rev * 6 * k;
    G.uAmb.value.copy(this.ambient).multiplyScalar(lerp(0, .055, night)); const cab = this.spec.cab; G.uCabA.value.set(...cab.a); G.uCabC.value.set(this.cfg?.pack === 'roadster' ? -9 : cab.c[0], ...cab.c.slice(1)); m.screen.emissiveIntensity = lerp(2.4, .42, night); m.print.emissiveIntensity = lerp(.10, .34, night); m.printr.emissiveIntensity = lerp(.7, .5, night); m.amb.emissiveIntensity = this.ambientOn * lerp(1.6, 1.1, night);
  }
  setInterior(on) { for (const k in this.parts) if (/^(int|seats)\|/.test(k)) for (const o of this.parts[k]) o.visible = on || !/engine/.test(k); }
}
export { lib as carLib };
