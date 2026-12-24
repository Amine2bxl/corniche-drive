// Static checks: every module parses, every import and asset path exists, the manifest is current.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { ROOT, read, list } from './helpers.mjs';
const JS = list('js', /\.js$/);
test('modules parse', () => { for (const f of JS) { const r = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: read(f), encoding: 'utf8' }); assert.equal(r.status, 0, f + '\n' + r.stderr); } });
test('imports resolve', () => { for (const f of JS) for (const [, s] of String(read(f)).matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)) { const p = s === 'three' ? 'vendor/three/three.module.js' : s.startsWith('three/addons/') ? 'vendor/three/addons/' + s.slice(13) : path.join('js', s); assert.ok(fs.existsSync(path.join(ROOT, p)), `${f} imports ${s}`); } });
test('literal asset paths exist', () => { for (const f of JS) for (const [, s] of String(read(f)).matchAll(/['"`](assets\/[\w./-]+\.\w+)['"`]/g)) assert.ok(fs.existsSync(path.join(ROOT, s)), `${f} loads ${s}`); });
test('manifest is up to date', () => { const r = spawnSync(process.execPath, ['tools/manifest.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); });
test('no silent error handling', () => { for (const f of JS) { const bare = String(read(f)).match(/catch\s*(\(\w*\))?\s*\{\s*\}/g); assert.equal(bare, null, `${f}: ${bare}`); } });
