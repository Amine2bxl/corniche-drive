// What is heard around the car: other vehicles, its own brakes and suspension, and what stands between the car and the camera.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, lerp = (a, b, k) => a + (b - a) * k;
const GEARS = [13.5, 8.2, 5.6, 4.2, 3.3, 2.7], ROUND = 2 * Math.PI * .34;
/** Firing frequency (Hz) of an ordinary four-cylinder car at this speed (m/s): its automatic gearbox keeps the engine low. */
export function hum(v, seed = 0) { const wheel = Math.abs(v) / ROUND * 60; let rpm = 0; for (const g of GEARS) { rpm = wheel * g; if (rpm < 2250 + 450 * seed) break; } return Math.max(780 + 60 * seed, rpm) / 30; }
/** How much of the direct path from a to b is lost: 0 in plain view, 1 behind the ground or a tunnel wall. ground(x, z) gives the height of the land. */
export function hidden(a, b, ground, tunA, tunB) { if (tunA && tunB) return 0; if (tunA !== tunB) return .85; let m = 0; for (let k = 1; k < 8; k++) { const t = k / 8; m = Math.max(m, ground(lerp(a.x, b.x, t), lerp(a.z, b.z, t)) - lerp(a.y, b.y, t)); } return smooth(.1, 2.2, m); }
/** Level of a passing car at this distance (m), 1 at two metres. */
export const fade = (r) => 1 / (1 + Math.max(0, r - 2) / 5.5) * smooth(110, 70, r);

export class Surround {
  /** A: the Audio object, with its context already built. */
  constructor(A) {
    const C = A.ctx; this.A = A; this.bus = A.g(1); this.bus.connect(A.game); this.bus.connect(A.wet); this.block = 0;
    const loop = (rate) => { const s = C.createBufferSource(); s.buffer = A.noise; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 2); return s; };
    this.voices = [0, 1, 2].map((i) => {
      const air = A.fl('lowpass', 9000, .4), d = C.createDelay(.5), p = C.createStereoPanner(), o = A.g(0), tyre = A.fl('bandpass', 780, .55), tg = A.g(0), eng = C.createOscillator(), ef = A.fl('lowpass', 360, .8), eg = A.g(0);
      loop(.9 + i * .1).connect(tyre).connect(tg).connect(air); eng.type = 'sawtooth'; eng.frequency.value = 30; eng.connect(ef).connect(eg).connect(air); eng.start(); air.connect(d).connect(p).connect(o).connect(this.bus); return { air, d, p, o, tyre, tg, eng, eg, car: null, rest: 0, r: 99, lv: 0 };
    });
    // pads on their discs, and the note a cold carbon-ceramic disc can sing just before the car stops
    this.rub = A.fl('bandpass', 420, .8); this.rubG = A.g(0); loop(.7).connect(this.rub).connect(this.rubG); this.rubG.connect(A.cMe); this.rubG.connect(A.bay.i);
    this.singG = A.g(0); for (const [f, k] of [[2280, 1], [3410, .35]]) { const s = C.createOscillator(), g = A.g(k); s.frequency.value = f; s.connect(g).connect(this.singG); s.start(); } this.singG.connect(A.cMe); this.singG.connect(A.bay.i); this.onPad = false; this.sings = false; this.thump = 0;
  }
  /** cars: traffic, local(x, y, z): position for the listener (x right, z back). */
  update(dt, s, local) {
    const A = this.A, t = A.ctx.currentTime, set = (p, v, k = .05) => p.setTargetAtTime(v, t, k), v = s.v, inn = s.inside ? 1 : 0; this.block += ((s.block || 0) - this.block) * (s.cut ? 1 : 1 - Math.exp(-7 * dt));
    const near = []; for (const c of s.traffic || []) { if (!c.on) continue; const q = local(c.x, c.y + .6, c.z), r = Math.hypot(q.x, q.y, q.z); c.hr = r; c.hx = q.x; c.hz = q.z; if (r < 105) near.push(c); } near.sort((a, b) => a.hr - b.hr); const want = near.slice(0, 3);
    for (const w of this.voices) {
      if (w.car && (!w.car.on || w.car.hr > 108 || (!want.includes(w.car) && want.some((c) => !this.voices.some((x) => x.car === c) && c.hr < w.car.hr * .75)))) { w.car = null; w.rest = .15; w.lv = 0; set(w.o.gain, 0, .035); }
      if (!w.car) { w.rest -= dt; if (w.rest > 0) continue; const c = want.find((x) => !this.voices.some((y) => y.car === x)); if (!c) continue; w.car = c; w.fresh = true; }
      const c = w.car, r = c.hr, sp = Math.abs(c.v), closing = w.fresh ? 0 : clamp((w.r - r) / Math.max(dt, .004), -90, 90); w.r = r; const pass = 1 + clamp(Math.abs(closing) / 45, 0, 1.4) * smooth(12, 3, r), behind = c.hz > 0 ? .8 : 1; w.lv = fade(r) * (inn ? .34 : 1);
      set(w.o.gain, w.lv); set(w.tg.gain, .95 * clamp(sp / 26, 0, 1.3) ** 1.4 * pass * (s.wet ? 1.5 : 1)); set(w.tyre.frequency, (s.wet ? 1300 : 640) + sp * 13); set(w.eng.frequency, hum(sp, c.seed), .09); set(w.eg.gain, .10 * (.55 + .45 * smooth(2, 12, sp))); set(w.air.frequency, (inn ? 1100 : clamp(15000 * Math.exp(-r / 45), 700, 12000)) * behind); set(w.p.pan, clamp(c.hx / Math.max(r, 1), -1, 1) * .85, w.fresh ? .004 : .04);
      const d = Math.min(.48, r / 343); if (w.fresh) { w.d.delayTime.cancelScheduledValues(t); w.d.delayTime.setValueAtTime(d, t); w.fresh = false; } else w.d.delayTime.linearRampToValueAtTime(d, t + Math.max(.02, dt * 1.5)); // the delay follows the distance: that alone bends the pitch
    }
    const ms = v ? v.speed : 0, br = v ? v.brake : 0; set(this.rubG.gain, br > .04 ? (.03 + .09 * br) * smooth(.3, 5, ms) * (1 - .55 * smooth(25, 65, ms)) : 0, .04); set(this.rub.frequency, 260 + 9 * ms);
    if (br > .06 && !this.onPad) this.sings = Math.random() < .45; this.onPad = br > .06; const cold = v ? 1 - smooth(140, 260, v.temp[0]) : 0; set(this.singG.gain, this.sings && br > .06 && br < .6 ? .010 * cold * smooth(.4, 1.4, ms) * smooth(6.5, 3, ms) : 0, .06);
    // bump stops and dampers: one short knock per shock
    this.thump -= dt; const j = Math.abs(s.jolt || 0); if (j > 5 && this.thump <= 0 && ms > 2) { this.thump = .11; const k = clamp((j - 5) / 13, .12, 1); A.thud(54 + Math.random() * 14, .08 + .05 * k, .34 * k, [A.cMe, A.bay.i]); if (k > .4) A.puff(900, 320, .05, .10 * k, 1.2, [A.cMe, A.bay.i]); }
  }
}
