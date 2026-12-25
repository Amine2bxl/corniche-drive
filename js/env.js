// Live reflections and rear views. The car shows its surroundings in its paint, its glass and up to three mirrors: each of them is a picture of the
// scenery of its own. They are redrawn at a steady rate of their own, never more than one for one picture of the game, with the plainer materials (G.uLite).
import { THREE, G, Q } from './core.js';
import { look, ground } from './view.js';
const NAMES = /^(road|side|wall|nat|terrain|ring|sea|bld|roof|impostor|bulbs|portal|quay|traffic|city|boat|boats)$/;
/** Times per second: interior mirror, door mirror on the driver's side, the other one, sides of the reflection cube from the seat and from outside (ten steps make a full turn: six sides, then four for the blur). */
const RATE = { high: [36, 26, 16, 30, 90], medium: [30, 22, 14, 24, 60], low: [30, 0, 0, 0, 0] };
/** The blur of the reflections for each roughness, a few levels at a time. three.js does it all at once with 256 samples: one picture in ten then took much longer than its neighbours.
 *  The first one, while loading, is still done in full. The next ones read 32 samples from smaller copies, which this soft picture cannot tell apart. */
const READS = 32, TURNS = [[0, 2], [1], [3], [4, 5]];
class Blur extends THREE.PMREMGenerator {
  full(map, out) { out = this.fromCubemap(map, out); const m = this._ggxMaterial; if (m && !this.light) { const f = m.fragmentShader.replace(/#define GGX_SAMPLES \d+u/, `#define GGX_SAMPLES ${READS}u`); this.light = f !== m.fragmentShader; if (this.light) { m.fragmentShader = f; m.needsUpdate = true; this._compileMaterial(m); } else console.warn('Reflection filter changed in three.js: it stays heavy'); } return out; }
  turn(k, map, out) {
    if (!this.light) { if (k === TURNS.length - 1) this.fromCubemap(map, out); return; } if (!k) this._textureToCubemap(map); const top = out.texture.mipmaps.length - 1, n = this._cubeSize, g = this._ggxMaterial, q = this._integrationMaterial;
    for (const l of TURNS[k]) { if (l > top) continue; const a = THREE.PMREMGenerator.lodToRoughness(l, top), m = l > top - 3 ? q : g; m.uniforms.envMap.value = this._sourceTarget.texture; m.uniforms.roughness.value = a; if (m === g) g.uniforms.lodBias.value = a > 0 ? Math.log2(n) + .5 * Math.log2(6 / (READS * a ** 4)) + .5 : 0; this._renderCube(out, l, m); }
  }
}
export class LiveEnv {
  constructor(renderer, scene, pmrem, sky) { this.sky = sky; this.r = renderer; this.scene = scene; this.pm = new Blur(renderer); this.face = 0; this.pos = new THREE.Vector3(); this.size = 0; this.rt = null; this.out = null; this.mc = new THREE.PerspectiveCamera(24, 512 / 150, .3, 3000); this.mc.layers.set(1); this.due = [0, 0, 0, 0]; this.bank = 0; this.count = 0; this.at = new THREE.Vector3(); }
  mark(world, dome, lights) { world.traverse((o) => { if (NAMES.test(o.name)) o.layers.enable(1); }); dome.layers.enable(1); for (const l of lights) l.layers.enable(1); }
  setup(size) { if (this.size === size) return; this.size = size; this.rt?.dispose(); this.out?.dispose(); this.out = null; if (!size) return; this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter }); this.cam = new THREE.CubeCamera(1.2, 6000, this.rt); this.cam.coordinateSystem = this.r.coordinateSystem; this.cam.updateCoordinateSystem(); this.cam.layers.set(1); for (const c of this.cam.children) c.layers = this.cam.layers; this.face = 0; }
  /** One view of the scenery: no shadows drawn again, plain materials, nothing smaller than a pixel. */
  draw(cam, target, face, h, terrain, k) {
    const r = this.r, sm = r.shadowMap, au = sm.autoUpdate, nu = sm.needsUpdate, was = r.getRenderTarget(); sm.autoUpdate = sm.needsUpdate = false; look(cam, h, true); if (terrain) ground(terrain, cam, k); if (G.uLite) G.uLite.value = 1; r.setRenderTarget(target, face); r.clear(); r.render(this.scene, cam); if (G.uLite) G.uLite.value = 0; r.setRenderTarget(was); sm.autoUpdate = au; sm.needsUpdate = nu; this.count++;
  }
  /** Render the next face (or all of them), then filter them. Returns the prefiltered texture when a new one is available. */
  step(x, y, z, terrain, all) {
    if (!this.size) return null; let tex = null; const uc = this._uc ||= new THREE.Vector3(); uc.copy(G.uCam.value); /* the sun already lights the car directly; its disc is smaller than a texel of this map and would flash on and off as the car moves */ const disc = this.sky?.u.uDisc, d0 = disc?.value; if (disc) disc.value = 0; const lamp = G.uTail.value; G.uTail.value = 0; if (all) this.face = 0;
    for (let n = all ? 7 : 1; n > 0; n--) { if (this.face >= 6) { const was = this.r.getRenderTarget(); if (all || !this.out) { this.out = this.pm.full(this.rt.texture, this.out); this.face = 0; } else { this.pm.turn(this.face - 6, this.rt.texture, this.out); this.face = (this.face + 1) % (6 + TURNS.length); } this.r.setRenderTarget(was); if (!this.face) tex = this.out.texture; continue; } if (this.face === 0) { this.cam.position.set(x, y, z); this.cam.updateMatrixWorld(true); } const c = this.cam.children[this.face]; G.uCam.value.copy(this.cam.position); this.draw(c, this.rt, this.face, this.size, terrain, .16); this.face++; }
    if (disc) disc.value = d0; G.uTail.value = lamp; G.uCam.value.copy(uc); return tex;
  }
  /** Which views are redrawn for this picture. Each one waits for its turn at its own rate; the most overdue goes first, so that the work is spread evenly.
      in: the camera sits in the cabin. h: height of the picture in pixels. */
  round(dt, car, terrain, camera, inside, h) {
    const R = RATE[Q.id] || RATE.high, D = this.due, show = this.show ||= [0, 0, 0, 0]; show[0] = inside && car.mirrorMesh && this.visible(car.mirrorMesh.getWorldPosition(this.at), camera, 1.25) ? R[0] : 0; for (const i of [0, 1]) show[1 + i] = inside && this.size && car.sides && this.visible(this.at.copy(car.sides[i].c).applyMatrix4(car.body.matrixWorld), camera, 1.12) ? R[1 + i] : 0; show[3] = this.size ? inside ? R[3] : R[4] : 0;
    let sum = 0; for (let i = 0; i < 4; i++) { sum += show[i]; D[i] = show[i] ? Math.min(D[i] + show[i] * dt, 1.99) : 0; } this.bank = Math.min(this.bank + sum * dt, 1.5); if (inside) car.fitMirrors?.(h, camera);
    while (this.bank >= 1) { this.bank--; let b = 0; for (let i = 1; i < 4; i++) if (D[i] > D[b]) b = i; if (D[b] < .5) break; D[b] = Math.max(0, D[b] - 1); if (b === 0) this.mirror(car, terrain); else if (b < 3) this.side(car, b - 1, terrain); else { const c = car.root.position; this.step(c.x, c.y + 1, c.z, terrain, false); } }
  }
  visible(p, camera, m) { p.project(camera); return p.z <= 1 && p.z >= 0 && Math.abs(p.x) < m && Math.abs(p.y) < m; }
  mirror(car, terrain) { const c = this.mc, m = car.mirrorMesh; if (!m) return; const p = this._p ||= new THREE.Vector3(), d = this._d ||= new THREE.Vector3(); p.set(0, car.spec.eye[1] + .28, -2.2).applyMatrix4(car.body.matrixWorld); d.set(.04, car.spec.eye[1] + .10, -8).applyMatrix4(car.body.matrixWorld); c.position.copy(p); c.lookAt(d); c.updateMatrixWorld(true); this.draw(c, car.mirrorRT, 0, car.mirrorRT.height, terrain, .3); }
  /** Rear view of one door mirror, own bodywork included. */
  side(car, i, terrain) { const S = car.sides?.[i]; if (!S) return; const c = this.sc ||= (() => { const k = new THREE.PerspectiveCamera(car.sideFov, 1.6, .04, 3000); k.layers.set(1); k.layers.enable(2); return k; })(); const p = this._p ||= new THREE.Vector3(), d = this._d ||= new THREE.Vector3(), B = car.body.matrixWorld; p.copy(S.at).applyMatrix4(B); d.copy(S.at).add(S.F).applyMatrix4(B); c.up.copy(S.U).transformDirection(B); c.position.copy(p); c.lookAt(d); c.updateMatrixWorld(true); this.draw(c, S.rt, 0, S.rt.height, terrain, .3); }
}
