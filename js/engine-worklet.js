// Engine sound, one crankshaft for every layer. Three outputs: exhaust, intake (with turbochargers), mechanical noise (with starter).
// Recorded layer: real engine runs, cut into firing periods, played in phase with the simulated crank at any speed.
// Modelled layer: one pressure pulse per cylinder, in the real firing order, sent through each bank's pipes.
// Loudness and brightness follow load at every sample: nothing here plays at a constant level.
const TAU = Math.PI * 2, clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;

/** A recorded run: pcm plus, for each firing period, its position, frequency and level. */
class Run {
  constructor({ pcm, spans, step }) {
    this.pcm = pcm; this.step = step; const n = spans.reduce((q, s) => q + s.p.length, 0); this.p = new Float32Array(n); this.f = new Float32Array(n); this.g = new Float32Array(n); this.end = new Int32Array(n); let k = 0; for (const s of spans) { const e = k + s.p.length; for (let i = 0; i < s.p.length; i++, k++) { this.p[k] = s.p[i]; this.f[k] = s.f[i]; this.g[k] = s.g[i]; this.end[k] = e; } }
    this.n = n; this.lo = Math.min(...this.f); this.hi = Math.max(...this.f); // periods grouped by frequency, for a quick choice
    this.bins = []; for (let b = 0; b < 48; b++) { const f = this.lo * (this.hi / this.lo) ** (b / 47), L = []; for (let tol = .025; L.length < 14 && tol < .4; tol *= 1.4) { L.length = 0; for (let i = 0; i < n; i++) if (Math.abs(this.f[i] / f - 1) < tol && this.end[i] - i > 26) L.push(i); } this.bins.push(L); }
    this.v = [{ k: 0, n: 0, o: 0 }, { k: 0, n: 0, o: 0 }]; this.ready = false;
  }
  pick(b) { const q = clamp(Math.log(clamp(b, this.lo, this.hi) / this.lo) / Math.log(this.hi / this.lo) * 47, 0, 47), L = this.bins[Math.round(q)]; return L.length ? L[(Math.random() * L.length) | 0] : 0; }
  /** Sample at engine phase `ph`, counted in firing periods, at firing frequency b. */
  at(ph, b) {
    const V = this.v; if (!this.ready) { this.ready = true; const n = this.len(b); V[0].n = V[1].n = n; V[0].o = Math.floor(ph); V[1].o = Math.floor(ph) - n / 2; V[0].k = this.pick(b); V[1].k = this.pick(b); } let y = 0;
    for (let i = 0; i < 2; i++) { const v = V[i]; let u = ph - v.o; if (u >= v.n || u < -1) { const w = V[1 - i]; v.n = this.len(b); v.o = u >= v.n + 4 || u < -1 ? Math.floor(ph) : w.o + Math.round(w.n / 2 / this.step) * this.step; if (ph - v.o >= v.n || ph < v.o) v.o = Math.floor(ph / this.step) * this.step; v.k = this.pick(b); u = ph - v.o; }
      const a = Math.floor(u), k = v.k + a, fr = u - a, x = this.p[k] + (this.p[k + 1] - this.p[k]) * fr, j = x | 0, t = x - j, P = this.pcm, p0 = P[j - 1] || 0, p1 = P[j] || 0, p2 = P[j + 1] || 0, p3 = P[j + 2] || 0; const s = p1 + .5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))); y += s / this.g[k] * (.5 - .5 * Math.cos(TAU * u / v.n)); }
    return y;
  }
  len(b) { return clamp(Math.round(b * .055 / this.step / 2) * this.step * 2, 4 * this.step / (this.step > 1 ? 2 : 1), 22); }
}
/** Pipe with a reflection at its open end. */
class Pipe { constructor(ms, r, damp) { this.b = new Float32Array(Math.max(4, Math.round(ms * .001 * sampleRate))); this.i = 0; this.r = r; this.d = damp; this.lp = 0; } run(x) { const o = this.b[this.i]; this.lp += (o - this.lp) * this.d; const y = x + this.lp * this.r; this.b[this.i] = y; if (++this.i >= this.b.length) this.i = 0; return y; } }
class Res { constructor(f, q) { this.set(f, q); this.x1 = this.x2 = this.y1 = this.y2 = 0; } set(f, q) { const w = TAU * Math.min(f, sampleRate * .45) / sampleRate, a = Math.sin(w) / (2 * q), n = 1 + a; this.b0 = a / n; this.a1 = -2 * Math.cos(w) / n; this.a2 = (1 - a) / n; } run(x) { const y = this.b0 * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; } }

// Firing order as [share of the 720 degree cycle, bank]. V12: 1-12-4-9-2-11-6-7-3-10-5-8, one bank after the other. V8: 1-3-7-2-6-5-4-8 on a
// cross-plane crank, so each bank fires at uneven intervals: that is the burble.
const TYPES = {
  svj: { red: 8500, idle: 900, per: 6, fire: Array.from({ length: 12 }, (_, i) => [i / 12, i % 2]), amp: [1, .94, 1.04, .97, .92, 1.02, .98, 1.05, .95, 1, 1.03, .93], pipes: [[4.6, -.52, .42], [10.8, -.34, .20]], tau: [.00034, .00016], hum: .55, noise: .30, wander: .10, jitter: .010, cross: .30, intake: [[310, 1.6, 1], [640, 2.2, .8], [1180, 2.4, .4]], tick: .75, ring: 129, turbo: 0 },
  rs6: { red: 6600, idle: 650, per: 8, fire: [0, 0, 1, 0, 1, 1, 0, 1].map((b, i) => [i / 8, b]), amp: [1, .86, 1.08, .92, .84, 1.06, .95, 1.02], pipes: [[6.2, -.46, .26], [15.4, -.40, .12]], tau: [.00085, .00042], hum: .95, noise: 1.5, wander: .24, jitter: .020, cross: .22, intake: [[180, 1.4, 1], [420, 1.8, .6]], tick: .55, ring: 132, turbo: 1 },
};
class EngineSound extends AudioWorkletProcessor {
  static get parameterDescriptors() { const p = (name, defaultValue, minValue, maxValue, automationRate = 'a-rate') => ({ name, defaultValue, minValue, maxValue, automationRate }); return [p('rpm', 0, 0, 12000), p('load', 0, -1, 1), p('fire', 0, 0, 1), p('air', 0, 0, 1), p('boost', 0, 0, 1, 'k-rate'), p('valve', 1, 0, 1, 'k-rate'), p('crank', 0, 0, 1, 'k-rate')]; }
  constructor(o) {
    super(); const c = o.processorOptions; this.T = { ...TYPES[c.type], ...(c.tuned ? { turbo: 1 } : {}) }; this.type = c.type; this.runs = {}; this.fir = null; this.ph = Math.random(); this.next = 0; this.k = { b: [0, 0], c: [0, 0], d: [0, 0], e: [0, 0], n: [0, 0] }; const T = this.T; this.pipes = [0, 1].map((b) => T.pipes.map(([ms, r, d], i) => new Pipe(ms * (1 + b * (i ? .043 : .021)), r, d))); this.res = T.intake.map(([f, q, g]) => [new Res(f, q), g]);
    this.lp1 = this.lp2 = this.hp = this.L = this.A = 0; this.ip = this.iq = 0; this.tick = 0; this.tk = new Res(3400, 2.2); this.tk2 = new Res(1500, 1.6); this.wh = 0; this.wp = 0; this.sp = 0; this.st = new Res(900, .8); this.hiss = new Res(2600, .7); this.spool = new Res(3200, 3); this.seed = 1; this.m = 0; this.w = new Float32Array(16).fill(1); this.jt = 0; this.tb = [new Res(420, .6), new Res(460, .6)]; this.tn = [0, 0]; this.quit = false;
    this.port.onmessage = (e) => { const d = e.data; if (d.runs) for (const k in d.runs) this.runs[k] = new Run(d.runs[k]); if (d.fir) this.setFir(d.fir, d.firRate); if (d.quit) this.quit = true; };
    if (c.runs) for (const k in c.runs) this.runs[k] = new Run(c.runs[k]); if (c.fir) this.setFir(c.fir, c.firRate);
  }
  /** Colour of a real exhaust, measured on recordings, as a short filter. */
  setFir(h, rate) { const n = Math.min(256, Math.floor(h.length * sampleRate / rate)), f = this.fir = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * rate / sampleRate, j = x | 0; f[i] = ((h[j] || 0) * (1 - x + j) + (h[j + 1] || 0) * (x - j)) * rate / sampleRate; } this.fb = new Float32Array(n * 2); this.fi = 0; }
  color(x) { const f = this.fir; if (!f) return x; const n = f.length, b = this.fb; this.fi = (this.fi || n) - 1; b[this.fi] = b[this.fi + n] = x; let y = 0; for (let i = 0, j = this.fi; i < n; i++, j++) y += f[i] * b[j]; return y; }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 1073741824 - 1; }
  process(_, out, P) {
    const X = out[0][0], N = out[1]?.[0], M = out[2]?.[0]; if (!X) return !this.quit; const T = this.T, fs = sampleRate, at = (a, i) => (a.length > 1 ? a[i] : a[0]), boost = P.boost[0], valve = P.valve[0], crank = P.crank[0], K = this.k, svj = this.type === 'svj', R = this.runs, cyl = T.fire.length;
    const r0 = P.rpm[0], tb = 1 - Math.exp(-1 / (fs * lerp(T.tau[0], T.tau[1], clamp(this.L, 0, 1)))), th = 1 - Math.exp(-TAU * clamp(r0 / 60 * .9, 6, 140) / fs);
    for (let i = 0; i < X.length; i++) {
      const rpm = at(P.rpm, i), load = at(P.load, i), fire = at(P.fire, i), air = at(P.air, i), c = rpm / 120, nr = clamp(rpm / T.red, 0, 1.1); this.L += (load - this.L) * .0016; const L = this.L, up = L > 0 ? L ** .75 : 0, dn = L < 0 ? -L : 0; this.ph += c / fs * (1 + this.jt); let ev = 0;
      if (this.ph >= 1) { this.ph -= 1; this.next = 0; this.turn = (this.turn || 0) + 1; }
      while (this.next < cyl && this.ph >= T.fire[this.next][0]) { // a cylinder opens its exhaust valve
        const [a, b] = T.fire[this.next], miss = dn > .5 && rpm > T.idle * 1.8 ? .55 + .45 * Math.abs(this.rnd()) : 1, j = this.w[this.next] = 1 + (this.w[this.next] - 1) * .55 + this.rnd() * T.wander * lerp(1, .45, up) * (rpm < T.idle * 1.4 ? 1.5 : 1), g = T.amp[this.next] * Math.max(.2, j) * miss * fire, f = Math.min(1, (this.ph - a) / Math.max(1e-9, c / fs)); K.b[b] += g * (1 - f) / tb; K.c[b] += g * f / tb; this.next++; ev = 1; this.tick = 1; this.jt += (this.rnd() * T.jitter - this.jt) * .5; }
      // exhaust, modelled: blowdown pulse, slower outflow, turbulence, then pipes and the link between banks
      let s0 = 0, s1 = 0; for (let b = 0; b < 2; b++) { K.d[b] += (K.b[b] - K.d[b]) * tb; K.b[b] *= 1 - tb; if (K.c[b]) { K.b[b] += K.c[b]; K.c[b] = 0; } K.e[b] += (K.d[b] - K.e[b]) * th; K.n[b] += (Math.abs(K.d[b]) - K.n[b]) * .006; const q = this.rnd(); this.tn[b] += (q - this.tn[b]) * .25; const x = K.d[b] * .9 + K.e[b] * T.hum * 2.2 + (this.tb[b].run(q) * 2.4 + this.tn[b] * .9) * (K.n[b] + .02 * fire) * T.noise * (.6 + .5 * up); let y = this.pipes[b][0].run(x); y = y * .7 + this.pipes[b][1].run(y) * .5; if (b) s1 = y; else s0 = y; }
      let syn = (s0 + s1 * (1 - T.cross * .3)) * .5; this.hp += (syn - this.hp) * .0032; syn -= this.hp; syn = this.color(syn); this.m += (syn * syn - this.m) * .0002; syn /= Math.sqrt(this.m) + .02; // equal loudness before the level law
      // exhaust, recorded
      let rec = 0, wr = 0; const ph = ((this.turn || 0) % 4096 + this.ph) * T.per, b = c * T.per;
      if (R.load || R.free) { const wl = R.load ? (R.free ? clamp(smooth(2500, 4300, rpm) + up * .35 * smooth(1700, 2600, rpm), 0, 1) : 1) : 0, wf = 1 - wl; if (wl > .001) rec += R.load.at(ph, b) * Math.sqrt(wl); if (wf > .001 && R.free) rec += R.free.at(ph, b) * Math.sqrt(wf); wr = svj ? lerp(.86, .70, smooth(6200, 8500, rpm)) : .4; }
      let x = rec * wr * fire + syn * Math.sqrt(1 - wr * wr) * (wr ? .9 : 1);
      const full = .09 + .91 * nr ** 1.25, over = .050 + .17 * nr ** 1.15, amp = (over + (full - over) * up) * fire * lerp(svj ? .72 : .52, 1, valve); this.A += (amp - this.A) * .004; const op = clamp(up * (.35 + .65 * nr) + .06, 0, 1), fc = lerp(520 + 1500 * nr, 2600 + 12500 * nr, op) * lerp(.55, 1, valve), k = 1 - Math.exp(-TAU * Math.min(fc, fs * .42) / fs); this.lp1 += (x - this.lp1) * k; this.lp2 += (this.lp1 - this.lp2) * Math.min(1, k * 1.6); x = this.lp2 * this.A * .34; X[i] = x / (1 + Math.abs(x) * .22); if (!N) continue;
      // intake: suction pulses resonate in the plenum, only when the throttles are open
      const ia = clamp(air * 1.1, 0, 1), suck = Math.max(0, Math.sin(TAU * (ph * (svj ? 2 : 1)))) - .318, w = this.rnd(); let n = 0; for (const [q, g] of this.res) n += q.run(suck + w * .10) * g; n = n * (.10 + .90 * nr) * ia * .42 + this.hiss.run(w) * ia * nr * .10;
      if (T.turbo) { const spin = boost * .75 + nr * .25; this.wh += (spin - this.wh) * .0004; this.wp += (1150 + this.wh * 5200) / fs; if (this.wp >= 1) this.wp -= 1; n += Math.sin(TAU * this.wp) * (.003 + .022 * boost * boost) * smooth(.05, .3, this.wh) + this.spool.run(w) * boost * (.05 + .10 * ia); } N[i] = n;
      // mechanical: valve gear, timing drive, starter motor on the ring gear working against each compression
      if (ev) this.tka = .5 + .5 * Math.abs(this.rnd()); this.tick *= 1 - 520 / fs; const run = Math.min(1, rpm / 300); let m = (this.tk.run(w * this.tick * (this.tka || 0)) * 1.6 + this.tk2.run(w) * .10 * nr) * T.tick * run * (.10 + .30 * nr); this.sp += rpm / 60 * T.ring / fs; if (this.sp >= 1) this.sp -= Math.floor(this.sp); if (crank > .001) { const q = .5 + .5 * Math.cos(TAU * ph * (svj ? 2 : 1)), z = (this.sp * 2 - 1) * .55 + Math.sin(TAU * this.sp * 2.01) * .25 + w * .25; m += this.st.run(z) * crank * (.35 + .75 * q * q) * .62; } M[i] = m;
    }
    return !this.quit;
  }
}
registerProcessor('engine-sound', EngineSound);
