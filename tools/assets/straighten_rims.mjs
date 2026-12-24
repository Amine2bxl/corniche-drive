// Several source wheels were modelled on a car with steered or cambered wheels, so their axle was not the X axis: the stock
// SVJ rim sat 16 degrees off and wobbled when it turned, and its front calipers were steered too. This puts every part back
// on its axle by moving nodes only (the compressed vertices are not touched). Rims keep their convention: outer lip at x = 0, radius 1.
// Axles were fitted as the axis of revolution of each mesh (tests/wheels.test.mjs repeats the measurement).
// Usage: node tools/assets/straighten_rims.mjs assets/models/rims.glb (then svj.glb, once each: a second run does nothing)
import fs from 'node:fs';
const f = process.argv[2], b = fs.readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()); if (j.asset.extras?.straight) { console.log('already straight'); process.exit(0); }
// family: yaw and pitch of the measured axle in degrees, a point of it, then the scale and the place where that point goes
const FIX = JSON.parse(fs.readFileSync(new URL('./rim_axles.json', import.meta.url)));
const rot = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
for (const node of j.nodes) {
  const F = FIX[node.name.split('|')[0]]; if (!F) continue; if (node.rotation) throw new Error('unexpected rotation on ' + node.name); const y = F.yaw * Math.PI / 180, p = F.pitch * Math.PI / 180, a = [Math.cos(p) * Math.cos(y), Math.sin(p), Math.cos(p) * Math.sin(y)];
  const l = Math.hypot(a[2], -a[1], 1 + a[0]), q = [0, a[2] / l, -a[1] / l, (1 + a[0]) / l]; // shortest turn from the axle to X
  const t = rot(q, (node.translation || [0, 0, 0]).map((v, i) => v - F.point[i])).map((v, i) => v * F.scale + F.to[i]); node.translation = t; node.rotation = q; node.scale = (node.scale || [1, 1, 1]).map((s) => s * F.scale);
}
j.asset.extras = { ...j.asset.extras, straight: 1 }; let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - s.length % 4) % 4, 32)]); const h = Buffer.alloc(20); b.copy(h, 0, 0, 12); const rest = b.subarray(20 + n); h.writeUInt32LE(20 + s.length + rest.length, 8); h.writeUInt32LE(s.length, 12); b.copy(h, 16, 16, 20); fs.writeFileSync(f, Buffer.concat([h, s, rest])); console.log('written', 20 + s.length + rest.length);
