// Villa garage: concrete / wood / glass room with LED hexagon ceiling, reflective floor and contact shadows.
import { THREE, G, TX, Q, patch, maxAniso } from './core.js';
import { carLib } from './car.js';
const BX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Box with rounded edges: no real object has a mathematically sharp corner. */
function RB(w, h, d, r = .006) { const x = w / 2 - r, y = h / 2 - r, s = new THREE.Shape([[-x, -y], [x, -y], [x, y], [-x, y]].map((p) => new THREE.Vector2(...p))); const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3 }); g.translate(0, 0, -d / 2 + r); return g; }
export const DIM = { w: 17, d: 13, h: 3.7 };
function triMat(name, o = {}) {
  const u = { tD: { value: TX[name + '_d'] }, tN: { value: TX[name + '_n'] }, tR: { value: TX[name + '_r'] }, uS: { value: o.scale || .35 }, uT: { value: new THREE.Color(o.tint || '#ffffff') }, uDe: { value: o.desat || 0 } };
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 1, metalness: 0 }); m.userData.u = u;
  return patch(m, { key: 'tri', uniforms: u, head: `uniform sampler2D tD,tN,tR; uniform float uS,uDe; uniform vec3 uT; vec2 wuv(vec3 p,vec3 n){ vec3 a=abs(n); return a.x>a.y&&a.x>a.z?p.zy:(a.y>a.z?p.xz:p.xy); }`,
    color: `vec2 wv=wuv(vWPos,vONor)*uS; vec3 td=texture2D(tD,wv).rgb; diffuseColor.rgb*=mix(td,vec3(dot(td,vec3(.333))),uDe)*uT;`, rough: `roughnessFactor*=texture2D(tR,wv).g;`,
    normal: `{ vec3 t=texture2D(tN,wv).xyz*2.-1.; vec3 a=abs(vONor); vec3 on=a.x>a.y&&a.x>a.z?vec3(sign(vONor.x),t.y,t.x):(a.y>a.z?vec3(t.x,sign(vONor.y),t.y):vec3(t.xy,sign(vONor.z))); on=mix(vONor,on,.8); normal=normalize((viewMatrix*vec4(on,0.)).xyz); }` });
}
export class Garage {
  constructor(kit) {
    this.kit = kit; const g = this.group = new THREE.Group(); g.name = 'garage'; const { w, d, h } = DIM; const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; m.castShadow = true; g.add(m); return m; };
    this.env = null; this.mats = [];
    const conc = triMat('wall', { scale: .25, tint: '#f2f1ee', desat: .8 }), wood = triMat('oak', { scale: .9, tint: '#b7a996', desat: .5 }), stone = new THREE.MeshStandardMaterial({ color: 0x141415, roughness: .95 }); const black = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: .38, metalness: .6 }); const plaster = new THREE.MeshStandardMaterial({ color: 0x2e2f32, roughness: .9 });
    this.mats.push(conc, wood, stone, black, plaster);
    // floor with planar reflection
    this.refl = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.hd ? 4 : Q.id === 'medium' ? 2 : 0 }); this.refl.texture.generateMipmaps = true; this.refl.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const fu = this.fu = { tRef: { value: this.refl.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uRefK: { value: 1 }, tCon: { value: null }, uConM: { value: new THREE.Matrix4() }, tD: { value: TX.floor_d }, tR: { value: TX.floor_r }, tN: { value: TX.floor_n }, uConK: { value: 1 } };
    const fm = this.floorMat = patch(new THREE.MeshStandardMaterial({ color: 0x9b9a97, roughness: .32, metalness: 0 }), { key: 'garagefloor', uniforms: fu, head: 'uniform sampler2D tRef,tCon,tD,tR,tN; uniform vec2 uRes; uniform float uRefK,uConK; uniform mat4 uConM;',
      color: `vec2 fv=vWPos.xz*.24; vec3 ft=texture2D(tD,fv).rgb; diffuseColor.rgb*=mix(vec3(dot(ft,vec3(.333))),ft,.5)*1.25; vec4 cq=uConM*vec4(vWPos,1.); vec2 cu=cq.xy/cq.w*.5+.5; float con=(min(cu.x,cu.y)>0.&&max(cu.x,cu.y)<1.)?texture2D(tCon,cu).r:0.; con*=uConK; vec2 jt=abs(fract(vWPos.xz/4.25+.5)-.5)*4.25; vec2 jw=max(fwidth(vWPos.xz),vec2(1e-4)); vec2 jj2=(1.-smoothstep(vec2(.004),vec2(.004)+jw*1.5,jt))*clamp(.008/jw,0.,1.); float jl=max(jj2.x,jj2.y); diffuseColor.rgb*=1.-jl*.8;`,
      rough: `float fr=texture2D(tR,fv*1.7).g; roughnessFactor=mix(.16,.42,fr);`,
      after: `reflectedLight.indirectDiffuse*=1.-con*.93; reflectedLight.directDiffuse*=1.-con*.5; reflectedLight.directSpecular*=.05; reflectedLight.indirectSpecular*=mix(.8,.12,uRefK)*(1.-con*.6);`,
      out: `{ vec3 vd=normalize(vViewPosition); float nv=saturate(dot(normal,vd)); vec2 suv=gl_FragCoord.xy/uRes; suv.y=1.-suv.y; vec2 jj=(texture2D(tN,fv*2.).xy-.5)*.004; float lod=clamp(fr*2.6-.7,0.,3.); float rr=exp2(lod)*1.5*uRes.y/1080., a0=6.283*fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588238,vec2(.06711056,.00583715)))); vec3 rc=vec3(0.); for(int i=0;i<12;i++){ float q=sqrt((float(i)+.5)/12.),an=a0+float(i)*2.39996; rc+=min(textureLod(tRef,suv+jj+vec2(cos(an),sin(an)*1.7)*q*rr/uRes,max(0.,lod-.5)).rgb,vec3(5.)); } rc/=12.; float F=.045+.75*pow(1.-nv,4.2); outgoingLight+=rc*F*uRefK*(1.-jl); }` });
    this.floor = add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), fm, 0, 0, 0); this.floor.castShadow = false;
    // walls: back (-z) concrete panels, left (-x) wood slats, right (+x) & front glass onto the bay
    add(BX(w + .6, h, .3), conc, 0, h / 2, -d / 2 - .15); for (let i = 0; i < 4; i++) add(RB(4.225, h - .34, .05, .006), conc, -6.36 + i * 4.24, h / 2 + .02, -d / 2 + .03);
    add(BX(.3, h, d), stone, -w / 2 - .15, h / 2, 0); const slat = RB(.055, h - .26, .062, .004), sl = new THREE.InstancedMesh(slat, wood, 118), mm = new THREE.Matrix4(); for (let i = 0; i < 118; i++) { mm.makeTranslation(-w / 2 + .06, h / 2, -d / 2 + .45 + i * .1); sl.setMatrixAt(i, mm); } sl.receiveShadow = true; /* slats casting on themselves gave a moire of arcs in the spot shadow maps */ g.add(sl);
    add(BX(w + 1.6, .32, d + 2.2), plaster, 0, h + .16, .8); // roof slab with overhang
    const post = BX(.07, h, .14); for (let i = 0; i <= 6; i++) if (i !== 3) add(post, black, -w / 2 + i * w / 6, h / 2, d / 2); for (let i = 0; i <= 4; i++) add(BX(.14, h, .07), black, w / 2, h / 2, -d / 2 + i * d / 4);
    for (const q of [-1, 1]) add(BX(w / 3, .08, .16), black, q * w / 3, .04, d / 2); add(BX(w / 3, .012, .16), black, 0, .006, d / 2); /* flush track where the doors slide */ add(BX(w, .1, .16), black, 0, h - .05, d / 2); add(BX(.16, .08, d), black, w / 2, .04, 0); add(BX(.16, .1, d), black, w / 2, h - .05, 0);
    const gl = new THREE.MeshPhysicalMaterial({ color: 0x0a1012, transparent: true, opacity: .07, roughness: .02, metalness: 0, depthWrite: false }); this.mats.push(gl); for (const q of [-1, 1]) { const pane = add(new THREE.PlaneGeometry(w / 3, h), gl, q * w / 3, h / 2, d / 2); pane.castShadow = false; pane.renderOrder = 1; }
    // two glazed doors in front of the car: each slides behind the fixed bay next to it
    this.doors = [-1, 1].map((q) => { const D = new THREE.Group(), W = w / 6, part = (geo, mat, x, y) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, 0); m.castShadow = m.receiveShadow = mat !== gl; D.add(m); return m; }; part(new THREE.PlaneGeometry(W - .06, h - .12), gl, 0, h / 2).renderOrder = 1; for (const e of [-1, 1]) part(BX(.055, h - .07, .06), black, e * (W / 2 - .03), h / 2); part(BX(W, .07, .06), black, 0, .055); part(BX(W, .07, .06), black, 0, h - .09); part(BX(.02, .5, .10), black, -q * (W / 2 - .10), 1.05); D.userData = { x: q * W / 2, to: q * W * .96 }; g.add(D); return D; }); this.dk = -1; const p2 = add(new THREE.PlaneGeometry(d, h), gl, w / 2, h / 2, 0, -Math.PI / 2); p2.castShadow = false; p2.renderOrder = 1; gl.side = THREE.DoubleSide;
    // terrace + pool edge
    const deck = triMat('wood', { scale: .35, tint: '#c2b7a6', desat: .45 }); this.mats.push(deck); add(BX(w + 14, .2, 9), deck, 2, -.12, d / 2 + 4.6); add(BX(9, .2, d), deck, w / 2 + 4.6, -.12, 0);
    const rail = new THREE.MeshPhysicalMaterial({ color: 0x9fb4b8, transparent: true, opacity: .13, roughness: .03, side: THREE.DoubleSide, depthWrite: false }); this.mats.push(rail); const rg = add(new THREE.PlaneGeometry(w + 14, 1.05), rail, 2, .5, d / 2 + 9); rg.castShadow = false; add(BX(w + 14, .04, .06), black, 2, 1.04, d / 2 + 9);
    // LED hexagons
    const led = this.led = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9.6, 10.5) }); const R = .92, seg = BX(R * .97, .035, .05); const pts = new Map(); for (let q = -5; q <= 5; q++) for (let r = -4; r <= 4; r++) { const x = R * 1.5 * q, z = R * Math.sqrt(3) * (r + (q & 1) * .5); if (Math.abs(x) > 6.2 || Math.abs(z) > 4.2) continue; for (let e = 0; e < 6; e++) { const a = (e + .5) * Math.PI / 3, cx = x + Math.cos(a) * R * .866, cz = z + Math.sin(a) * R * .866; pts.set(`${Math.round(cx * 50)},${Math.round(cz * 50)}`, [cx, cz, -a + Math.PI / 2]); } }
    const im = new THREE.InstancedMesh(seg, led, pts.size), qn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1); let i = 0; for (const [x, z, a] of pts.values()) { qn.setFromAxisAngle(up, a); im.setMatrixAt(i++, mm.compose(new THREE.Vector3(x, h - .11, z), qn, one)); } g.add(im);
    const strip = this.strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.2, 1.7) }); const s1 = new THREE.Mesh(BX(w - .6, .03, .03), strip); s1.position.set(0, h - .12, -d / 2 + .12); g.add(s1); const s2 = new THREE.Mesh(BX(.03, .03, d - 1), strip); s2.position.set(-w / 2 + .2, h - .12, 0); g.add(s2); const s3 = new THREE.Mesh(BX(w - .6, .02, .03), strip); s3.position.set(0, .06, -d / 2 + .09); g.add(s3);
    this.door(0); this.furnish(add, { black, wood, conc, plaster });
    this.key = new THREE.SpotLight(0xf4f7ff, 120, 14, .85, .9, 1.7); this.key.position.set(2.5, h - .2, 3.4); this.key.target.position.set(0, .4, 0); this.key.castShadow = true; this.key.shadow.mapSize.set(1024, 1024); this.key.shadow.radius = 5; this.key.shadow.bias = -.0006; this.key.shadow.normalBias = .02; this.key.shadow.camera.near = .5; g.add(this.key, this.key.target); this.back = new THREE.SpotLight(0xfff3e4, 46, 14, .95, 1, 1.7); this.back.position.set(-.5, h - .2, -5.2); this.back.target.position.set(0, .4, -1); this.back.castShadow = true; this.back.shadow.mapSize.set(1024, 1024); this.back.shadow.radius = 6; this.back.shadow.bias = -.0006; this.back.shadow.normalBias = .02; this.back.shadow.camera.near = .5; g.add(this.back, this.back.target);
    this.initContact();
  }
  furnish(add, m) {
    const { w, d, h } = DIM; const cab = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: .3, metalness: .7 }), red = new THREE.MeshStandardMaterial({ color: 0x7a0d10, roughness: .35, metalness: .3 }), steel = new THREE.MeshStandardMaterial({ color: 0xb6b8ba, roughness: .28, metalness: 1 }); this.mats.push(cab, red, steel);
    // workbench: six modules with separate drawer fronts, recessed plinth and bar handles
    const z0 = -d / 2; add(BX(5.52, .09, .46), m.black, -5.1, .045, z0 + .30); for (let i = 0; i < 6; i++) { const x = -7.4 + i * .92, mt = i === 2 || i === 3 ? red : cab; add(BX(.905, .80, .52), cab, x, .49, z0 + .33); const n = i % 3 === 1 ? 2 : 4, dh = .78 / n; for (let k = 0; k < n; k++) { add(RB(.898, dh - .006, .022, .004), mt, x, .10 + dh * (k + .5), z0 + .60); const b = add(RB(.62, .012, .022, .004), steel, x, .10 + dh * (k + 1) - .045, z0 + .622); b.castShadow = false; } }
    add(RB(5.60, .045, .66, .006), m.wood, -5.1, .922, z0 + .35); add(RB(5.56, .62, .018, .004), steel, -5.1, 1.27, z0 + .072);
    for (let s = 0; s < 2; s++) { add(RB(5.4, .032, .29, .004), m.wood, -5.1, 1.752 + s * .45, z0 + .21); const l = add(BX(5.2, .008, .016), this.led, -5.1, 1.732 + s * .45, z0 + .33); l.castShadow = false; }
    // photo-scanned furniture and tools (Poly Haven, CC0)
    this.kit.scene.updateMatrixWorld(true); const items = []; this.kit.scene.traverse((o) => { if (o.isMesh) items.push(o); }); for (const o of items) { const big = o.geometry.index.count > 9000; o.receiveShadow = true; o.castShadow = big; if (o.material.map) o.material.map.anisotropy = maxAniso; if (!this.mats.includes(o.material)) this.mats.push(o.material); } this.group.add(this.kit.scene);
    // wheel display wall
    const disp = [['vossen5', 0xb98a35, .25], ['bbs', 0xc4c7ca, .14], ['leirion', 0x111112, .2], ['vossen9', 0x6b4a26, .3]]; const tyre = new THREE.MeshStandardMaterial({ color: 0x0f0f10, roughness: .85 }); this.mats.push(tyre);
    disp.forEach(([id, col, ro], k) => { const mt = new THREE.MeshStandardMaterial({ color: col, roughness: ro, metalness: .95 }), dk = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: .3, metalness: .4 }); this.mats.push(mt, dk); const hold = new THREE.Group(); hold.position.set(.9 + k * 1.05, 2.15, -d / 2 + .42); hold.rotation.y = -Math.PI / 2; this.group.add(hold);
      carLib.rims.scene.traverse((o) => { if (!o.isMesh) return; const nm = o.name.includes('|') ? o.name : o.parent.name; const [rid, role] = nm.replace(/_\d+$/, '').split('|'); if (rid === id) { const m = new THREE.Mesh(o.geometry, role === 'main' || role === 'accent' ? mt : dk); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld).premultiply(new THREE.Matrix4().makeScale(.3, .3, .3)); hold.add(m); } if (rid === 'tire' && role === 'tire') { const m = new THREE.Mesh(o.geometry, tyre); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld).premultiply(new THREE.Matrix4().makeScale(.27, .362, .362)); hold.add(m); } });
      add(new THREE.CylinderGeometry(.03, .03, .4, 12).rotateX(Math.PI / 2), m.black, .9 + k * 1.05, 2.15, -d / 2 + .2); });
    void h; void w;
  }
  // ---- soft contact shadow baked from an orthographic depth view under the car
  initContact() {
    const n = 512, o = { type: THREE.HalfFloatType, depthBuffer: true }; this.cA = new THREE.WebGLRenderTarget(n, n, o); this.cB = new THREE.WebGLRenderTarget(n, n, { ...o, depthBuffer: false }); this.cC = new THREE.WebGLRenderTarget(n, n, { ...o, depthBuffer: false });
    this.cCam = new THREE.OrthographicCamera(-2.1, 2.1, 3.1, -3.1, 0, .75); this.cCam.position.set(0, -.002, 0); this.cCam.up.set(0, 0, 1); this.cCam.lookAt(0, 1, 0);
    this.cMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float d; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); d=-p.z; gl_Position=projectionMatrix*p; }', fragmentShader: 'varying float d; void main(){ float k=1.-clamp(d/.75,0.,1.); gl_FragColor=vec4(k*k*1.1,0.,0.,1.); }' });
    this.fu.tCon.value = this.cC.texture; this.conTex = this.cC.texture; this.conM = this.fu.uConM;
  }
  bakeContact(renderer, car, post) {
    const sc = new THREE.Scene(), par = car.root.parent, pos = car.root.position.clone(), q = car.root.quaternion.clone(); car.root.position.set(0, 0, 0); car.root.quaternion.identity(); sc.add(car.root); sc.overrideMaterial = this.cMat; const hidden = []; car.root.traverse((o) => { if (o.isMesh && o.visible && (/glass|^int|letter/.test(o.name))) { o.visible = false; hidden.push(o); } });
    const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setClearColor(0, 1); renderer.setRenderTarget(this.cA); renderer.clear(); renderer.render(sc, this.cCam); renderer.setClearColor(cc, ca); hidden.forEach((o) => { o.visible = true; });
    par?.add(car.root); car.root.position.copy(pos); car.root.quaternion.copy(q);
    const m = this.blurM ||= new THREE.ShaderMaterial({ vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }', depthTest: false, depthWrite: false, uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform vec2 d; void main(){ float s=0.,w=0.; for(int i=-10;i<=10;i++){ float g=exp(-float(i*i)/40.); s+=texture2D(t,v+d*float(i)).r*g; w+=g; } gl_FragColor=vec4(s/w,0.,0.,1.); }' });
    m.uniforms.t.value = this.cA.texture; m.uniforms.d.value.set(1.6 / 512, 0); post.pass(m, this.cB); m.uniforms.t.value = this.cB.texture; m.uniforms.d.value.set(0, 1.2 / 512); post.pass(m, this.cC); renderer.setRenderTarget(null);
    this.conVP ||= new THREE.Matrix4().multiplyMatrices(this.cCam.projectionMatrix, this.cCam.matrixWorldInverse);
  }
  /** Contact shadow projector follows the car. */
  /** Glazed doors: 0 closed, 1 open. */
  door(k) { if (k === this.dk) return; this.dk = k; for (const D of this.doors) D.position.set(D.userData.x + D.userData.to * k, 0, DIM.d / 2 - .11 * Math.min(1, k * 8)); }
  placeContact(carRoot) { this.fu.uConM.value.copy(this.conVP).multiply(this._inv ||= new THREE.Matrix4()); this._inv.copy(carRoot.matrixWorld).invert(); this.fu.uConM.value.copy(this.conVP).multiply(this._inv); }
  renderReflection(renderer, scene, camera, W, H) {
    if (!Q.reflect) { this.fu.uRefK.value = 0; return; } this.fu.uRefK.value = 1; const s = Q.refl || .5, w = Math.max(2, W * s | 0), h = Math.max(2, H * s | 0); if (this.refl.width !== w || this.refl.height !== h) this.refl.setSize(w, h); this.fu.uRes.value.set(W, H);
    const c = this.mc ||= new THREE.PerspectiveCamera(); const y = this.group.position.y; const S = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1); const V = new THREE.Matrix4().multiplyMatrices(S, camera.matrixWorld); // mirrored view: keep handedness by flipping camera x, then flip projection x
    const F = new THREE.Matrix4().makeScale(1, -1, 1); V.multiply(F); c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false; c.matrixWorld.copy(V); c.matrixWorldInverse.copy(V).invert(); c.near = camera.near; c.far = camera.far; c.fov = camera.fov; c.aspect = camera.aspect; c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse); c.coordinateSystem = camera.coordinateSystem; c._reversedDepth = camera._reversedDepth; void F;
    // result is vertically flipped in screen space: sampled with a flipped v below
    this.floor.visible = false; const sa = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(this.refl); renderer.clear(); renderer.render(scene, c); renderer.shadowMap.autoUpdate = sa; this.floor.visible = true; renderer.setRenderTarget(null);
  }
  setEnv(tex, k = 1) { for (const m of this.mats) { m.envMap = tex; m.envMapIntensity = k; m.needsUpdate = true; } this.floorMat.envMap = tex; this.floorMat.needsUpdate = true; }
  dimLights(n) { const k = n; this.led.color.setRGB(9 * k, 9.6 * k, 10.5 * k); this.strip.color.setRGB(5 * k, 3.2 * k, 1.7 * k); this.key.intensity = 120 * k; this.back.intensity = 46 * k; }
}
void G;
