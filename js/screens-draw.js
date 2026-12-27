// Artwork of the in-car displays: instrument cluster, infotainment, climate panel, switchgear print. Knows neither the page nor three.js, so it also runs in a worker.
// Every figure shown comes from the simulation (engine, position, controls); nothing is a decorative number.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

class Sheet {
  /** w,h: layout units. k: pixels per unit. The canvas stays in main memory: its pixels are handed over without waiting for the graphics card. */
  constructor(w, h, k, make) { this.w = w; this.h = h; this.k = k; this.c = make(Math.round(w * k), Math.round(h * k)); this.x = this.c.getContext('2d', { alpha: false, willReadFrequently: true }); this.fresh = false; }
  // The artwork is stored upside-down in the source UV layout.
  begin(bg = '#000') { const x = this.x, k = this.k; x.setTransform(k, 0, 0, -k, 0, this.h * k); x.globalAlpha = 1; x.fillStyle = bg; x.fillRect(0, 0, this.w, this.h); x.lineCap = 'butt'; x.lineJoin = 'round'; x.textAlign = 'center'; x.textBaseline = 'middle'; return x; }
  end() { this.fresh = true; }
}
const F = (w, s) => `${w} ${s}px "Barlow Semi Condensed","Arial Narrow",Arial,sans-serif`;
const T = (x, s, px, py, font, col, al = 'center') => { x.font = font; x.fillStyle = col; x.textAlign = al; x.fillText(s, px, py); };
const line = (x, w, col, ...p) => { x.lineWidth = w; x.strokeStyle = col; x.beginPath(); for (let i = 0; i < p.length; i += 2) i ? x.lineTo(p[i], p[i + 1]) : x.moveTo(p[0], p[1]); x.stroke(); };
const arc = (x, w, col, cx, cy, r, a, b) => { if (b - a < 1e-3) return; x.lineWidth = w; x.strokeStyle = col; x.beginPath(); x.arc(cx, cy, r, a, b); x.stroke(); };
const rr = (x, a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };

// ---- pictograms, drawn in a 24-unit box centred on (cx, cy)
const ICON = {
  arrowL: (x) => { x.beginPath(); x.moveTo(-10, 0); x.lineTo(0, -9); x.lineTo(0, -4); x.lineTo(10, -4); x.lineTo(10, 4); x.lineTo(0, 4); x.lineTo(0, 9); x.fill(); },
  arrowR: (x) => { x.scale(-1, 1); ICON.arrowL(x); },
  low: (x) => { x.beginPath(); x.moveTo(1, -8); x.quadraticCurveTo(12, -8, 11, 0); x.quadraticCurveTo(12, 8, 1, 8); x.quadraticCurveTo(-2, 0, 1, -8); x.stroke(); for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(-3, -7 + i * 4); x.lineTo(-11, -4 + i * 4); x.stroke(); } },
  high: (x) => { x.beginPath(); x.moveTo(1, -8); x.quadraticCurveTo(12, -8, 11, 0); x.quadraticCurveTo(12, 8, 1, 8); x.quadraticCurveTo(-2, 0, 1, -8); x.stroke(); for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(-3, -6 + i * 4); x.lineTo(-11, -6 + i * 4); x.stroke(); } },
  hazard: (x) => { for (const s of [11, 6]) { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * 1.05, s * .75); x.lineTo(-s * 1.05, s * .75); x.closePath(); x.stroke(); } },
  esc: (x) => { rr(x, -7, -9, 14, 9, 3); x.stroke(); x.beginPath(); x.moveTo(-6, 3); x.quadraticCurveTo(-1, 6, -6, 10); x.moveTo(6, 3); x.quadraticCurveTo(1, 6, 6, 10); x.stroke(); },
  abs: (x) => { x.beginPath(); x.arc(0, 0, 8, 0, 7); x.moveTo(-9.5, -5.5); x.arc(0, 0, 11, 3.67, 2.62, true); x.stroke(); x.beginPath(); x.arc(0, 0, 11, -.52, .52); x.stroke(); T(x, 'ABS', 0, .6, F(700, 7.4), x.fillStyle); },
  park: (x) => { x.beginPath(); x.arc(0, 0, 8, 0, 7); x.stroke(); x.beginPath(); x.arc(0, 0, 11, 2.62, 3.67); x.stroke(); x.beginPath(); x.arc(0, 0, 11, -.52, .52); x.stroke(); T(x, 'P', 0, .8, F(700, 13), x.fillStyle); },
  engine: (x) => { x.beginPath(); x.moveTo(-6, -4); x.lineTo(-2, -4); x.lineTo(-2, -7); x.lineTo(-5, -7); x.lineTo(3, -7); x.lineTo(0, -7); x.lineTo(0, -4); x.lineTo(4, -4); x.lineTo(7, -1); x.lineTo(7, 1); x.lineTo(10, 1); x.lineTo(10, -2); x.lineTo(10, 7); x.lineTo(10, 4); x.lineTo(7, 4); x.lineTo(7, 7); x.lineTo(-3, 7); x.lineTo(-6, 4); x.closePath(); x.moveTo(-6, 0); x.lineTo(-10, 0); x.moveTo(-10, -3); x.lineTo(-10, 3); x.stroke(); },
  fan: (x) => { for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.beginPath(); x.ellipse(0, -5.6, 3.6, 5, .35, 0, 7); x.stroke(); } x.beginPath(); x.arc(0, 0, 1.6, 0, 7); x.fill(); },
  seat: (x) => { x.beginPath(); x.moveTo(-6, -10); x.lineTo(-3, -10); x.lineTo(0, 2); x.lineTo(8, 3); x.quadraticCurveTo(10, 6, 7, 7); x.lineTo(-3, 7); x.quadraticCurveTo(-5, 6, -5.5, 3); x.closePath(); x.stroke(); },
  heat: (x) => { ICON.seat(x); for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(1 + i * 3.4, -8); x.quadraticCurveTo(3 + i * 3.4, -6, 1 + i * 3.4, -4); x.quadraticCurveTo(-1 + i * 3.4, -2, 1 + i * 3.4, 0); x.stroke(); } },
  recirc: (x) => { x.beginPath(); x.moveTo(-11, 4); x.quadraticCurveTo(-11, 0, -7, 0); x.lineTo(-4, -5); x.lineTo(4, -5); x.lineTo(7, 0); x.quadraticCurveTo(11, 0, 11, 4); x.closePath(); x.stroke(); for (const s of [-1, 1]) { x.beginPath(); x.arc(s * 6, 5, 2.2, 0, 7); x.stroke(); } x.beginPath(); x.arc(0, -.5, 2.4, .6, 5.2); x.stroke(); },
  front: (x) => { x.beginPath(); x.moveTo(-9, 2); x.quadraticCurveTo(-10, -8, -6, -8); x.quadraticCurveTo(0, -10, 6, -8); x.quadraticCurveTo(10, -8, 9, 2); x.quadraticCurveTo(0, -1, -9, 2); x.stroke(); for (let i = -1; i < 2; i++) { x.beginPath(); x.moveTo(i * 5, 3); x.quadraticCurveTo(i * 5 + 2, 6, i * 5, 9); x.stroke(); } },
  rear: (x) => { rr(x, -9, -8, 18, 11, 3); x.stroke(); for (let i = -1; i < 2; i++) { x.beginPath(); x.moveTo(i * 5, 1); x.quadraticCurveTo(i * 5 + 2, 5, i * 5, 9); x.stroke(); } },
  home: (x) => { x.beginPath(); x.moveTo(-9, 0); x.lineTo(0, -8); x.lineTo(9, 0); x.moveTo(-6, -2); x.lineTo(-6, 8); x.lineTo(6, 8); x.lineTo(6, -2); x.stroke(); },
  off: (x) => { x.beginPath(); x.arc(0, 1, 7, -1.05, 4.2); x.moveTo(0, -9); x.lineTo(0, -1); x.stroke(); },
  phone: (x) => { x.lineWidth *= 1.8; x.beginPath(); x.arc(4, -4, 9, 1.75, 2.95); x.stroke(); x.beginPath(); x.arc(-5, -4.6, 1.6, 0, 7); x.arc(2.4, 4.8, 1.6, 0, 7); x.fill(); },
  voice: (x) => { x.beginPath(); x.arc(-3, 0, 5, -2.2, 2.2); x.moveTo(5, -5); x.quadraticCurveTo(8, 0, 5, 5); x.moveTo(8, -7); x.quadraticCurveTo(12, 0, 8, 7); x.stroke(); },
  back: (x) => { x.beginPath(); x.moveTo(-8, 5); x.lineTo(3, 5); x.arc(3, 0, 5, 1.57, -1.57, true); x.lineTo(-7, -5); x.moveTo(-3, -9); x.lineTo(-8, -5); x.lineTo(-3, -1); x.stroke(); },
  next: (x) => { for (const o of [-6, 1]) { x.beginPath(); x.moveTo(o, -5); x.lineTo(o + 6, 0); x.lineTo(o, 5); x.closePath(); x.stroke(); } line(x, x.lineWidth, x.strokeStyle, 9, -5, 9, 5); },
  prev: (x) => { x.scale(-1, 1); ICON.next(x); },
  wheel: (x) => { x.beginPath(); x.arc(0, 0, 9, 0, 7); x.moveTo(-8, -1); x.lineTo(8, -1); x.moveTo(0, 0); x.lineTo(0, 8); x.stroke(); },
  vol: (x) => { x.beginPath(); x.moveTo(-8, -3); x.lineTo(-4, -3); x.lineTo(1, -7); x.lineTo(1, 7); x.lineTo(-4, 3); x.lineTo(-8, 3); x.closePath(); x.stroke(); x.beginPath(); x.arc(1, 0, 5, -.9, .9); x.stroke(); x.beginPath(); x.arc(1, 0, 8.5, -.9, .9); x.stroke(); },
  sun: (x) => { x.beginPath(); x.arc(0, 0, 4, 0, 7); x.stroke(); for (let i = 0; i < 8; i++) { x.rotate(Math.PI / 4); x.beginPath(); x.moveTo(0, -7); x.lineTo(0, -10); x.stroke(); } },
  fuel: (x) => { rr(x, -8, -9, 11, 18, 1.5); x.stroke(); rr(x, -5.5, -6.5, 6, 5, .6); x.stroke(); x.beginPath(); x.moveTo(3, 0); x.quadraticCurveTo(6, 0, 6, 4); x.quadraticCurveTo(7.5, 9, 9, 4); x.lineTo(9, -3); x.lineTo(6, -6); x.stroke(); },
  oil: (x) => { x.beginPath(); x.moveTo(-9, -1); x.lineTo(-5, 6); x.lineTo(5, 6); x.lineTo(8, -2); x.lineTo(11, -5); x.moveTo(-9, -1); x.lineTo(6, -1); x.moveTo(-2, -1); x.lineTo(-2, -5); x.moveTo(-5, -5); x.lineTo(1, -5); x.stroke(); },
  temp: (x) => { rr(x, -2, -10, 4, 13, 2); x.stroke(); x.beginPath(); x.arc(0, 5, 3.6, 0, 7); x.fill(); for (let i = 0; i < 3; i++) line(x, x.lineWidth, x.strokeStyle, 4, -8 + i * 3.4, 7, -8 + i * 3.4); },
};
export const icon = (x, id, cx, cy, s = 24, col = '#fff', w = 1.5) => { x.save(); x.translate(cx, cy); x.scale(s / 24, s / 24); x.strokeStyle = x.fillStyle = col; x.lineWidth = w; x.lineCap = 'round'; ICON[id](x); x.restore(); };

const RS = { red: '#ff2a1c', dim: '#8d96a1', mid: '#c6cdd5', line: '#2a3038' };

/** Sizes in layout units, and how many pixels each unit gets. */
export const SHEETS = { rs6: { gauge: [1024, 456, 2], map: [768, 428, 2], aux: [768, 640, 1.5], print: [2048, 512, 2] }, svj: { gauge: [1024, 410, 2], map: [768, 250, 2] } };

/** Draws the displays of one car. make(w, h) gives a canvas. */
export class Painter {
  constructor(type, k, make) {
    this.type = type; const rs = type === 'rs6'; for (const n in SHEETS[type]) { const [w, h, m] = SHEETS[type][n]; this[n] = new Sheet(w, h, Math.min(k, m), make); }
    this.n = 0; this.track = null; this.s = { rpm: 0, speed: 0, gear: 'P', redline: rs ? 6800 : 8700, x: 0, z: 0, yaw: 0, street: '' }; this.boot = 9; this.still();
  }
  /** What does not depend on driving. Again once the typeface has arrived. */
  still() { if (this.type === 'rs6') { this.drawPrint(); this.drawClimate(this.s); } this.draw(this.s); this.drawMap(this.s); }
  paint(s, boot, clock) {
    this.s = s; this.boot = boot; this.clock = clock; const dark = s.state === 'off'; if (dark && this.dark) return; this.dark = dark; this.draw(s); if (this.n++ % 3 === 0 || dark) this.drawMap(s); const ck = `${s.hazard}|${s.esc}|${s.modeId}|${s.amb}|${dark}`; if (this.aux && ck !== this.ck) { this.ck = ck; this.drawClimate(s); }
  }
  /** Wake-up: the name of the car, then the instruments fade in. Dark with the ignition off. */
  wake(g, name) { const b = this.boot ?? 9; if (b > 2.2) return; const x = g.x; x.globalAlpha = clamp(1 - (b - 1.1) / .8, 0, 1); x.fillStyle = '#000'; x.fillRect(0, 0, g.w, g.h); if (name && b > 0) { x.globalAlpha = clamp(b / .35, 0, 1) * clamp((1.5 - b) / .4, 0, 1); T(x, name, g.w / 2, g.h / 2, F(600, g.h * .13), '#fff'); x.fillStyle = this.type === 'rs6' ? RS.red : '#ffb400'; const w = 260 * clamp(b / .9, 0, 1); x.fillRect(g.w / 2 - w / 2, g.h / 2 + g.h * .11, w, 3); } x.globalAlpha = 1; }
  /** One line of status the driver must see now: launch control first, then the engine, then warnings. */
  message(s) {
    if (s.launch === 'armed') return ['Launch Control', 'Régime en montée', '#ffb300']; if (s.launch === 'ready') return ['Launch Control prêt', 'Lâche le frein', '#2fe05a']; if (s.launch === 'go') return ['Launch Control', 'Actif', '#2fe05a']; if (s.state === 'stalled') return ['Moteur calé', 'Frein et START', '#ff3b2c']; if (s.state === 'ignition') return ['Contact', 'Frein et START', '#ffffff']; if (s.state === 'starting') return ['Démarrage', '', '#ffffff']; if (s.warn) return [s.warn, '', '#ffb300']; return null;
  }
  draw(s) { if (this.type === 'rs6') this.drawRS(s); else this.drawSVJ(s); this.gauge.end(); }

  // ---------------------------------------------------------------- Audi virtual cockpit, RS layout
  drawRS(s) {
    const g = this.gauge, x = g.begin('#040506'), W = g.w; const dial = (cx, val, max, step, sub, num, red, big, unit) => {
      const cy = 232, r = 186, a0 = Math.PI * .75, sw = Math.PI * 1.5, A = (v) => a0 + sw * v / max, f = clamp(val, 0, max);
      let gr = x.createRadialGradient(cx, cy, 96, cx, cy, r); gr.addColorStop(0, '#0a0c0f'); gr.addColorStop(.55, '#1a1e24'); gr.addColorStop(.92, '#2b3139'); gr.addColorStop(1, '#14171b'); arc(x, r - 96, gr, cx, cy, (r + 96) / 2, a0 - .03, a0 + sw + .03);
      gr = x.createRadialGradient(cx, cy, 96, cx, cy, r); gr.addColorStop(0, 'rgba(255,30,16,0)'); gr.addColorStop(1, 'rgba(255,36,20,.55)'); if (f > 0) arc(x, r - 98, gr, cx, cy, (r + 98) / 2, a0, A(f));
      if (red < max) arc(x, 7, '#c4150c', cx, cy, r - 5, A(red), a0 + sw);
      arc(x, 2.2, '#dfe4ea', cx, cy, r, a0 - .03, a0 + sw + .03); arc(x, 1.6, '#59616b', cx, cy, 96, 0, 7); 
      for (let v = 0; v <= max + 1e-6; v += step / sub) { const a = A(v), c = Math.cos(a), n = Math.sin(a), M = Math.abs(v / step - Math.round(v / step)) < 1e-4, col = v >= red - 1e-6 ? RS.red : M ? '#fff' : '#98a1ab'; line(x, M ? 3.2 : 1.4, col, cx + c * (r - 3), cy + n * (r - 3), cx + c * (r - (M ? 20 : 12)), cy + n * (r - (M ? 20 : 12))); if (M && num(v) !== '') T(x, num(v), cx + c * (r - 40), cy + n * (r - 40), F(500, max > 20 ? 22 : 28), v >= red - 1e-6 ? RS.red : '#e8ecf1'); }
      const a = A(f), c = Math.cos(a), n = Math.sin(a); x.shadowColor = '#ff2010'; x.shadowBlur = 14 * g.k; line(x, 5, '#ff2d1c', cx + c * 98, cy + n * 98, cx + c * (r - 1), cy + n * (r - 1)); x.shadowBlur = 0; line(x, 1.6, '#ffc9c0', cx + c * 104, cy + n * 104, cx + c * (r - 4), cy + n * (r - 4));
      T(x, big, cx, cy - 4, F(600, 92), '#fff'); T(x, unit, cx, cy + 54, F(500, 20), RS.dim);
    };
    const red = (s.redline || 6800) / 1000; dial(200, s.rpm / 1000, 8, 1, 5, (v) => Math.round(v), red, String(s.gear), '1/min × 1000'); dial(W - 200, s.speed, 320, 20, 2, (v) => Math.round(v) % 40 ? '' : Math.round(v), 999, String(Math.round(s.speed)), 'km/h');
    // centre column
    const cx = W / 2, rs = /^RS/.test(s.mode || ''), name = rs ? s.mode.slice(2) : s.mode || 'Auto'; if (rs) { x.fillStyle = '#c4150c'; rr(x, cx - 31, 26, 38, 30, 3); x.fill(); T(x, 'RS', cx - 12, 42, F(700, 24), '#fff'); T(x, name, cx + 21, 42, F(700, 28), '#fff'); } else T(x, name, cx, 42, F(600, 26), '#fff'); line(x, 1.4, RS.line, cx - 92, 70, cx + 92, 70);
    ['P', 'R', 'N', 'D'].forEach((c, i) => { const on = s.sel === c || (!s.sel && c === 'P'); T(x, c, 200 + (i - 1.5) * 34, 376, F(on ? 700 : 500, on ? 30 : 24), on ? '#fff' : '#59626c'); }); if (s.sel === 'D' && s.auto === false) T(x, 'M', 200 + 2.5 * 34, 376, F(700, 30), RS.red);
    const bar = (y, lab, v, mx, txt) => { T(x, lab, cx - 92, y, F(500, 18), RS.dim, 'left'); T(x, txt, cx + 92, y, F(600, 22), '#fff', 'right'); x.fillStyle = '#1b2026'; x.fillRect(cx - 92, y + 15, 184, 5); x.fillStyle = v / mx > .85 ? RS.red : '#e9edf2'; x.fillRect(cx - 92, y + 15, 184 * clamp(v / mx, 0, 1), 5); };
    bar(92, 'Puissance', s.power || 0, s.pmax || 600, `${Math.max(0, s.power || 0) | 0} ch`); bar(132, 'Couple', s.torque || 0, s.tmax || 800, `${Math.max(0, s.torque || 0) | 0} Nm`); bar(172, 'Pression', s.boost || 0, 1.6, `${(s.boost || 0).toFixed(1)} bar`);
    const msg = this.message(s); if (msg) { x.fillStyle = '#0d1115'; rr(x, cx - 96, 212, 192, 122, 6); x.fill(); x.fillStyle = msg[2]; x.fillRect(cx - 96, 212, 192, 4); const sz = msg[0].length > 15 ? 22 : 26; T(x, msg[0], cx, msg[1] ? 256 : 276, F(700, sz), '#fff'); if (msg[1]) T(x, msg[1], cx, 294, F(600, 22), msg[2]); }
    else { const gy = 272; for (const r of [22, 44, 66]) arc(x, r === 66 ? 1.8 : 1, r === 66 ? '#6b747f' : '#343b44', cx, gy, r, 0, 7); line(x, 1, '#343b44', cx - 66, gy, cx + 66, gy); line(x, 1, '#343b44', cx, gy - 66, cx, gy + 66); const gx = clamp((s.gx || 0) * 44, -66, 66), gz = clamp((s.gz || 0) * 44, -66, 66); x.fillStyle = RS.red; x.beginPath(); x.arc(cx + gx, gy + gz, 7, 0, 7); x.fill(); T(x, `${Math.hypot(s.gx || 0, s.gz || 0).toFixed(1)} g`, cx + 92, gy + 58, F(500, 18), RS.mid, 'right'); }
    // footer: temperature, clock, odometer, fuel
    line(x, 1.4, RS.line, cx - 92, 356, cx + 92, 356); T(x, s.time || '19:42', cx - 92, 378, F(600, 24), '#fff', 'left'); T(x, `${s.amb ?? 21} °C`, cx + 92, 378, F(500, 22), RS.mid, 'right'); T(x, `${(s.odo || 0).toFixed(1)} km`, cx, 408, F(500, 20), RS.dim);
    const seg = (px, dir, v, ic, warn) => { for (let i = 0; i < 8; i++) { x.fillStyle = i < Math.ceil(v * 8 - .01) ? (warn ? RS.red : '#e9edf2') : '#22282f'; x.fillRect(px + dir * (i * 13) - (dir < 0 ? 10 : 0), 434, 10, 6); } icon(x, ic, px - dir * 20, 436, 22, warn ? RS.red : RS.mid); }; seg(42, 1, clamp(((s.cool ?? 88) - 50) / 80, .02, 1), 'temp', (s.cool ?? 0) > 118); seg(W - 42, -1, clamp(s.fuel ?? 1, 0, 1), 'fuel', (s.fuel ?? 1) < .12);
    this.telltales(x, [[438, 24], [W - 438, 24], [408, 436], [376, 436], [cx, 437, 36]], s); this.wake(g, 'RS 6');
  }
  /** Lamps. With the ignition on and the engine not yet running they all light up, as the bulb check of a real car does. */
  telltales(x, p, s) {
    if (s.left) icon(x, 'arrowL', p[0][0], p[0][1], 32, '#2fe05a'); if (s.right) icon(x, 'arrowR', p[1][0], p[1][1], 32, '#2fe05a'); if (s.low) icon(x, 'low', p[2][0], p[2][1], 23, '#2fe05a', 2); if (s.high) icon(x, 'high', p[3][0], p[3][1], 23, '#3f8cff', 2);
    const test = s.state === 'ignition' || s.state === 'starting' || s.state === 'stalled', blink = Math.sin((this.clock || 0) * 24) > 0, A = '#ffb300', L = []; if (test || s.abs) L.push(['abs', A]); if (test || ((s.esp || s.tc) && blink)) L.push(['esc', A]); else if (s.esc === 'off') L.push(['esc', A, 'OFF']); else if (s.esc === 'sport') L.push(['esc', A, 'SPORT']); if (test) L.push(['engine', A], ['oil', '#ff3b2c']); if (s.epb || s.sel === 'P') L.push(['park', '#ff3b2c']);
    const [cx, y, st] = p[4]; let w = L.reduce((q, l) => q + st + (l[2] ? l[2].length * 9 + 4 : 0), 0), q = cx - w / 2; for (const [ic, col, txt] of L) { icon(x, ic, q + st / 2, y, 25, col, 2); q += st; if (txt) { T(x, txt, q - 2, y + 1, F(700, 17), col, 'left'); q += txt.length * 9 + 4; } }
  }

  // ---------------------------------------------------------------- Aventador SVJ cluster, Corsa layout
  drawSVJ(s) {
    const g = this.gauge, x = g.begin(), W = g.w, H = g.h, cx = W / 2, cy = 300, rx = 336, ry = 262; const a0 = Math.PI * 1.02, sw = Math.PI * .96, P = (v, k) => { const a = a0 + sw * v / 10; return [cx + Math.cos(a) * (rx - k), cy + Math.sin(a) * (ry - k)]; }; const red = (s.redline || 8700) / 1000, f = clamp(s.rpm / 1000, 0, 10), hot = f >= red - .25;
    const band = (from, to, k1, k2, col) => { const n = Math.max(2, Math.ceil((to - from) * 9)); x.fillStyle = col; x.beginPath(); for (let i = 0; i <= n; i++) { const q = P(from + (to - from) * i / n, k1); i ? x.lineTo(...q) : x.moveTo(...q); } for (let i = n; i >= 0; i--) x.lineTo(...P(from + (to - from) * i / n, k2)); x.fill(); };
    band(0, 10, 0, 30, '#141414'); const gr = x.createLinearGradient(cx - rx, 0, cx + rx, 0); gr.addColorStop(0, '#8a5a00'); gr.addColorStop(.5, '#ffb400'); gr.addColorStop(.8, '#ff6a00'); gr.addColorStop(1, '#ff1c0c'); if (f > .01) band(0, f, 0, 30, hot ? '#ff1c0c' : gr); band(red, 10, -9, -4, '#ff1c0c'); band(0, red, -9, -6, '#7d6a34');
    for (let v = 0; v <= 100; v++) { const q = v / 10, M = v % 10 === 0, h = v % 5 === 0, a = P(q, 30), b = P(q, M ? 50 : h ? 42 : 37); line(x, M ? 4 : 1.8, q >= red ? '#ff2a1a' : M ? '#fff' : '#8c8c8c', ...a, ...b); if (M) T(x, String(q), ...P(q, 74), F(700, 36), q >= red - .3 ? '#ff2a1a' : '#fff'); }
    const nb = P(f, -10), nt = P(f, 56); line(x, 6, '#fff', ...nb, ...nt); line(x, 2.5, '#ff2a1a', ...nb, ...nt);
    T(x, String(s.gear), cx, 206, F(700, 140), hot ? '#ff2a1a' : '#fff'); const mc = { strada: '#7fd6ff', sport: '#ffb400', corsa: '#ff2a1a', ego: '#c9a7ff' }[s.modeId] || '#ff2a1a'; T(x, (s.mode || 'Corsa').toUpperCase(), cx - 124, 318, F(700, 25), mc); T(x, s.sel === 'D' ? (s.auto === false ? 'MAN' : 'AUTO') : s.sel === 'R' ? 'R' : 'N', cx + 124, 318, F(700, 25), '#cfcfcf');
    T(x, String(Math.round(s.speed)), cx, 314, F(700, 88), '#fff'); T(x, 'km/h', cx, 360, F(500, 22), '#a9a9a9'); const msg = this.message(s); if (!msg) T(x, `${(s.odo || 0).toFixed(1)} km`, cx, 390, F(500, 18), '#8a8a8a');
    // left and right wings
    const wing = (px, al, d) => { const col = (y, lab, val, u, k, warn) => { T(x, lab, px, y, F(500, 17), '#8f8f8f', al); T(x, val, px, y + 25, F(700, 28), warn ? '#ff2a1a' : '#fff', al); T(x, u, px + d * (x.measureText(val).width + 5), y + 27, F(500, 17), '#a9a9a9', al); x.fillStyle = '#1d1d1d'; x.fillRect(d > 0 ? px : px - 78, y + 45, 78, 5); x.fillStyle = warn ? '#ff2a1a' : '#ffb400'; const w = 78 * clamp(k, 0, 1); x.fillRect(d > 0 ? px : px - w, y + 45, w, 5); }; return col; };
    const L = wing(96, 'left', 1), R = wing(W - 96, 'right', -1); L(188, 'Huile', String(Math.round(s.oil ?? 84)), '°C', ((s.oil ?? 84) - 40) / 110, (s.oil ?? 0) > 138); L(262, 'Eau', String(Math.round(s.cool ?? 82)), '°C', ((s.cool ?? 82) - 40) / 90, (s.cool ?? 0) > 118);
    R(188, 'Puissance', String(Math.max(0, s.power || 0) | 0), 'ch', (s.power || 0) / (s.pmax || 770)); R(262, 'Essence', String(Math.round((s.fuel ?? 1) * 85)), 'L', s.fuel ?? 1, (s.fuel ?? 1) < .12); T(x, s.time || '19:42', 112, 342, F(600, 23), '#fff', 'left'); T(x, `${s.amb ?? 21} °C`, W - 112, 342, F(500, 22), '#cfcfcf', 'right');
    this.telltales(x, [[250, 372], [W - 250, 372], [300, 386], [336, 386], [cx - 118, 196, 40]], s);
    if (msg) { const t = msg[1] ? `${msg[0]} : ${msg[1].toLowerCase()}` : msg[0]; x.font = F(700, 24); const w = x.measureText(t).width + 40; x.fillStyle = msg[2]; rr(x, cx - w / 2, 374, w, 32, 4); x.fill(); T(x, t, cx, 391, F(700, 24), '#000'); } this.wake(g, 'AVENTADOR SVJ');
  }

  // ---------------------------------------------------------------- navigation
  drawMap(s) {
    const g = this.map, rs = this.type === 'rs6', x = g.begin(rs ? '#0c1116' : '#080808'), W = g.w, H = g.h, L = rs ? 62 : 0, mw = rs ? W - 62 - 232 : W - 236, cx = L + mw / 2, cy = H * .66, k = rs ? .52 : .40; x.save(); x.beginPath(); x.rect(L, 0, mw, H); x.clip(); x.translate(cx, cy); x.rotate((s.yaw || 0) + Math.PI); x.scale(-k, -k); x.scale(-1, -1); x.translate(-(s.x || 0), -(s.z || 0));
    if (this.track) { const t = this.track, X = s.x || 0, Z = s.z || 0; x.beginPath(); for (let i = 0, on = false; i < t.length; i += 2) { const near = Math.abs(t[i] - X) < 1500 && Math.abs(t[i + 1] - Z) < 1500; if (near) { if (on) x.lineTo(t[i], t[i + 1]); else x.moveTo(t[i], t[i + 1]); } on = near; } x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#39434e'; x.lineWidth = 30; x.stroke(); x.strokeStyle = rs ? '#e8edf2' : '#ffb400'; x.lineWidth = 17; x.stroke(); }
    x.restore(); x.save(); x.translate(cx, cy); x.fillStyle = 'rgba(255,42,28,.22)'; x.beginPath(); x.arc(0, 0, 26, 0, 7); x.fill(); x.fillStyle = '#ff2a1c'; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -17); x.lineTo(12, 12); x.lineTo(0, 6); x.lineTo(-12, 12); x.closePath(); x.fill(); x.stroke(); x.restore();
    const hd = ((-(s.yaw || 0) * 180 / Math.PI + 180) % 360 + 360) % 360, card = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(hd / 45) % 8];
    if (rs) {
      const fade = x.createLinearGradient(0, 0, 0, 62); fade.addColorStop(0, 'rgba(5,7,9,.95)'); fade.addColorStop(1, 'rgba(5,7,9,0)'); x.fillStyle = fade; x.fillRect(L, 0, mw, 62); T(x, s.street || 'Monaco', L + 18, 25, F(600, 25), '#fff', 'left');
      x.fillStyle = '#07090b'; x.fillRect(0, 0, L, H); ['home', 'wheel', 'vol', 'phone', 'off'].forEach((n, i) => { const y = 44 + i * 84; if (i === 1) { x.fillStyle = '#1a2027'; x.fillRect(0, y - 40, L, 80); x.fillStyle = RS.red; x.fillRect(0, y - 40, 3, 80); } icon(x, n, L / 2, y, 28, i === 1 ? '#fff' : RS.mid); });
      const px = W - 232; x.fillStyle = '#0a0d10'; x.fillRect(px, 0, 232, H); line(x, 1.5, '#262d35', px, 0, px, H); T(x, s.time || '19:42', W - 16, 25, F(600, 25), '#fff', 'right'); T(x, 'RS Monitor', px + 16, 25, F(600, 21), RS.mid, 'left'); line(x, 1.5, '#262d35', px + 16, 48, W - 16, 48);
      const row = (y, lab, val, u, k2, warn) => { T(x, lab, px + 16, y, F(500, 18), RS.dim, 'left'); T(x, val, W - 52, y + 2, F(600, 30), warn ? RS.red : '#fff', 'right'); T(x, u, W - 46, y + 5, F(500, 16), RS.dim, 'left'); x.fillStyle = '#1b2128'; rr(x, px + 16, y + 24, 200, 6, 3); x.fill(); x.fillStyle = warn ? RS.red : '#e23a2c'; rr(x, px + 16, y + 24, Math.max(6, 200 * clamp(k2, 0, 1)), 6, 3); x.fill(); };
      row(78, 'Huile moteur', String(Math.round(s.oil ?? 90)), '°C', ((s.oil ?? 90) - 40) / 110, (s.oil ?? 0) > 138); row(140, 'Eau', String(Math.round(s.cool ?? 88)), '°C', ((s.cool ?? 88) - 40) / 90); row(202, 'Turbo', (s.boost || 0).toFixed(2), 'bar', (s.boost || 0) / 1.6); row(264, 'Puissance', String(Math.max(0, s.power || 0) | 0), 'ch', (s.power || 0) / (s.pmax || 600)); row(326, 'Carburant', String(Math.round((s.fuel ?? 1) * 73)), 'L', s.fuel ?? 1, (s.fuel ?? 1) < .12);
      T(x, `${card}  ${Math.round(hd)}°`, px + 16, 396, F(600, 22), RS.mid, 'left'); T(x, `${Math.round(s.speed || 0)} km/h`, W - 16, 396, F(600, 22), '#fff', 'right');
    } else {
      const px = W - 236; x.fillStyle = '#0b0b0b'; x.beginPath(); x.moveTo(px + 22, 0); x.lineTo(W, 0); x.lineTo(W, H); x.lineTo(px - 14, H); x.fill(); line(x, 3, '#ffb400', px + 22, 0, px - 14, H); T(x, s.time || '19:42', W - 18, 28, F(700, 28), '#fff', 'right'); T(x, card + ' ' + Math.round(hd) + '°', px + 44, 28, F(600, 24), '#ffb400', 'left');
      const v = (y, lab, val, u) => { T(x, lab, px + 34, y, F(500, 20), '#9a9a9a', 'left'); T(x, val, W - 56, y, F(700, 30), '#fff', 'right'); T(x, u, W - 50, y + 3, F(500, 17), '#9a9a9a', 'left'); }; v(82, 'Puissance', String(Math.max(0, s.power || 0) | 0), 'ch'); v(126, 'Couple', String(Math.max(0, s.torque || 0) | 0), 'Nm'); v(170, 'Huile', String(Math.round(s.oil ?? 84)), '°C'); v(214, 'Latéral', Math.abs(s.gx || 0).toFixed(1), 'g');
      x.fillStyle = 'rgba(0,0,0,.72)'; x.fillRect(0, H - 40, px - 8, 40); T(x, s.street || 'Monaco', 18, H - 19, F(600, 24), '#fff', 'left');
    }
    this.wake(g, ''); g.end();
  }

  // ---------------------------------------------------------------- RS6 lower touch panel
  drawClimate(s) {
    const g = this.aux, x = g.begin('#050607'), W = g.w; const L = 152, R = 640, cx = (L + R) / 2, w = R - L; const sheen = x.createLinearGradient(0, 0, W, 640); sheen.addColorStop(0, '#0c0e10'); sheen.addColorStop(.5, '#050607'); sheen.addColorStop(1, '#0b0c0e'); x.fillStyle = sheen; x.fillRect(0, 0, W, 640);
    // the upper 40 % of this sheet sits behind the main screen
    const n = 8; for (let i = 1; i < n; i++) line(x, 1.4, '#5b646e', L + i * w / n, 260, L + i * w / n, 284); line(x, 2.2, '#aeb6bf', L, 290, R, 290); [['rear', 1], ['off', 3], ['home', 4], ['vol', 5]].forEach(([ic, i]) => icon(x, ic, L + (i + .5) * w / n, 272, 22));
    const temp = String(Math.round((s.set ?? 21) * 2) / 2).replace('.', ','); const tt = (px, al) => { T(x, temp, px, 319, F(500, 42), '#fff', al); T(x, '°C', px + (al === 'left' ? 46 : 5), 309, F(500, 16), RS.mid, 'left'); }; tt(L + 2, 'left'); tt(R - 23, 'right');
    for (const px of [L, R - 5]) { const gr = x.createLinearGradient(0, 344, 0, 452); gr.addColorStop(0, '#ff4a3a'); gr.addColorStop(.5, '#d7dce2'); gr.addColorStop(1, '#3fb4ff'); x.fillStyle = gr; x.fillRect(px, 344, 5, 108); } for (const px of [L + 30, R - 30]) { T(x, '+', px, 362, F(400, 38), '#fff'); T(x, '−', px, 432, F(400, 38), '#fff'); }
    const seat = (px, d) => { x.save(); x.translate(px, 400); x.scale(d * .84, .84); x.strokeStyle = '#dfe5eb'; x.lineWidth = 2.4; x.beginPath(); x.moveTo(-34, -58); x.quadraticCurveTo(-24, -64, -20, -54); x.lineTo(-22, -40); x.lineTo(-30, -40); x.closePath(); x.moveTo(-32, -36); x.quadraticCurveTo(-20, -40, -14, -26); x.lineTo(6, 26); x.quadraticCurveTo(34, 14, 52, 26); x.quadraticCurveTo(60, 40, 48, 48); x.lineTo(4, 50); x.quadraticCurveTo(-8, 48, -12, 34); x.closePath(); x.stroke(); x.strokeStyle = '#59626c'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(-24, -28); x.lineTo(-2, 34); x.lineTo(44, 34); x.stroke(); x.restore(); }; seat(L + 104, 1); seat(R - 104, -1); icon(x, 'fan', cx - 32, 396, 29, '#fff', 1.4); icon(x, 'fan', cx + 32, 396, 29, '#fff', 1.4);
    for (const px of [cx - 44, cx + 44]) { x.fillStyle = RS.red; x.fillRect(px - 32, 452, 64, 3); T(x, 'AUTO', px, 471, F(600, 24), '#fff'); }
    line(x, 2.2, '#aeb6bf', L, 492, R, 492); const cells = ['heat', 'fan', 'A/C', 'MAX', '•••', 'OFF', 'recirc', 'fan', 'heat']; cells.forEach((c, i) => { const q = w / 9, px = L + (i + .5) * q; if (i) line(x, 1.4, '#4a525b', L + i * q, 498, L + i * q, 536); if (ICON[c]) icon(x, c, px, 517, 26, '#fff', 1.5); else T(x, c, px, 517, F(600, 22), '#fff'); if (c === 'A/C') { x.fillStyle = RS.red; x.fillRect(px - 22, 492, 44, 3); } });
    line(x, 5, '#8b939c', L + 2, 560, R - 2, 560); line(x, 1.4, '#e8edf2', L + 2, 558, R - 2, 558);
    const y = 602; line(x, 2.6, '#fff', L + 24, y - 6, L + 34, y - 15, L + 44, y - 6); line(x, 2.6, '#fff', L + 90, y - 15, L + 100, y - 6, L + 110, y - 15); T(x, 'drive select', L + 67, y + 11, F(600, 19), '#fff'); const ec = s.esc && s.esc !== 'on' ? '#ffb300' : '#fff'; icon(x, 'esc', L + 176, y - 10, 25, ec); T(x, s.esc === 'sport' ? 'SPORT' : 'OFF', L + 176, y + 12, F(600, 14), ec); x.shadowColor = '#ff2010'; x.shadowBlur = (s.hazard ? 26 : 4) * g.k; icon(x, 'hazard', cx + 14, y - 3, 42, s.hazard ? '#ff5a48' : '#ff3626', 1.9); x.shadowBlur = 0; icon(x, 'front', R - 122, y - 10, 25); T(x, 'MAX', R - 122, y + 12, F(600, 14), '#fff'); icon(x, 'rear', R - 62, y - 10, 25); T(x, 'REAR', R - 62, y + 12, F(600, 14), '#fff');
    if (s.state === 'off') { x.fillStyle = 'rgba(3,3,4,.94)'; x.fillRect(0, 0, W, 640); } g.end();
  }

  // ---------------------------------------------------------------- RS6 static print: dash blade, badge strip, light switch, wheel keys
  drawPrint() {
    const g = this.print, x = g.begin('#050506'); const metal = (y, h, a, b) => { const q = x.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#5c6167'); q.addColorStop(.35, '#e9ecef'); q.addColorStop(.6, '#aab0b6'); q.addColorStop(1, '#3c4146'); x.fillStyle = q; x.fillRect(a, y, b - a, h); };
    // [0,0 2048x200] dash blade: satin black with fine horizontal ribs; the air vents themselves are modelled in 3D
    const bg = x.createLinearGradient(0, 0, 0, 200); bg.addColorStop(0, '#1b1c1e'); bg.addColorStop(.5, '#0e0f10'); bg.addColorStop(1, '#151617'); x.fillStyle = bg; x.fillRect(0, 0, 2048, 200); for (let i = 0; i < 9; i++) line(x, 1, i % 2 ? '#050505' : '#26282a', 760, 40 + i * 15, 1550, 40 + i * 15); metal(88, 9, 40, 2010); 
    // [0,210 1100x140] badge strip
    x.fillStyle = '#08090a'; x.fillRect(0, 210, 1100, 140); metal(268, 7, 205, 1050); x.fillStyle = '#c9cdd1'; x.beginPath(); x.moveTo(190, 298); x.lineTo(214, 262); x.lineTo(372, 262); x.lineTo(345, 298); x.closePath(); x.fill(); T(x, 'quattro', 280, 280, 'italic ' + F(600, 32), '#3a3e42');
    // [1120,210 400x210] light switch
    x.fillStyle = '#08090a'; x.fillRect(1120, 210, 400, 210); rr(x, 1158, 262, 326, 104, 12); x.fillStyle = '#101214'; x.fill(); x.strokeStyle = '#4a4f55'; x.lineWidth = 2; x.stroke(); T(x, 'AUTO', 1206, 308, F(600, 24), '#fff'); icon(x, 'sun', 1262, 308, 28); line(x, 6, '#e9ecef', 1302, 280, 1302, 346); icon(x, 'low', 1352, 304, 30); T(x, 'FRONT', 1352, 336, F(600, 15), '#fff'); icon(x, 'rear', 1436, 304, 28); T(x, 'REAR', 1436, 336, F(600, 15), '#fff');
    // [1540,210 250x130] left wheel keys, [1795,210 250x130] right wheel keys
    const pad = (ox, m) => { x.save(); x.translate(ox + 125, 210); x.scale(m, 1); x.fillStyle = '#191b1d'; x.fillRect(-125, 0, 250, 130); x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.moveTo(-125, 46); x.lineTo(125, 40); x.moveTo(-38, 43); x.lineTo(-38, 130); x.stroke(); x.restore(); const knob = (px) => { const q = x.createLinearGradient(px - 17, 0, px + 17, 0); q.addColorStop(0, '#050505'); q.addColorStop(.5, '#4a4d51'); q.addColorStop(1, '#050505'); x.fillStyle = q; rr(x, px - 17, 210 + 56, 34, 58, 5); x.fill(); for (let i = 0; i < 7; i++) line(x, 1.2, '#0a0a0a', px - 15, 272 + i * 8, px + 15, 272 + i * 8); }; return knob; };
    pad(1540, -1)(1618); T(x, '◁', 1590, 232, F(600, 22), '#fff'); T(x, '▷', 1720, 232, F(600, 22), '#fff'); icon(x, 'back', 1672, 296, 26); T(x, 'VIEW', 1748, 296, F(600, 23), '#fff'); icon(x, 'home', 1566, 296, 24);
    pad(1795, 1)(1935); icon(x, 'phone', 1850, 232, 24); icon(x, 'voice', 1975, 232, 23); icon(x, 'wheel', 1826, 296, 27); icon(x, 'prev', 1888, 296, 25); icon(x, 'next', 2016, 296, 25); icon(x, 'vol', 1974, 296, 25);
    g.end();
  }
}

/** Keeps the last picture sent and finds what changed: up to eight upright bands, each with its own rows. */
export class Diff {
  constructor(sheet) { this.sheet = sheet; this.W = sheet.c.width; this.H = sheet.c.height; this.old = null; }
  /** [{ x, y, w, h, data }], empty when nothing changed. */
  take() {
    const { W, H, sheet } = this; sheet.fresh = false; const im = sheet.x.getImageData(0, 0, W, H), now = new Uint32Array(im.data.buffer), was = this.old; this.old = now; if (!was) return [{ x: 0, y: 0, w: W, h: H, data: new Uint8Array(now.slice().buffer) }];
    const N = 8, B = Math.ceil(W / N), out = []; for (let b = 0; b < N; b++) {
      const x0 = b * B, x1 = Math.min(W, x0 + B), same = (y) => { const o = y * W; for (let x = x0; x < x1; x++) if (now[o + x] !== was[o + x]) return false; return true; }; let y0 = 0, y1 = H; while (y0 < H && same(y0)) y0++; if (y0 === H) continue; while (same(y1 - 1)) y1--;
      const w = x1 - x0, h = y1 - y0, d = new Uint32Array(w * h); for (let y = 0; y < h; y++) d.set(now.subarray((y0 + y) * W + x0, (y0 + y) * W + x1), y * w); out.push({ x: x0, y: y0, w, h, data: new Uint8Array(d.buffer) });
    } return out;
  }
}
