// Lists every file of the game with its size and content hash, in files.json. Vercel runs it at each deployment: the desktop application reads this
// list to fetch only what has changed.   node tools/files.mjs [root] [output]
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const root = path.resolve(process.argv[2] || path.dirname(path.dirname(fileURLToPath(import.meta.url)))), out = process.argv[3] || path.join(root, 'files.json');
const files = {}, walk = (p) => { const f = path.join(root, p), s = fs.statSync(f); if (s.isDirectory()) { for (const n of fs.readdirSync(f).sort()) walk(`${p}/${n}`); return; } files[p] = [s.size, createHash('sha256').update(fs.readFileSync(f)).digest('hex')]; };
for (const p of ['index.html', 'css', 'js', 'vendor', 'assets']) walk(p);
const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 12), E = process.env;
// The desktop application itself, all but Electron and its first lines: an installed application takes these files too. See desktop/main.mjs
const D = path.join(root, 'desktop'), shell = fs.existsSync(path.join(D, 'shell.mjs')) ? { api: +fs.readFileSync(path.join(D, 'update.mjs'), 'utf8').match(/export const API = (\d+)/)[1], files: Object.fromEntries(JSON.parse(fs.readFileSync(path.join(D, 'package.json'), 'utf8')).build.files.filter((n) => n !== 'main.mjs').map((n) => { const b = fs.readFileSync(path.join(D, n)); return [n, [b.length, createHash('sha256').update(b).digest('hex')]]; })) } : undefined;
fs.writeFileSync(out, JSON.stringify({ format: 1, version, commit: (E.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7), branch: E.VERCEL_GIT_COMMIT_REF || '', date: new Date().toISOString(), shell, files })); console.log(Object.keys(files).length, 'files,', (Object.values(files).reduce((a, f) => a + f[0], 0) / 1e6).toFixed(1), 'MB, version', version);
