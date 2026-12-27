// Draws the in-car displays away from the main thread and hands over only the pixels that changed.
import { Painter, Diff } from './screens-draw.js';
const cars = {}, make = (w, h) => new OffscreenCanvas(w, h);
const send = (id, tick) => { const c = cars[id], L = []; for (const n in c.diff) if (c.p[n].fresh) for (const q of c.diff[n].take()) L.push({ n, ...q }); postMessage({ id, tick, L }, L.map((q) => q.data.buffer)); };
const face = (w) => new FontFace('Barlow Semi Condensed', `url(${new URL(`../css/fonts/barlow-semi-condensed-latin-${w}-normal.woff2`, import.meta.url)})`, { weight: String(w) }).load().then((f) => self.fonts.add(f));
const fonts = Promise.all([500, 600, 700].map(face)).catch((e) => console.warn('Typeface of the displays', e));
self.onmessage = async ({ data: m }) => {
  if (m.make) { const p = new Painter(m.make, m.k, make), diff = {}; for (const n in p) if (p[n]?.c) diff[n] = new Diff(p[n]); cars[m.make] = { p, diff }; await fonts; p.still(); send(m.make); return; }
  const c = cars[m.id]; if (m.track) { c.p.track = m.track; return; } c.p.paint(m.s, m.boot, m.clock); send(m.id, true);
};
