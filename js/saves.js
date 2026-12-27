// The player's own cars: named configurations, kept on this machine. load(key, fallback) and save(key, value) reach the storage.
export const MAX = 24;
const clean = (n) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 32);
export class Saves {
  constructor(load, save) { this.load = load; this.save = save; }
  list(car) { const L = this.load('mine.' + car, []); return Array.isArray(L) ? L.filter((x) => x && x.id && x.cfg) : []; }
  put(car, L) { this.save('mine.' + car, L); return L; }
  /** A name of its own: a second « Nuit » becomes « Nuit 2 ». */
  name(car, n, but) { const used = new Set(this.list(car).filter((x) => x.id !== but).map((x) => x.name.toLowerCase())), base = clean(n) || 'Ma voiture'; let out = base; for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 28)} ${i}`; return out; }
  /** null when the garage is full. */
  add(car, n, cfg, id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)) { const L = this.list(car); if (L.length >= MAX) return null; const x = { id, name: this.name(car, n), cfg: { ...cfg } }; this.put(car, [...L, x]); return x; }
  rename(car, id, n) { const to = this.name(car, n, id); this.put(car, this.list(car).map((x) => x.id === id ? { ...x, name: to } : x)); return to; }
  replace(car, id, cfg) { this.put(car, this.list(car).map((x) => x.id === id ? { ...x, cfg: { ...cfg } } : x)); }
  remove(car, id) { this.put(car, this.list(car).filter((x) => x.id !== id)); }
  get(car, id) { return this.list(car).find((x) => x.id === id) || null; }
}
