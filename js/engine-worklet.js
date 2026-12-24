// Combustion pulse synthesiser: one filtered pulse per firing event with per-cylinder variation, plus intake/exhaust resonances.
class EngineSynth extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'rpm', defaultValue: 900, minValue: 0, maxValue: 12000, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }]; }
  constructor(o) { super(); const v8 = o.processorOptions.type === 'rs6'; this.n = v8 ? 8 : 12; this.ph = 0; this.cyl = 0; this.env = 0; this.dec = 0; this.amp = Array.from({ length: this.n }, (_, i) => .82 + .36 * Math.abs(Math.sin(i * 12.9 + 1))); if (v8) this.amp = [1, .72, 1.08, .8, .66, 1.12, .78, .95]; this.combs = (v8 ? [[.0118, .62], [.0071, .5], [.0183, .42]] : [[.0052, .6], [.0033, .52], [.0091, .45]]).map(([t, g]) => ({ b: new Float32Array(Math.ceil(t * sampleRate)), i: 0, g, lp: 0 })); this.lp = 0; this.hp = 0; this.px = 0; this.nz = 0; this.r = 900; this.l = 0; this.sub = 0; this.p2 = 0; }
  process(_, out, p) {
    const o = out[0][0]; if (!o) return true; const tr = p.rpm[0], tl = p.load[0], fs = sampleRate, n = this.n;
    for (let s = 0; s < o.length; s++) {
      this.r += (tr - this.r) * .0009; this.l += (tl - this.l) * .002; const f = this.r / 120 * n; this.ph += f / fs; if (this.ph >= 1) { this.ph -= 1; this.cyl = (this.cyl + 1) % n; this.env = this.amp[this.cyl] * (.93 + Math.random() * .14); this.p2 = 0; }
      const T = this.ph / f; const k = 260 + this.l * 420 + this.r * .05; const pulse = this.env * Math.exp(-T * k) * Math.sin(Math.min(T * (1900 + this.l * 1300), 9.4)); this.nz = this.nz * .55 + (Math.random() - .5) * .9; const noise = this.nz * this.env * Math.exp(-T * 420) * (.10 + .32 * this.l); let x = pulse + noise; let y = x * .75;
      for (const c of this.combs) { const d = c.b[c.i]; c.lp += (d - c.lp) * .42; c.b[c.i] = x + c.lp * c.g; c.i = (c.i + 1) % c.b.length; y += d * .5; }
      const drive = 1.4 + this.l * 2.2; y = Math.tanh(y * drive) / Math.tanh(drive) * .8; this.hp += (y - this.hp) * .0035; y -= this.hp; const a = .16 + this.l * .38; this.lp += (y - this.lp) * a; o[s] = this.lp * .55;
    } return true; }
}
registerProcessor('engine-synth', EngineSynth);
