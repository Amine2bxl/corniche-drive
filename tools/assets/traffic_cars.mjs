// Traffic cars of props.glb: gives the Range Rover the tail lamps its source lacked (there was a hole in each rear corner) and removes the
// S-Class, which had no side or rear glass and too coarse a body to be seen up close.
// Usage: node traffic_cars.mjs props.glb out.glb      needs @gltf-transform/core, extensions, functions and meshoptimizer
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune, meshopt } from '@gltf-transform/functions'; import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const [,, src, out] = process.argv, doc = await io.read(src), root = doc.getRoot(), buf = root.listBuffers()[0], node = (n) => root.listNodes().find((x) => x.getName() === n);
if (!node('sclass')) throw new Error('already done: start again from the original props.glb'); node('sclass').dispose();
// The corner, from the side panel round to the tailgate, at the top and at the bottom of the opening (measured on its open edges), as [x, z]
const TOP = [[.338, -.852], [.337, -.868], [.319, -.909], [.302, -.924], [.276, -.931]], LOW = [[.342, -.840], [.341, -.866], [.322, -.908], [.302, -.926], [.254, -.936]], ROWS = [.092, .086, .062, .034, .029, .004, -.001, -.028, -.052, -.060];
// colour + class (4 = tail lamp, lit at night and under braking), then roughness; from top to bottom
const RED = [.45, .01, .01, 160 / 255, .12], DARK = [.02, .02, .02, 0, .3], CLEAR = [.62, .63, .65, 0, .12], BAND = [DARK, RED, RED, DARK, CLEAR, DARK, RED, RED, DARK];
const p = node('range').getMesh().listPrimitives()[0], all = (s) => { const a = p.getAttribute(s); return Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])); }, P = all('POSITION'), N = all('NORMAL'), C = all('COLOR_0'), U = all('TEXCOORD_0'), I = Array.from(p.getIndices().getArray());
for (const sd of [1, -1]) for (let r = 0; r < BAND.length; r++) {
  const b = P.length; for (const y of [ROWS[r], ROWS[r + 1]]) { const k = (y - ROWS[0]) / (ROWS.at(-1) - ROWS[0]), at = (i) => TOP[i].map((v, j) => v + (LOW[i][j] - v) * k); for (let i = 0; i < 5; i++) { const q = at(i), d = [Math.max(i - 1, 0), Math.min(i + 1, 4)].map(at), t = [d[1][0] - d[0][0], d[1][1] - d[0][1]], l = Math.hypot(...t); P.push([sd * q[0], y, q[1]]); N.push([-sd * t[1] / l, 0, t[0] / l]); C.push(BAND[r].slice(0, 4)); U.push([BAND[r][4], 0]); } }
  for (let i = 0; i < 4; i++) { const q = [b + i, b + 5 + i, b + 1 + i, b + 1 + i, b + 5 + i, b + 6 + i]; I.push(...(sd > 0 ? q : q.reverse())); }
}
const set = (s, t, a, z) => p.setAttribute(s, doc.createAccessor().setType(t).setArray(a).setNormalized(!!z).setBuffer(buf)); set('POSITION', 'VEC3', new Float32Array(P.flat())); set('NORMAL', 'VEC3', new Float32Array(N.flat())); set('COLOR_0', 'VEC4', new Uint8Array(C.flat().map((x) => Math.round(x * 255))), true); set('TEXCOORD_0', 'VEC2', new Float32Array(U.flat())); p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(I)).setBuffer(buf));
await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(out, doc); console.log('range', P.length, 'vertices', I.length / 3, 'triangles');
