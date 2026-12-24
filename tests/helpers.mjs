// Shared helpers: resolve the import map in Node and parse GLB containers without dependencies.
import fs from 'node:fs'; import path from 'node:path'; import { registerHooks } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = pathToFileURL(path.join(ROOT, 'vendor/three/')).href;
registerHooks({ resolve(s, c, next) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + 'addons/' + s.slice(13), shortCircuit: true }; return next(s, c); }, load(url, c, next) { return url.startsWith(pathToFileURL(ROOT).href) && url.endsWith('.js') ? { format: 'module', source: fs.readFileSync(fileURLToPath(url)), shortCircuit: true } : next(url, c); } });
globalThis.self ??= globalThis; globalThis.window ??= {};
export const load = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
export const read = (p) => fs.readFileSync(path.join(ROOT, p));
export const list = (d, re = /./) => fs.readdirSync(path.join(ROOT, d)).filter((f) => re.test(f)).map((f) => `${d}/${f}`);
export function glb(p) {
  const b = read(p); if (b.toString('latin1', 0, 4) !== 'glTF') throw new Error(p + ': bad magic'); if (b.readUInt32LE(8) !== b.length) throw new Error(p + ': truncated file');
  const n = b.readUInt32LE(12), json = JSON.parse(b.toString('utf8', 20, 20 + n)); let bin = 0; if (20 + n < b.length) bin = b.readUInt32LE(20 + n); return { json, bin, size: b.length };
}
/** Pixel size of a WebP file (VP8, VP8L and VP8X headers). */
export function webp(p) {
  const b = read(p); if (b.toString('latin1', 8, 12) !== 'WEBP') throw new Error(p + ': not a WebP'); const k = b.toString('latin1', 12, 16);
  if (k === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; if (k === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; } return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}
