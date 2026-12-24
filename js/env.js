// Live reflections: one cube face per frame around the car, prefiltered after each full turn. Also the interior mirror.
import { THREE, Q, G } from './core.js';
const NAMES = /^(road|side|wall|nat|terrain|ring|sea|bld|roof|impostor|bulbs|portal|quay|traffic|city|boat|boats)$/;
export class LiveEnv {
  constructor(renderer, scene, pmrem) { this.r = renderer; this.scene = scene; this.pm = pmrem; this.face = 0; this.pos = new THREE.Vector3(); this.size = 0; this.rt = null; this.out = null; this.mc = new THREE.PerspectiveCamera(24, 384 / 112, .3, 3000); this.mc.layers.set(1); }
  mark(world, dome, lights) { world.traverse((o) => { if (NAMES.test(o.name)) o.layers.enable(1); }); dome.layers.enable(1); for (const l of lights) l.layers.enable(1); }
  setup(size) { if (this.size === size) return; this.size = size; this.rt?.dispose(); this.out?.dispose(); this.out = null; if (!size) return; this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter }); this.cam = new THREE.CubeCamera(1.2, 6000, this.rt); this.cam.coordinateSystem = this.r.coordinateSystem; this.cam.updateCoordinateSystem(); this.cam.layers.set(1); for (const c of this.cam.children) c.layers = this.cam.layers; this.face = 0; }
  /** Render the next face (or all of them). Returns the prefiltered texture when a new one is available. */
  step(x, y, z, terrain, all) {
    if (!this.size) return null; const r = this.r, sm = r.shadowMap; const au = sm.autoUpdate, nu = sm.needsUpdate; sm.autoUpdate = false; sm.needsUpdate = false; let tex = null; const n = all ? 6 : 1; const cc = r.getRenderTarget(); const uc = G.uCam.value.clone(); const lod = Q.veg; void lod;
    for (let k = 0; k < n; k++) { if (this.face === 0 || all) { if (this.face === 0) { this.cam.position.set(x, y, z); this.cam.updateMatrixWorld(true); } } const c = this.cam.children[this.face]; terrain?.update(c, .55); G.uCam.value.copy(this.cam.position); r.setRenderTarget(this.rt, this.face); r.clear(); r.render(this.scene, c); this.face++; if (this.face === 6) { this.face = 0; this.out = this.pm.fromCubemap(this.rt.texture, this.out); tex = this.out.texture; } }
    G.uCam.value.copy(uc); r.setRenderTarget(cc); sm.autoUpdate = au; sm.needsUpdate = nu; return tex;
  }
  mirror(car, terrain) { const r = this.r, sm = r.shadowMap, c = this.mc, m = car.mirrorMesh; if (!m) return; const au = sm.autoUpdate, nu = sm.needsUpdate; sm.autoUpdate = false; sm.needsUpdate = false; const p = this._p ||= new THREE.Vector3(), d = this._d ||= new THREE.Vector3(); p.set(0, car.spec.eye[1] + .28, -2.2).applyMatrix4(car.body.matrixWorld); d.set(.04, car.spec.eye[1] + .10, -8).applyMatrix4(car.body.matrixWorld); c.position.copy(p); c.lookAt(d); c.updateMatrixWorld(true); c.aspect = 384 / 112; c.updateProjectionMatrix(); terrain?.update(c, .55); r.setRenderTarget(car.mirrorRT); r.clear(); r.render(this.scene, c); r.setRenderTarget(null); sm.autoUpdate = au; sm.needsUpdate = nu; }
}
