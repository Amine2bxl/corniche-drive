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
class Res { constructor(f, q) { this.set(f, q); this.x1 = this.x2 = this.y1 = this.y2 = 0; } set(f, q) { const w = TAU * Math.min(f, sampleRate * .45) / sampleRate, a = Math.sin(w) / (2 * q), n = 1 + a; this.b0 = a / n; this.a1 = -2 * Math.cos(w) / n; this.a2 = (1 - a) / n; } run(x) { const y = this.b0 * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; } }

/** One end-to-end pipe: a wave running out and a wave coming back. Loud waves run faster than quiet ones, so their front steepens on the way: the rasp of a hard-working engine. */
class Tube {
  constructor(m, c, loss, damp) { const n = this.n = Math.max(3, Math.round(m / c * sampleRate)); this.len = 1 << Math.ceil(Math.log2(n + 34)); this.mask = this.len - 1; this.a = new Float32Array(this.len); this.b = new Float32Array(this.len); this.i = 0; this.loss = loss; this.damp = damp; this.la = this.lb = 0; this.out = this.back = 0; }
  /** Reads what arrives at both ends. k: samples gained by a wave of height 1. */
  read(k) { const { a, b, mask, n } = this, j = this.i - n; let x = a[j & mask]; if (k) { const q = x * k, d = q > 24 ? 24 : q < -n * .4 ? -n * .4 : q, f = Math.floor(d), t = d - f; /* a crest is read earlier, a trough later */ x = a[(j + f) & mask] * (1 - t) + a[(j + f + 1) & mask] * t; } this.la += (x - this.la) * this.damp; this.lb += (b[j & mask] - this.lb) * this.damp; this.out = this.la * this.loss; this.back = this.lb * this.loss; }
  write(fwd, ret) { this.a[this.i & this.mask] = fwd; this.b[this.i & this.mask] = ret; this.i = (this.i + 1) & 0x3fffffff; }
}
/**
 * Exhaust of the 60 degree V12, 1-12-4-9-2-11-6-7-3-10-5-8. Twelve header pipes, three into one, two such groups per bank, one pipe per bank, a box
 * that links both, then the tail. The harmonics move with the crankshaft, the resonances of the pipes do not: that contrast is the voice of the engine.
 * Lengths are estimates from the layout of the car, not manufacturer data.
 */
class V12 {
  constructor() {
    const order = [1, 12, 4, 9, 2, 11, 6, 7, 3, 10, 5, 8], head = [.560, .552, .566, .563, .555, .569, .558, .566, .551, .563, .554, .567];
    this.cyl = order.map((n, i) => ({ at: i / 12, g: n < 4 ? 0 : n < 7 ? 1 : n < 10 ? 2 : 3, t: new Tube(head[n - 1], 640, .985, .82), amp: 1 + [.02, -.03, .025, -.01, .035, -.025, .01, .03, -.035, .02, -.02, .025][n - 1], b1: 0, b2: 0, w: 1, a: 9 }));
    this.sec = [0, 1, 2, 3].map((k) => new Tube([.62, .60, .61, .63][k], 610, .975, .74)); this.bank = [new Tube(.92, 570, .955, .60), new Tube(.98, 570, .955, .60)]; this.tail = [new Tube(.46, 520, .97, .72), new Tube(.49, 520, .97, .72)]; this.into = this.sec.map(() => 0); this.refl = [0, 0]; this.rad = [0, 0]; this.mute = [0, 0]; this.mut2 = [0, 0]; this.flow = [0, 0]; this.nz = [0, 0]; this.blast = [0, 0, 0, 0]; this.bl = [0, 0, 0, 0]; this.dc = 0; this.hs = [0, 0]; this.lag = new Float32Array(Math.round(.00013 * sampleRate)); this.li = 0; this.around = [[.00071, .55], [.00163, .5], [.00317, .45], [.0059, .36]].map(([t, g]) => ({ d: new Float32Array(Math.round(t * sampleRate)), i: 0, g })); // tailpipes, diffuser and ground spread each pulse in time without colouring it
  }
  /** Levels the voice over the speed range: the mix decides how loud it gets. */
  static level(nr) { return 10 ** ((61 - 7.8 * smooth(.08, .86, nr)) / 20); }
  /** A cylinder opens. g: charge burnt, from 0 to 1. */
  open(i, g, late) { const c = this.cyl[i]; c.w = g * c.amp; c.b1 += c.w * (1 - late); c.b2 += c.w * late * .2; }
  /** Fuel left over that burns in the pipes. */
  bang(v, g) { this.blast[g] += v; }
  /** ph: share of the cycle, kb: decay of the blowdown per sample, pump: strength of the outflow pushed by the piston, steep: see Tube, valve: 1 when the exhaust flaps are open. */
  run(ph, kb, pump, steep, valve, noise, rnd) {
    const I = this.into; I[0] = I[1] = I[2] = I[3] = 0; const q = 1 - kb;
    for (const c of this.cyl) { c.b2 += (c.b1 - c.b2) * q; c.b1 *= kb; let a = ph - c.at; if (a < 0) a += 1; const T = c.t; T.read(0); let src = c.b2 * 2.6, r = .88; if (a < .36) { const s = Math.sin(a * 8.7266); r = .88 - .60 * s; src += pump * c.w * s * s; } c.f = src + T.back * r; I[c.g] += T.out; }
    // three header pipes meet
    const S = this.sec; for (let k = 0; k < 4; k++) { S[k].read(steep * .35); this.bl[k] += (this.blast[k] - this.bl[k]) * .22; this.blast[k] *= .955; const pj = 2 * (I[k] + S[k].back * 1.9) / 4.9; this.nz[k & 1] = pj; I[k] = pj; S[k].fw = pj - S[k].back + this.bl[k]; }
    for (const c of this.cyl) c.t.write(c.f, I[c.g] - c.t.out);
    // both groups of a bank meet, then the box shared by the two banks
    const B = this.bank, E = this.tail; for (let k = 0; k < 2; k++) { const s0 = S[k * 2], s1 = S[k * 2 + 1]; B[k].read(steep); const pj = 2 * (s0.out * 1.9 + s1.out * 1.9 + B[k].back * 2.8) / 6.6; s0.write(s0.fw, pj - s0.out); s1.write(s1.fw, pj - s1.out); B[k].fw = pj - B[k].back; E[k].read(steep * .6); }
    const pb = 2 * (B[0].out * 2.8 + B[1].out * 2.8 + E[0].back * 3 + E[1].back * 3) / (11.6 + 5.4); let y = 0; /* the ear is never exactly between the two banks */
    for (let k = 0; k < 2; k++) { const own = 2 * (B[k].out * 2.8 + E[k].back * 3) / 8.2, p = own * .74 + pb * .36; B[k].write(B[k].fw, (p - B[k].out) * .42); this.mute[k] += (p - E[k].back - this.mute[k]) * .16; this.mut2[k] += (this.mute[k] - this.mut2[k]) * .30; const go = (p - E[k].back) * valve + this.mut2[k] * (1 - valve) * .85; this.flow[k] += (Math.abs(go) - this.flow[k]) * .02; this.hs[k] += (rnd() - this.hs[k]) * .30; /* breath of the gas, in time with the pulses */ E[k].write(go + this.hs[k] * noise * (Math.abs(go) * .6 + this.flow[k] * .4), -this.refl[k]); this.refl[k] += (E[k].out * .70 - this.refl[k]) * .26; /* low notes turn back at the open end, high ones leave */ const u = E[k].out - this.refl[k] * .92; const v = (u - this.rad[k]) * 1.25 + u * .10; this.rad[k] = u; if (k) { y += this.lag[this.li] * .62; this.lag[this.li] = v; this.li = (this.li + 1) % this.lag.length; } else y += v; }
    this.dc += (y - this.dc) * .008; y -= this.dc;
    for (const A of this.around) { const z = A.d[A.i], v = y - z * A.g; A.d[A.i] = v; A.i = (A.i + 1) % A.d.length; y = z + v * A.g; } return y;
  }
}

/**
 * Exhaust of the 90 degree V8 with both turbochargers between the banks, 1-3-7-2-6-5-4-8 on a cross-plane crank. Four short runners per bank, two by two into
 * the scrolls of its turbine, one pipe per bank, a box that links both, then two long tails with their flaps. A turbine is a narrow door: it lets the mean flow
 * through, rounds the front of each pulse and sends the rest back. Each bank beats unevenly (90, 180, 270, 180 degrees) and the two are never heard alike:
 * that is the burble. Lengths are estimates from the layout of the car, not manufacturer data.
 */
class V8 {
  /** free: how little the line holds back, 0 with the factory silencers and particulate filters, 1 for an open line. */
  constructor(free = 0) {
    const order = [1, 3, 7, 2, 6, 5, 4, 8], run = [.27, .18, .20, .30, .29, .21, .18, .26];
    this.cyl = order.map((n, i) => ({ at: i / 8, g: n < 3 ? 0 : n < 5 ? 1 : n === 5 || n === 7 ? 2 : 3, t: new Tube(run[n - 1], 690, .985, .85), amp: 1 + [.10, -.16, .12, -.06, .15, -.12, .04, -.10][n - 1], b1: 0, b2: 0, w: 1 }));
    this.pipe = [new Tube(1.58, 575, .965, .56), new Tube(1.78, 575, .965, .56)]; const keep = .945 + .03 * free, treble = .50 + .16 * free; this.wool = [0, 0]; this.woo2 = [0, 0]; this.free = free; this.ka = 1 - Math.exp(-TAU * lerp(2300, 9000, free) / sampleRate); /* the packing of the silencers swallows the top */ this.rear = [new Tube(1.62, 525, keep, treble), new Tube(1.70, 525, keep, treble)]; this.tail = [new Tube(.52, 500, .97, .66), new Tube(.55, 500, .97, .66)];
    this.into = [0, 0, 0, 0]; this.vol = [0, 0, 0, 0]; this.door = [0, 0, 0, 0]; this.blast = [0, 0, 0, 0]; this.bl = [0, 0, 0, 0]; this.mute = [0, 0]; this.mut2 = [0, 0]; this.flow = [0, 0]; this.hs = [0, 0]; this.refl = [0, 0]; this.rad = [0, 0]; this.dc = 0; this.lag = new Float32Array(Math.max(1, Math.round(.0004 * sampleRate))); this.li = 0; this.kd = 1 - Math.exp(-TAU * 1500 / sampleRate); this.kv = 1 - Math.exp(-TAU * 420 / sampleRate);
  }
  open(i, g, late) { const c = this.cyl[i]; c.w = g * c.amp; c.b1 += c.w * (1 - late); c.b2 += c.w * late * .2; }
  bang(v, g) { this.blast[g] += v; }
  /** spool: speed of the turbines, 0 to 1. The other arguments are those of V12.run. */
  run(ph, kb, pump, steep, valve, noise, rnd, spool) {
    const I = this.into, q = 1 - kb, B = this.pipe, R = this.rear, E = this.tail; I[0] = I[1] = I[2] = I[3] = 0;
    for (const c of this.cyl) { c.b2 += (c.b1 - c.b2) * q; c.b1 *= kb; let a = ph - c.at; if (a < 0) a += 1; const T = c.t; T.read(0); let src = c.b2 * 2.6, r = .88; if (a < .34) { const s = Math.sin(a * 9.24); r = .88 - .55 * s; src += pump * c.w * s * s; } c.f = src + T.back * r; I[c.g] += T.out; }
    for (let k = 0; k < 2; k++) { // two scrolls, one turbine
      B[k].read(steep); let thru = 0; for (let h = 0; h < 2; h++) { const n = k * 2 + h, v = this.vol[n] += (I[n] * .80 - this.vol[n]) * .5; this.bl[n] += (this.blast[n] - this.bl[n]) * .20; this.blast[n] *= .962; this.door[n] += (v - this.door[n]) * this.kd; thru += this.door[n] * (.62 + .16 * spool) + (v - this.door[n]) * .20 + this.bl[n] * 1.5; }
      B[k].fw = thru + B[k].back * .25 + rnd() * noise * spool * Math.abs(thru) * .5; }
    for (const c of this.cyl) { const v = this.vol[c.g]; c.t.write(c.f, v - c.t.out * .72); }
    for (let k = 0; k < 2; k++) R[k].read(steep * .7); const mix = (B[0].out + B[1].out + R[0].back + R[1].back) * .5; let y = 0;
    for (let k = 0; k < 2; k++) {
      const p = (B[k].out + R[k].back) * .85 + mix * .15; B[k].write(B[k].fw, (p - B[k].out) * .40); R[k].fw = p - R[k].back; E[k].read(steep * .4); this.wool[k] += (R[k].out - this.wool[k]) * this.ka; this.woo2[k] += (this.wool[k] - this.woo2[k]) * this.ka; const u0 = this.woo2[k] + E[k].back * .4; this.mute[k] += (u0 - this.mute[k]) * .10; this.mut2[k] += (this.mute[k] - this.mut2[k]) * .22; const go = u0 * valve + this.mut2[k] * (1 - valve) * .8;
      this.flow[k] += (Math.abs(go) - this.flow[k]) * .02; this.hs[k] += (rnd() - this.hs[k]) * .26; E[k].write(go + this.hs[k] * noise * (.55 + .6 * this.free) * (Math.abs(go) * .6 + this.flow[k] * .4), -this.refl[k]); R[k].write(R[k].fw, (u0 - R[k].out) * .3 + this.refl[k] * -.2);
      this.refl[k] += (E[k].out * .72 - this.refl[k]) * .22; const u = E[k].out - this.refl[k] * .92, v = (u - this.rad[k]) * 1.1 + u * .16; this.rad[k] = u; if (k) { y += this.lag[this.li] * .55; this.lag[this.li] = v; this.li = (this.li + 1) % this.lag.length; } else y += v;
    }
    this.dc += (y - this.dc) * .004; return y - this.dc;
  }
}

// Firing order as [share of the 720 degree cycle, bank]. V12: 1-12-4-9-2-11-6-7-3-10-5-8, one bank after the other. V8: 1-3-7-2-6-5-4-8 on a
// cross-plane crank, so each bank fires at uneven intervals: that is the burble.
const TYPES = {
  svj: { red: 8500, idle: 900, per: 6, fire: Array.from({ length: 12 }, (_, i) => [i / 12, i % 2]), amp: [1, .94, 1.04, .97, .92, 1.02, .98, 1.05, .95, 1, 1.03, .93], noise: .30, wander: .10, jitter: .0035, intake: [[310, 1.6, 1], [640, 2.2, .8], [1180, 2.4, .4]], tick: .75, ring: 129, turbo: 0 },
  rs6: { red: 6600, idle: 650, per: 8, fire: [0, 0, 1, 0, 1, 1, 0, 1].map((b, i) => [i / 8, b]), amp: [1, .86, 1.08, .92, .84, 1.06, .95, 1.02], noise: 1.5, wander: .24, jitter: .020, intake: [[180, 1.4, 1], [420, 1.8, .6]], tick: .55, ring: 132, turbo: 1 },
};
class EngineSound extends AudioWorkletProcessor {
  static get parameterDescriptors() { const p = (name, defaultValue, minValue, maxValue, automationRate = 'a-rate') => ({ name, defaultValue, minValue, maxValue, automationRate }); return [p('rpm', 0, 0, 12000), p('load', 0, -1, 1), p('fire', 0, 0, 1), p('air', 0, 0, 1), p('boost', 0, 0, 1, 'k-rate'), p('valve', 1, 0, 1, 'k-rate'), p('crank', 0, 0, 1, 'k-rate')]; }
  constructor(o) {
    super(); const c = o.processorOptions; this.T = { ...TYPES[c.type], ...(c.tuned ? { turbo: 1 } : {}) }; this.type = c.type; this.runs = {}; this.fir = null; this.ph = Math.random(); this.next = 0; const T = this.T; this.res = T.intake.map(([f, q, g]) => [new Res(f, q), g]);
    this.lp1 = this.lp2 = this.hp = this.L = this.A = 0; this.ip = this.iq = 0; this.tick = 0; this.tk = new Res(3400, 2.2); this.tk2 = new Res(1500, 1.6); this.wh = 0; this.wp = 0; this.sp = 0; this.st = new Res(900, .8); this.hiss = new Res(2600, .7); this.spool = new Res(3200, 3); this.seed = 1; this.m = 0; this.w = new Float32Array(16).fill(1); this.jt = 0; this.quit = false; this.v12 = c.type === 'svj' ? new V12() : null; this.v8 = c.type === 'rs6' ? new V8(c.free || 0) : null; this.h1 = this.h2 = 0; this.noise = () => this.rnd();
    this.port.onmessage = (e) => { const d = e.data; if (d.runs) for (const k in d.runs) this.runs[k] = new Run(d.runs[k]); if (d.fir) this.setFir(d.fir, d.firRate); if (d.pop) this.pops = Math.min(6, (this.pops || 0) + d.pop); if (d.quit) this.quit = true; };
    if (c.runs) for (const k in c.runs) this.runs[k] = new Run(c.runs[k]); if (c.fir) this.setFir(c.fir, c.firRate);
  }
  /** Colour of a real exhaust, measured on recordings, as a short filter. */
  setFir(h, rate) { const n = Math.min(256, Math.floor(h.length * sampleRate / rate)), f = this.fir = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * rate / sampleRate, j = x | 0; f[i] = ((h[j] || 0) * (1 - x + j) + (h[j + 1] || 0) * (x - j)) * rate / sampleRate; } this.fb = new Float32Array(n * 2); this.fi = 0; }
  color(x) { const f = this.fir; if (!f) return x; const n = f.length, b = this.fb; this.fi = (this.fi || n) - 1; b[this.fi] = b[this.fi + n] = x; let y = 0; for (let i = 0, j = this.fi; i < n; i++, j++) y += f[i] * b[j]; return y; }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 1073741824 - 1; }
  process(_, out, P) {
    const X = out[0][0], N = out[1]?.[0], M = out[2]?.[0]; if (!X) return !this.quit; const T = this.T, fs = sampleRate, at = (a, i) => (a.length > 1 ? a[i] : a[0]), boost = P.boost[0], valve = P.valve[0], crank = P.crank[0], svj = this.type === 'svj', R = this.runs, cyl = T.fire.length, W = this.v8, E = this.v12 || W;
    const r0 = P.rpm[0], V = this.v12, kb = Math.exp(-1 / ((V ? .0155 : .0125) / Math.max(1e-5, r0 / 120 / fs) + (V ? .00027 : .00034) * fs)), steep = (V ? 5.5 : 4.5) * clamp(r0 / T.red, 0, 1.05), thp = 1 - Math.exp(-TAU * clamp(r0 / 60 * 1.5, 18, 210) / fs);
    for (let i = 0; i < X.length; i++) {
      const rpm = at(P.rpm, i), load = at(P.load, i), fire = at(P.fire, i), air = at(P.air, i), c = rpm / 120, nr = clamp(rpm / T.red, 0, 1.1); this.L += (load - this.L) * .0016; const L = this.L, up = L > 0 ? L ** .75 : 0, dn = L < 0 ? -L : 0; this.ph += c / fs * (1 + this.jt); let ev = 0;
      if (this.ph >= 1) { this.ph -= 1; this.next = 0; this.turn = (this.turn || 0) + 1; }
      while (this.next < cyl && this.ph >= T.fire[this.next][0]) { // a cylinder opens its exhaust valve
        const a = T.fire[this.next][0], miss = dn > .5 && rpm > T.idle * 1.8 ? .55 + .45 * Math.abs(this.rnd()) : 1, j = this.w[this.next] = 1 + (this.w[this.next] - 1) * .55 + this.rnd() * T.wander * lerp(1, V ? .22 : .45, up) * (rpm < T.idle * 1.4 ? 1.5 : 1), g = T.amp[this.next] * Math.max(.2, j) * miss * fire, f = Math.min(1, (this.ph - a) / Math.max(1e-9, c / fs)); { E.open(this.next, g * (L > 0 ? .17 + .83 * up : .17 - .07 * dn), 1 - f); if (this.pops > 0 && Math.abs(this.rnd()) < .30) { E.bang(Math.min(1.6, this.pops) * (.16 + .26 * Math.abs(this.rnd())), (Math.abs(this.rnd()) * 4) | 0); this.pops = this.pops > .35 ? this.pops * .55 : 0; } } this.next++; ev = 1; this.tick = 1; this.jt += (this.rnd() * T.jitter - this.jt) * .5; }
      // exhaust, modelled: blowdown pulse, slower outflow, turbulence, then pipes and the link between banks
      let syn; if (V) { syn = V.run(this.ph, kb, .30 + .55 * nr, steep, valve, T.noise * .06 * (.5 + .5 * up), this.noise) * V12.level(nr); /* nothing below the lowest note the engine makes */ this.h1 += (syn - this.h1) * thp; syn -= this.h1; this.h2 += (syn - this.h2) * thp; syn -= this.h2; }
      else { this.sp8 = (this.sp8 || 0) + (clamp(boost * .7 + nr * .35, 0, 1) - (this.sp8 || 0)) * .0002; syn = W.run(this.ph, kb, .30 + .5 * nr, steep, valve, T.noise * .06 * (.5 + .5 * up), this.noise, this.sp8) * 110 / (L > 0 ? .17 + .83 * up : .17 - .07 * dn); /* loudness comes from the level law below, the charge only changes the tone */ this.hp += (syn - this.hp) * .0032; syn -= this.hp; syn = this.color(syn); this.m += (syn * syn - this.m) * .0002; syn /= Math.sqrt(this.m) + .02; /* equal loudness before the level law */ }
      // exhaust, recorded
      let rec = 0, wr = 0; const ph = ((this.turn || 0) % 4096 + this.ph) * T.per, b = c * T.per;
      if (R.load || R.free) { const wl = R.load ? (R.free ? clamp(smooth(2500, 4300, rpm) + up * .35 * smooth(1700, 2600, rpm), 0, 1) : 1) : 0, wf = 1 - wl; if (wl > .001) rec += R.load.at(ph, b) * Math.sqrt(wl); if (wf > .001 && R.free) rec += R.free.at(ph, b) * Math.sqrt(wf); wr = V ? lerp(.80, 0, smooth(2600, 4200, rpm)) * (1 - .4 * up) : .4; }
      const full = .15 + .85 * nr ** 1.25, over = .105 + .13 * nr ** 1.15, law = over + (full - over) * up, own = V ? full * (L > 0 ? .17 + .83 * up : .17 - .07 * dn) ** -.46 : law; /* the model already gets louder with the charge burnt, the recording does not */
      let x = rec * wr * fire * law / own + syn * Math.sqrt(1 - wr * wr) * (wr ? .9 : 1);
      const amp = own * (V ? lerp(.72, 1, valve) : fire * lerp(.52, 1, valve)); this.A += (amp - this.A) * .004; const op = clamp(up * (.35 + .65 * nr) + .06, 0, 1), fc = V ? lerp(1500 + 3200 * nr, 3000 + 7200 * nr, op) : lerp(520 + 1500 * nr, 2600 + 12500 * nr, op) * lerp(.55, 1, valve), k = 1 - Math.exp(-TAU * Math.min(fc, fs * .42) / fs); this.lp1 += (x - this.lp1) * k; this.lp2 += (this.lp1 - this.lp2) * Math.min(1, k * 1.6); x = this.lp2 * this.A * .34; X[i] = x / (1 + Math.abs(x) * .22); if (!N) continue;
      // intake: suction pulses resonate in the plenum, only when the throttles are open
      const ia = clamp(air * 1.1, 0, 1), suck = Math.max(0, Math.sin(TAU * (ph * (svj ? 2 : 1)))) - .318, w = this.rnd(); let n = 0; for (const [q, g] of this.res) n += q.run(suck + w * .10) * g; n = n * (.10 + .90 * nr) * ia * .42 + this.hiss.run(w) * ia * nr * .10;
      if (T.turbo) { const spin = boost * .75 + nr * .25; this.wh += (spin - this.wh) * .0004; this.wp += (1150 + this.wh * 5200) / fs; if (this.wp >= 1) this.wp -= 1; n += Math.sin(TAU * this.wp) * (.003 + .022 * boost * boost) * smooth(.05, .3, this.wh) + this.spool.run(w) * boost * (.05 + .10 * ia); } N[i] = n;
      // mechanical: valve gear, timing drive, starter motor on the ring gear working against each compression
      if (ev) this.tka = .5 + .5 * Math.abs(this.rnd()); this.tick *= 1 - 520 / fs; const run = Math.min(1, rpm / 300); let m = (this.tk.run(w * this.tick * (this.tka || 0)) * 1.6 + this.tk2.run(w) * .10 * nr) * T.tick * run * (.10 + .30 * nr); this.sp += rpm / 60 * T.ring / fs; if (this.sp >= 1) this.sp -= Math.floor(this.sp); if (crank > .001) { const q = .5 + .5 * Math.cos(TAU * ph * (svj ? 2 : 1)), z = svj ? (this.sp * 2 - 1) * .34 + Math.sin(TAU * (ph * 23.7)) * .30 + w * (.55 + .5 * q) : (this.sp * 2 - 1) * .55 + Math.sin(TAU * this.sp * 2.01) * .25 + w * .25; m += this.st.run(z) * crank * (.35 + .75 * q * q) * .62; } M[i] = m;
    }
    return !this.quit;
  }
}
registerProcessor('engine-sound', EngineSound);
