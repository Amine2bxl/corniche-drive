// Lists every file of the game with its size and content hash, in files.json. Vercel runs it at each deployment: the desktop application reads this
// list to fetch only what has changed.   node tools/files.mjs [root] [output]
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const root = path.resolve(process.argv[2] || path.dirname(path.dirname(fileURLToPath(import.meta.url)))), out = process.argv[3] || path.join(root, 'files.json');
const files = {}, walk = (p) => { const f = path.join(root, p), s = fs.statSync(f); if (s.isDirectory()) { for (const n of fs.readdirSync(f).sort()) walk(`${p}/${n}`); return; } files[p] = [s.size, createHash('sha256').update(fs.readFileSync(f)).digest('hex')]; };
for (const p of ['index.html', 'css', 'js', 'vendor', 'assets']) walk(p);
const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 12), E = process.env;
fs.writeFileSync(out, JSON.stringify({ format: 1, version, commit: (E.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7), branch: E.VERCEL_GIT_COMMIT_REF || '', date: new Date().toISOString(), files })); console.log(Object.keys(files).length, 'files,', (Object.values(files).reduce((a, f) => a + f[0], 0) / 1e6).toFixed(1), 'MB, version', version);
