// World assembly: loads the surveyed data set and builds every static layer.
import { THREE, G, TX, Q, fetchBuf, loadTex, loadGLB, texFile, breath } from './core.js';
import { Road, roadMaterials, buildRoad, STEP } from './road.js';
import { batch } from './batch.js';
import { groundShade, settle } from './view.js';
import { Terrain, buildSea, buildQuays, buildBoats } from './terrain.js';
import { City, buildLamps } from './city.js';
import { Veg } from './veg.js';
const W = 'assets/world/';
/** Reads the survey, the scenery and its textures. Apart from the building work so that both can be ordered as the start-up needs. */
export function fetchWorld(renderer) {
  const pbr = async (n, f) => { [TX[n + '_d'], TX[n + '_n'], TX[n + '_r']] = await Promise.all([loadTex(texFile(f, 'diff'), { srgb: true }), loadTex(texFile(f, 'nor')), loadTex(texFile(f, 'rough'))]); };
  const dn = async (n, f) => { [TX[n + '_d'], TX[n + '_n']] = await Promise.all([loadTex(texFile(f, 'diff'), { srgb: true }), loadTex(texFile(f, 'nor'))]); };
  const B = (n) => fetchBuf(W + n + '.bin'), M = (n) => loadGLB(`assets/models/${n}.glb`), maxT = renderer.capabilities.maxTextureSize;
  return Promise.all([fetchBuf(W + 'world.json').then((b) => JSON.parse(new TextDecoder().decode(b))), B('terrain'), B('hole'), B('road'), B('strip'), B('bld'), B('bldv'), B('trees'), B('boats'), B('quay'), B('quayn'), loadTex(W + (Q.ortho === 'hi' && maxT >= 8192 ? 'ortho.webp' : 'ortho_lo.webp'), { srgb: true, repeat: false, flipY: false }), ...['yacht', 'yacht_lo', 'lamp', 'props', 'proxy', 'street'].map(M),
    pbr('asphalt', 'asphalt_02'), pbr('stone', 'stone_brick_wall_001'), pbr('rock', 'rock_face_03'), pbr('grass', 'aerial_grass_rock'), pbr('dry', 'dry_ground_rocks'), dn('plaster2', 'painted_plaster_wall'), dn('ashlar', 'white_sandstone_blocks_02'), dn('tile', 'clay_roof_tiles_02'), dn('paving', 'rectangular_paving'), loadTex('assets/tex/leaf.webp', { srgb: false }).then((t) => { TX.leaf = t; })]);
}
/** Builds every layer from what fetchWorld() read, in slices: the page keeps drawing meanwhile. */
export async function buildWorld(files, renderer, villa) {
  const [meta, terr, hole, road, strip, bld, bldv, trees, boats, quay, quayn, ortho, yacht, yachtLo, lamp, props, proxy, street] = files;
  const w = { meta, props: props.scene, street: street.scene, group: new THREE.Group() }; w.group.name = 'world'; await breath();
  w.road = new Road(road, strip, meta, new Float32Array(bld)); await breath(); const mats = w.mats = roadMaterials(ortho); w.terrain = await Terrain.build(meta, terr, hole, mats); w.group.add(w.terrain.group);
  props.scene.updateMatrixWorld(true); w.propMat = vehicleMat(); w.city = await City.build(w.road, bld, bldv, w.terrain, { street: street.scene, cars: props.scene, carMat: w.propMat, trees: treeSpots(trees) }); await batch(w.city.group, true); w.group.add(w.city.group); w.roadGroup = await batch(await buildRoad(w.road, mats)); w.group.add(w.roadGroup); /* after the city: verges are paved up to the building fronts */ await breath();
  w.sea = buildSea(w.terrain); w.group.add(w.sea); w.group.add(buildQuays(w.terrain, quay, quayn, mats)); let boat = null; props.scene.traverse((o) => { if (o.isMesh) { o.material = w.propMat; if (o.name.startsWith('boat')) boat = o; } }); w.group.add(w.boats = buildBoats(boats, yacht.scene, yachtLo.scene, boat, proxy.scene.getObjectByName('boat_lo'), w.propMat, vehicleMat())); /* the far boats have no normals, so three.js shades them flat: sharing the cars' material made every car of the street faceted */ await breath();
  w.lamps = buildLamps(w.road, lamp.scene); w.group.add(w.lamps); if (villa) w.city.boxes.push([villa.x + 2, villa.z + 3, 18, 16, 0, 0, 999, villa.x + 2, villa.z + 3]); await breath();
  w.veg = await Veg.build(trees, renderer, w.terrain, w.road, w.city, villa); w.group.add(w.veg.group); w.group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } }); groundShade(w.terrain); w.group.traverse((o) => { if (o.castShadow && o.layers.mask & 1) settle(o); }); /* what never moves casts the shadows that are kept between pictures */
  return w;
}
/** Ground positions of the surveyed trees. */
const treeSpots = (buf) => { const d = new DataView(buf), a = []; for (let o = 0; o < buf.byteLength; o += 8) a.push([d.getInt16(o, true) / 7, d.getInt16(o + 2, true) / 10]); return a; };
// Vertex-coloured vehicles: COLOR_0 = rgb + class id, TEXCOORD_0 = (roughness, metalness)
export function vehicleMat() {
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .04, vertexColors: false });
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, G);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color; attribute vec4 aTint; varying vec4 vK; varying vec2 vRM; varying vec4 vTi;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=color; vRM=uv; vTi=aTint;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vK; varying vec2 vRM; varying vec4 vTi; uniform float uNight;').replace('#include <color_fragment>', 'float cls=floor(vK.a*255./40.+.5); diffuseColor.rgb=cls==1.?vTi.rgb:cls==2.?vec3(.008,.010,.012):vK.rgb;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=cls==2.?.04:cls==1.?.35:max(vRM.x,.08);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=cls==1.?.35:cls==2.?0.:vRM.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(cls==3.) totalEmissiveRadiance+=vec3(1.,.95,.85)*mix(1.4,7.,uNight)*step(.5,vTi.a); if(cls==4.) totalEmissiveRadiance+=vec3(1.,.03,.01)*(mix(.15,1.6,uNight)+max(vTi.a-1.,0.)*7.)*step(.5,vTi.a);').replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>').replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat;'); };
  m.customProgramCacheKey = () => 'vehicle'; return m;
}
void STEP;
