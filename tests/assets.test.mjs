// Asset validation: container integrity, supported extensions, required parts, triangle and texture budgets.
import test from 'node:test'; import assert from 'node:assert/strict'; import { glb, webp, list } from './helpers.mjs';
const EXT = new Set(['EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_texture_transform', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_emissive_strength', 'KHR_materials_sheen', 'KHR_materials_unlit', 'KHR_materials_volume']);
const BUDGET = { 'rs6.glb': 7.7e5, 'rs6_hd.glb': 1.25e6, 'rs6_cabin.glb': 1.1e5, 'svj.glb': 5.2e5, 'garage.glb': 1.3e5, 'arms.glb': 9e4, 'rims.glb': 4e5, 'street.glb': 2e4, 'people.glb': 6.5e4 };
const PARTS = {
  'rs6.glb': ['body|paint', 'glassF|glass', 'int|screen', 'int|plastic', 'seats|leather', 'steer|wheel', 'WF|caliper', 'WR|caliper'], 'rs6_hd.glb': ['body|paint', 'glassF|glass', 'int|screen', 'int|plastic', 'seats|leather', 'steer|wheel', 'WF|caliper', 'WR|caliper'],
  'rs6_cabin.glb': ['int|headliner', 'int|chrome', 'int|print', 'int|amb', 'steer|chrome', 'int|metalp', 'int|perf'], 'svj.glb': ['body|paint', 'glassF|glass', 'int|screen', 'steer|', 'int|engine', 'roofpanel|leather'], 'street.glb': ['ac', 'bench', 'table', 'chair', 'pot', 'board', 'cabinet', 'sclass_lo', 'range_lo', 'etron_lo', 'jaguar_lo', 'range_far', 'etron_far', 'jaguar_far'], 'garage.glb': ['metal_tool_chest', 'tool_cart', 'sofa_02', 'pachira_aquatica_01'],
};
const tris = (j) => j.meshes.reduce((s, m) => s + m.primitives.reduce((t, p) => t + (p.indices !== undefined ? j.accessors[p.indices].count : j.accessors[p.attributes.POSITION].count) / 3, 0), 0);
for (const f of list('assets/models', /\.glb$/)) test(f, () => {
  const { json: j, bin } = glb(f), name = f.split('/').pop(); for (const e of j.extensionsRequired || []) assert.ok(EXT.has(e), 'unsupported extension ' + e);
  assert.ok(j.buffers[0].byteLength <= bin + 3, 'binary chunk shorter than declared');
  for (const [i, a] of j.accessors.entries()) { assert.ok(a.count > 0, `accessor ${i} is empty`); if (a.bufferView !== undefined) assert.ok(j.bufferViews[a.bufferView], `accessor ${i} points nowhere`); for (const v of [...(a.min || []), ...(a.max || [])]) assert.ok(Number.isFinite(v), `accessor ${i} bounds`); }
  for (const m of j.meshes) for (const p of m.primitives) { assert.ok(p.attributes.POSITION !== undefined, m.name + ' has no positions'); assert.ok(name === 'proxy.glb' || p.attributes.NORMAL !== undefined || (p.mode ?? 4) !== 4, m.name + ' has no normals'); }
  const names = new Set(j.nodes.map((n) => n.name)); for (const p of PARTS[name] || []) assert.ok(names.has(p) || [...names].some((n) => n?.startsWith(p)), 'missing part ' + p);
  if (BUDGET[name]) assert.ok(tris(j) <= BUDGET[name], `${Math.round(tris(j))} triangles, budget ${BUDGET[name]}`);
});
test('textures are WebP, square sheets are powers of two, none above 4096', () => { for (const f of list('assets/tex', /\.webp$/)) { const [w, h] = webp(f); assert.ok(w <= 4096 && h <= 4096, `${f} ${w}x${h}`); assert.ok(Number.isInteger(Math.log2(w)) && Number.isInteger(Math.log2(h)), `${f} ${w}x${h}`); } });
test('high-tier twins are larger than the standard file', () => { for (const f of list('assets/tex', /_hd\.webp$/)) assert.ok(webp(f)[0] > webp(f.replace('_hd', ''))[0], f); });
