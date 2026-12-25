// The game on this computer: keeps a copy of each version in a store and brings only the changed files. No Electron in here, so that it can be tested alone.
//   <dir>/store/ab/<sha256>    files by content, shared by all versions and channels
//   <dir>/<channel>.json       the version to open, replaced in one go once every file of it is there and checked
import fs from 'node:fs/promises'; import sync from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const sha = (b) => createHash('sha256').update(b).digest('hex'), PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[\w][\w.\- /]*$/, HASH = /^[0-9a-f]{64}$/, MOST = 1.5e9;
export class NeedLogin extends Error {}

/** Refuses anything that is not a plain list of files of a sane size. */
export function check(list) {
  if (!list || list.format !== 1 || typeof list.version !== 'string' || !/^[\w.-]{1,64}$/.test(list.version) || !list.files || typeof list.files !== 'object') throw new Error('Liste de fichiers illisible'); const all = Object.entries(list.files); let total = 0;
  if (all.length > 5000 || !list.files['index.html']) throw new Error('Liste de fichiers incomplète'); for (const [p, f] of all) { if (!PATH.test(p) || !Array.isArray(f) || !Number.isInteger(f[0]) || f[0] < 0 || !HASH.test(f[1])) throw new Error('Fichier refusé : ' + p.slice(0, 80)); total += f[0]; } if (total > MOST) throw new Error('Version trop lourde'); return list;
}

export class Store {
  constructor(dir) { this.dir = dir; }
  blob(h) { return path.join(this.dir, 'store', h.slice(0, 2), h); }
  /** The version of a channel that can be opened right now, or null. */
  async current(channel) { try { const l = check(JSON.parse(await fs.readFile(path.join(this.dir, channel + '.json'), 'utf8'))); return (await this.missing(l)).length ? null : l; } catch (e) { if (e.code !== 'ENOENT') console.warn('Stored version not usable:', e.message); return null; } }
  async missing(list) { const need = new Map(), out = []; for (const [p, [size, h]] of Object.entries(list.files)) if (!need.has(h)) need.set(h, { p, size, h }); await each([...need.values()], 32, async (f) => { const s = await fs.stat(this.blob(f.h)).catch(() => null); if (!s || s.size !== f.size) out.push(f); }); return out; }
  async put(h, data) { const f = this.blob(h), t = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.part`; await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(t, data); await fs.rename(t, f); }
  /** A file, checked: a damaged one is thrown away rather than served, and the next start brings it again. */
  async read(h) { const b = await fs.readFile(this.blob(h)); if (sha(b) === h) return b; await fs.rm(this.blob(h), { force: true }); throw new Error('Fichier abîmé, il sera repris'); }
  async open(channel, list) { await fs.mkdir(this.dir, { recursive: true }); const f = path.join(this.dir, channel + '.json'), t = f + '.part'; await fs.writeFile(t, JSON.stringify(list)); await fs.rename(t, f); }
  /** Forget the files that no channel uses any more. `extra`: versions still being played. */
  async tidy(channels, extra = []) { const keep = new Set(); for (const l of [...extra, ...await Promise.all(channels.map((c) => fs.readFile(path.join(this.dir, c + '.json'), 'utf8').then(JSON.parse).catch(() => null)))]) if (l) for (const [, h] of Object.values(l.files)) keep.add(h); if (!keep.size) return 0; let n = 0; const root = path.join(this.dir, 'store'); for (const d of await fs.readdir(root).catch(() => [])) for (const f of await fs.readdir(path.join(root, d)).catch(() => [])) if (!keep.has(f)) { await fs.rm(path.join(root, d, f), { force: true }); n++; } return n; }
}
async function each(list, n, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await f(list[i++]); })); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What the application must offer to its newer versions. Raised when they need another Electron: only then is a new installation required. */
export const API = 1;
const NAME = /^[\w-]+\.(mjs|cjs|js|html|css|webp|png|svg)$/, NEED = ['shell.mjs', 'update.mjs', 'preload.cjs', 'launcher.html'], idOf = (files) => sha(Object.keys(files).sort().map((n) => `${n}:${files[n][1]}`).join('\n')).slice(0, 16);
export function checkShell(s) {
  if (!s || !Number.isInteger(s.api) || !s.files || typeof s.files !== 'object') throw new Error('Application : liste illisible'); const all = Object.entries(s.files); let total = 0; if (all.length > 40 || NEED.some((n) => !Object.hasOwn(s.files, n))) throw new Error('Application : liste incomplète');
  for (const [n, f] of all) { if (!NAME.test(n) || !Array.isArray(f) || !Number.isInteger(f[0]) || f[0] < 0 || !HASH.test(f[1])) throw new Error('Application : fichier refusé'); total += f[0]; } if (total > 2e7) throw new Error('Application : trop lourde'); return s;
}
/** The code of the application itself.   <dir>/<id>/ one set of files, <dir>/choix.json the one to start. Read before anything else, hence the blocking calls. */
export class Shells {
  /** own: folder of the files that came with the installer. */
  constructor(dir, own) { this.dir = dir; this.file = path.join(dir, 'choix.json'); this.own = own; this.id = null; }
  get choice() { try { return JSON.parse(sync.readFileSync(this.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn('Choice of the application not readable:', e.message); return null; } }
  /** A disk that refuses must never keep the application from starting: false, and the choice stays as it was. */
  write(c) { try { sync.mkdirSync(this.dir, { recursive: true }); sync.writeFileSync(this.file + '.part', JSON.stringify(c)); sync.renameSync(this.file + '.part', this.file); return true; } catch (e) { console.warn('Choice of the application not saved:', e.message); return false; } }
  /** Folder of the set to start, or null for the one of the installer. Three starts in a row that never reached the game: it is put aside for a day. */
  choose() {
    const c = this.choice; if (!c?.id || c.bad) return null; try { checkShell(c); if (c.api !== API || idOf(c.files) !== c.id) return null; const d = path.join(this.dir, c.id); for (const [n, f] of Object.entries(c.files)) if (sha(sync.readFileSync(path.join(d, n))) !== f[1]) throw new Error(`${n} damaged`); if (c.tries >= 3) throw new Error('three starts without reaching the game'); if (!this.write({ ...c, tries: (c.tries || 0) + 1 })) return null; /* without a count, a broken one could start forever */ this.id = c.id; return d; } catch (e) { console.warn('Newer application put aside:', e.message); this.fail(c); return null; }
  }
  fail(c = this.choice) { this.id = null; if (c) this.write({ ...c, bad: Date.now() }); }
  /** The game is on screen: this set works. */
  good() { const c = this.choice; if (this.id && c?.id === this.id && c.tries) this.write({ ...c, tries: 0 }); }
  /** Follows what is published. true: another set will start next time. The choice is written last: until then nothing points to the new files, and they are checked again at each start. */
  async bring(base, s, get) {
    checkShell(s); if (s.api !== API) return false; const id = idOf(s.files), c = this.choice, mine = {}; for (const n of Object.keys(s.files)) mine[n] = [0, sha(await fs.readFile(path.join(this.own, n)).catch(() => Buffer.alloc(0)))];
    if (idOf(mine) === id) { if (c) await fs.rm(this.file, { force: true }); return !!this.id; } if (c?.id === id && !(c.bad && Date.now() - c.bad > 864e5)) return !c.bad && this.id !== id;
    const d = path.join(this.dir, id); await fs.mkdir(d, { recursive: true });
    for (const [n, f] of Object.entries(s.files)) { if (sha(await fs.readFile(path.join(d, n)).catch(() => Buffer.alloc(0))) === f[1]) continue; const r = await get(new URL(`desktop/${n}?v=${f[1].slice(0, 12)}`, base).href, { cache: 'no-store', signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${n} : réponse ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length !== f[0] || sha(b) !== f[1]) throw new Error(`${n} : contenu inattendu`); await fs.writeFile(path.join(d, n), b); }
    if (!this.write({ id, api: s.api, files: s.files, tries: 0 })) return false;
    for (const x of await fs.readdir(this.dir)) if (x !== id && x !== this.id && x !== 'choix.json') await fs.rm(path.join(this.dir, x), { recursive: true, force: true }).catch((e) => console.warn('Old application files kept:', e.message)); return id !== this.id;
  }
}
/** Reads the list of a channel. get: fetch, or something that behaves like it. */
export async function latest(base, get, ms = 8000) {
  const r = await get(new URL('files.json', base).href, { cache: 'no-store', signal: AbortSignal.timeout(ms) }), type = r.headers.get('content-type') || ''; if (r.status === 401 || r.status === 403 || (r.ok && !/json/.test(type)) || (r.status >= 300 && r.status < 400)) throw new NeedLogin('Connexion nécessaire'); if (!r.ok) throw new Error(`Serveur : réponse ${r.status}`); return check(await r.json());
}
/** Brings a version into the store. Each file is checked against its hash; the channel only moves to the new version once they are all there. */
export async function bring(store, channel, base, list, get, progress = () => {}) {
  const need = (await store.missing(list)).sort((a, b) => b.size - a.size), total = need.reduce((a, f) => a + f.size, 0); let done = 0; progress(0, total);
  await each(need, 8, async (f) => { for (let k = 0; ; k++) { try { const r = await get(new URL(f.p.split('/').map(encodeURIComponent).join('/') + '?v=' + f.h.slice(0, 12), base).href, { cache: 'no-store', signal: AbortSignal.timeout(60000 + Math.round(f.size / 50)) }); if (!r.ok) throw new Error(`${f.p} : réponse ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length !== f.size || sha(b) !== f.h) throw new Error(`${f.p} : contenu inattendu`); await store.put(f.h, b); done += f.size; progress(done, total); return; } catch (e) { if (k === 3) throw e; await wait(300 * 3 ** k); } } });
  await store.open(channel, list); return need.length;
}
