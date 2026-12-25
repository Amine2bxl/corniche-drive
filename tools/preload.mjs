// Lists in index.html every module the game imports, so that the browser asks for all of them at once instead of discovering them one level at a time.
//   node tools/preload.mjs          write
//   node tools/preload.mjs --check  exit 1 when the list is out of date
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), page = path.join(root, 'index.html'), seen = new Set();
const three = (s) => s === 'three' ? 'vendor/three/three.module.js' : s.startsWith('three/addons/') ? 'vendor/' + s : null;
(function walk(f) { if (seen.has(f)) return; seen.add(f); const src = fs.readFileSync(path.join(root, f), 'utf8'); for (const [, s] of src.matchAll(/^(?:import(?:[^'"()]*?\bfrom)?|export\s*(?:\*|\{[^}]*\})[^'"()]*?\bfrom)\s*['"]([^'"\n]+)['"]/gm)) { const p = three(s) || (s.startsWith('.') ? path.posix.join(path.posix.dirname(f), s) : null); if (p) walk(p); } })('js/main.js');
const list = [...seen].sort((a, b) => fs.statSync(path.join(root, b)).size - fs.statSync(path.join(root, a)).size), html = fs.readFileSync(page, 'utf8'), A = '<!-- modules: tools/preload.mjs -->', B = '<!-- /modules -->', i = html.indexOf(A), j = html.indexOf(B);
if (i < 0 || j < i) throw new Error('index.html has no place for the list of modules');
const text = html.slice(0, i) + A + '\n' + list.map((f) => `<link rel="modulepreload" href="./${f}">\n`).join('') + html.slice(j);
if (process.argv.includes('--check')) { const ok = text === html; console.log(ok ? 'module list up to date' : 'module list out of date: run node tools/preload.mjs'); process.exit(ok ? 0 : 1); }
fs.writeFileSync(page, text); console.log(list.length, 'modules');
