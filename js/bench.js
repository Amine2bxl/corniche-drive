// Measures the three driving views under the same conditions: same place, same speed, same light, same definition. The only thing that changes is the camera.
// The numbers stay on this machine: the report is shown in the settings and can be copied, nothing is sent.
import { Q } from './core.js';
import { SPOTS } from './drive.js';

export const TRIAL = [['front', 'Avant'], ['chase', 'Troisième personne'], ['cockpit', 'Cockpit']];
const mean = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
/** Intervals between pictures, in milliseconds. low: pictures per second during the slowest hundredth. spikes: pictures at least twice as long as the usual one. */
export function stats(ms) {
  if (!ms.length) return { fps: 0, low: 0, mean: 0, worst: 0, spikes: 0, n: 0 }; const s = [...ms].sort((a, b) => a - b), mid = s[s.length >> 1], tail = s.slice(-Math.max(1, Math.round(s.length / 100)));
  return { fps: 1000 / mean(ms), low: 1000 / mean(tail), mean: mean(ms), worst: s[s.length - 1], spikes: ms.filter((x) => x > mid * 2 && x > mid + 4).length, n: ms.length };
}
/** How far the slowest view falls behind the fastest one, 0 to 1. The card's own time says more than the pictures shown, which stop at the rate of the screen. */
export function gap(rows) { const v = rows.map((r) => r.gpu || r.mean).filter((x) => x > 0); return v.length > 1 ? 1 - Math.min(...v) / Math.max(...v) : 0; }

/** Memory of the graphics card in megabytes, counted from what was sent to it. An estimate: the driver does not say. */
export function videoMemory(app) {
  const T = new Set(), G = new Set(); let tex = 0, geo = 0; const px = (t) => { if (!t?.isTexture || T.has(t)) return; T.add(t); const i = t.image || t.source?.data, w = i?.width || 0, h = i?.height || 0; if (t.isCompressedTexture && t.mipmaps?.length) { tex += t.mipmaps.reduce((s, m) => s + (m.data?.byteLength || Math.ceil(m.width / 4) * Math.ceil(m.height / 4) * 16), 0); return; } const b = t.type === 1016 ? 8 : t.type === 1015 ? 16 : 4; tex += w * h * (i?.depth || 1) * b * (t.isCubeTexture ? 6 : 1) * (t.generateMipmaps ? 4 / 3 : 1); };
  app.scene.traverse((o) => { for (const m of [].concat(o.material || [])) { for (const k in m) px(m[k]); const u = { ...m.uniforms, ...m.userData?.u }; for (const k in u) px(u[k]?.value); } const g = o.geometry; if (g && !G.has(g)) { G.add(g); for (const a of [...Object.values(g.attributes), g.index]) geo += (a?.array || a?.data?.array)?.byteLength || 0; } });
  const seen = new Set(), rt = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.isRenderTarget) { px(o.texture); if (o.depthTexture) px(o.depthTexture); else if (o.depthBuffer) tex += o.width * o.height * 4; } else if (Array.isArray(o)) o.forEach(rt); }; for (const h of [app.post, app.live]) for (const k in h) rt(h[k]);
  return { tex: tex / 1048576, geo: geo / 1048576 };
}
/** Name of the graphics card as the browser gives it. */
export function card(renderer) { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); }

export class Bench {
  /** settle: seconds left out after each change of view. time: seconds measured per view. */
  constructor(app) { this.app = app; this.on = false; this.settle = 2; this.time = 8; this.speed = 14; this.report = null; }
  /** Starts on the road. done(report) at the end, or done(null) when the player gives up. */
  start(done) {
    const a = this.app, d = a.drive; if (this.on || a.mode !== 'drive') return false; this.on = true; this.done = done; this.keep = { cam: d.rig.id, s: d.v.P.s, dir: d.pd, time: a.time, auto: a.auto }; if (a.time === 'cycle') a.time = a.sky.id; /* the light stands still */
    this.rows = []; this.i = -1; this.next(); return true;
  }
  next() {
    const a = this.app, d = a.drive; this.i++; if (this.i === TRIAL.length) return this.finish(); const sp = SPOTS.find((s) => s.id === 'port') || SPOTS[0]; d.move(sp.s, sp.d || 1); d.film = { speed: this.speed }; d.rig.use(TRIAL[this.i][0]); d.v.moving(this.speed); d.traffic.clear(d.v.P.s, d.pd, 60); d.camera(0, true); a.world.veg.update(a.camera.position, true);
    this.t = 0; this.ms = []; this.cpu = []; this.gpu = []; this.calls = this.tris = 0; a.ui?.toast(`Mesure ${this.i + 1} sur ${TRIAL.length} : ${TRIAL[this.i][1]}`, (this.settle + this.time) * 1000);
  }
  /** One picture: seconds since the last one, milliseconds spent preparing it. */
  tick(dt, cpu) {
    if (!this.on) return; const a = this.app; if (a.mode !== 'drive' || a.paused || a.drive.rig.id !== TRIAL[this.i][0]) return this.finish(true); this.t += dt; if (this.t < this.settle) return; if (this.t < this.settle + this.time) { this.ms.push(dt * 1000); this.cpu.push(cpu); const r = a.renderer.info.render; this.calls += r.calls; this.tris += r.triangles; return; }
    const n = Math.max(1, this.ms.length); this.rows.push({ id: TRIAL[this.i][0], name: TRIAL[this.i][1], ...stats(this.ms), cpu: mean(this.cpu), gpu: mean(this.gpu), calls: Math.round(this.calls / n), tris: Math.round(this.tris / n) }); this.next();
  }
  /** Time of the graphics card for one picture, as soon as it is known. */
  sample(ms) { if (this.on && this.t > this.settle + .1) this.gpu.push(ms); }
  finish(cut) {
    const a = this.app, d = a.drive, k = this.keep; this.on = false; a.auto = k.auto; if (d.film) d.film = null; if (a.mode === 'drive') { d.rig.use(k.cam === 'free' ? 'chase' : k.cam); d.move(k.s, k.dir); } a.time = k.time;
    if (!cut) { const m = videoMemory(a); this.report = { rows: this.rows, gap: gap(this.rows), card: card(a.renderer), res: { ...a.res }, tier: Q.name, hz: a.hz, light: a.sky.id, weather: a.weather || 'dry', car: a.carId, tex: m.tex, geo: m.geo, start: a.readyAt / 1000 }; }
    const f = this.done; this.done = null; f?.(cut ? null : this.report);
  }
}
const N = (x, k = 1) => x.toFixed(k).replace('.', ',');
/** The report as plain text, to be pasted elsewhere. */
export function text(r) {
  return [`Corniche, mesure de fluidité`, `Carte : ${r.card}`, `Voiture ${r.car}, ${r.tier}, sortie ${r.res.W} × ${r.res.H}, calcul 3D ${r.res.iw} × ${r.res.ih}, écran ${r.hz} Hz, ${r.light}, ${r.weather}`,
    ...r.rows.map((v) => `${v.name} : ${N(v.fps)} images/s, 1 % les plus lentes ${N(v.low)}, image ${N(v.mean, 2)} ms, pire ${N(v.worst)} ms, à-coups ${v.spikes}, processeur ${N(v.cpu, 2)} ms, carte ${v.gpu ? N(v.gpu, 2) + ' ms' : 'non donnée par le navigateur'}, ${v.calls} appels, ${N(v.tris / 1e6, 2)} M triangles`),
    `Écart entre la vue la plus lourde et la plus légère : ${Math.round(r.gap * 100)} %`, `Mémoire vidéo estimée : ${Math.round(r.tex)} Mo de textures, ${Math.round(r.geo)} Mo de géométrie`, `Ouverture du garage : ${N(r.start)} s`].join('\n');
}
/** The report as a table for the settings page. */
export function table(r) {
  const row = (n, f) => `<tr><th scope="row">${n}</th>${r.rows.map((v) => `<td>${f(v)}</td>`).join('')}</tr>`; return `<table class="bench"><thead><tr><td></td>${r.rows.map((v) => `<th scope="col">${v.name}</th>`).join('')}</tr></thead><tbody>${row('Images par seconde', (v) => N(v.fps, 0))}${row('1 % les plus lentes', (v) => N(v.low, 0))}${row('Durée d’une image', (v) => N(v.mean, 2) + ' ms')}${row('Pire image', (v) => N(v.worst) + ' ms')}${row('À-coups', (v) => v.spikes)}${row('Processeur', (v) => N(v.cpu, 2) + ' ms')}${row('Carte graphique', (v) => v.gpu ? N(v.gpu, 2) + ' ms' : 'non donnée')}${row('Appels de dessin', (v) => v.calls)}</tbody></table>`;
}
