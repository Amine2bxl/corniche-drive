// Sound of the car and the road. Every level comes from the simulation: engine speed, load, air, boost, gear, slip, camera.
// Path of a sound: source, then cabin or open air (distance, direction, Doppler, walls), then the game bus, then the master volume.
import { Vector3, Matrix4 } from 'three';
import { fetchBuf, clamp, smooth, lerp } from './core.js';
import { Surround } from './surround.js';
const FILES = ['start_v8', 'clunk1', 'clunk2', 'clunk3', 'squeal', 'crash'], RUNS = { svj: { free: 'v12_free' }, rs6: {} };
/** What each car lets through: cabin (exhaust, intake, mechanics), tone at the closed throttle and at full load, gearbox whine. */
const VOICE = {
  rs6: { cab: [.18, .23, .13], low: 420, high: 1900, air: [800, 2600], boom: 5, out: [1, .30, .20], start: 'start_v8', startG: .34, eng: .95, whine: [21.7, 43.4], whineG: .006, clunk: .10, clunkF: 480, road: .30 },
  svj: { cab: [.25, .42, .24], low: 560, high: 3100, air: [1300, 5200], boom: 3.5, out: [1, .52, .28], start: null, crank: 1, eng: -.55, whine: [17.3, 35.1], whineG: .020, clunk: .62, clunkF: 3400, road: .42 },
};
const TUNE = { stock: [1, 1, 0], perf: [1.03, 1.03, .25], abt: [1.10, 1.08, .6], mtm: [1.16, 1.14, .9], gintani: [1.20, 1.2, 1], roadster: [1, 1, 0] } /* loudness, brightness, how open the line is */, P = new Vector3(), D = new Vector3(), M = new Matrix4();
/** 16-bit mono WAV read directly, without the resampling of decodeAudioData: phase marks count in source samples. */
function pcm(buf) { const v = new DataView(buf); let o = 12; while (o < v.byteLength - 8) { const id = v.getUint32(o), n = v.getUint32(o + 4, true); if (id === 0x64617461) { const a = new Int16Array(buf, o + 8, n >> 1), f = new Float32Array(a.length); for (let i = 0; i < f.length; i++) f[i] = a[i] / 32768; return f; } o += 8 + n + (n & 1); } throw new Error('No data in this WAV file'); }

export class Audio {
  constructor() { this.buf = {}; this.ready = false; this.vol = 1; this.eng = null; this.now = {}; this.dist = 6; this.cam = 0; this.duck = 0; }
  /** The recordings. Asked for before the first click, awaited by build(). */
  preload() { return this.loading ||= this.read().catch((e) => { this.loading = null; throw e; }); }
  async read() {
    this.raw = {}; const A = 'assets/audio/', get = async (n) => { this.raw[n] = await fetchBuf(`${A}${n}.wav`); }; const [meta, fir] = await Promise.all([fetchBuf(`${A}engines.json`), fetchBuf(`${A}colour.json`), ...FILES.map(get), get('v12_free')]);
    const txt = (b) => JSON.parse(new TextDecoder().decode(b)); this.meta = txt(meta); this.fir = txt(fir); this.runs = {}; for (const n of ['v12_free']) this.runs[n] = { pcm: pcm(this.raw[n]), spans: this.meta[n].spans, step: this.meta[n].step };
  }
  /** Must run inside a user gesture. */
  async start() { if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return this.boot; } this.boot = this.build(); return this.boot; }
  g(v) { const n = this.ctx.createGain(); n.gain.value = v; return n; }
  fl(type, f, q = .7, gain = 0) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = gain; return n; }
  async build() {
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); C.resume();
    // master: a limiter that only catches peaks, so that the difference between idle and full load survives
    this.master = this.g(this.vol); this.lim = C.createDynamicsCompressor(); this.lim.threshold.value = -4; this.lim.knee.value = 3; this.lim.ratio.value = 14; this.lim.attack.value = .002; this.lim.release.value = .09; this.master.connect(this.lim).connect(C.destination); this.tap = C.createAnalyser(); this.tap.fftSize = 2048; this.lim.connect(this.tap);
    this.game = this.g(1); this.slo = this.fl('lowpass', 20000, .5); this.game.connect(this.slo).connect(this.master); this.uiBus = this.g(1); this.uiBus.connect(this.master);
    await this.preload(); for (const k of FILES) { try { this.buf[k] = await C.decodeAudioData(this.raw[k].slice(0)); } catch (e) { console.warn('Audio clip skipped:', k, e); } }
    // car outside: exhaust and engine bay heard from the camera, each with its own position
    const src = () => { const i = this.g(1), tone = this.fl('lowpass', 16000, .5), air = this.fl('lowpass', 18000, .3), d = C.createDelay(.6), p = C.createStereoPanner(), o = this.g(0); i.connect(tone).connect(air).connect(d).connect(p).connect(o); return { i, tone, air, d, p, o }; };
    this.ext = this.g(1); this.back = src(); this.bay = src(); this.back.o.connect(this.ext); this.bay.o.connect(this.ext); this.ext.connect(this.game);
    // car inside: firewall, floor and rear bulkhead, then the resonance of a closed cabin
    this.int = this.g(0); this.cEx = this.fl('lowpass', 900, .5); this.cIn = this.fl('lowpass', 2600, .5); this.cMe = this.fl('lowpass', 1800, .5); this.cExG = this.g(.4); this.cInG = this.g(.5); this.cMeG = this.g(.3); const boom = this.boom = this.fl('peaking', 92, 1.1, 4), box = this.fl('peaking', 310, 1.4, -3), dash = this.fl('peaking', 1250, .9, 2);
    for (const [f, k] of [[this.cEx, this.cExG], [this.cIn, this.cInG], [this.cMe, this.cMeG]]) f.connect(k).connect(boom); boom.connect(box).connect(dash).connect(this.int).connect(this.game); const ir = this.room(.13, .045, .5); this.cabR = C.createConvolver(); this.cabR.buffer = ir; const cr = this.g(.35); dash.connect(this.cabR).connect(cr).connect(this.int);
    // walls: two early echoes whose delay follows the distance to the facades, then tunnels and the garage
    this.echo = [0, 1].map((k) => { const d = C.createDelay(.3), f = this.fl('lowpass', 3800, .4), p = C.createStereoPanner(), g = this.g(0); p.pan.value = k ? .8 : -.8; this.ext.connect(d).connect(f).connect(p).connect(g).connect(this.game); return { d, g }; });
    this.rev = C.createConvolver(); this.rev.buffer = this.room(2.4, .62, .16); this.revG = this.g(0); this.wet = this.g(1); this.ext.connect(this.wet); this.int.connect(this.wet); this.wet.connect(this.rev).connect(this.revG).connect(this.game); this.gar = C.createConvolver(); this.gar.buffer = this.room(.9, .22, .3); this.garG = this.g(0); this.wet.connect(this.gar).connect(this.garG).connect(this.game);
    // road, air, weather
    const N = C.sampleRate * 3 | 0, nb = this.noise = C.createBuffer(1, N, C.sampleRate), d = nb.getChannelData(0); let b = 0; for (let i = 0; i < N; i++) { const w = Math.random() * 2 - 1; b = (b + .02 * w) / 1.02; d[i] = w * .5 + b * 2; }
    const noise = (type, f, q) => { const s = C.createBufferSource(); s.buffer = nb; s.loop = true; const fl = this.fl(type, f, q), g = this.g(0); s.connect(fl).connect(g).connect(this.game); s.start(0, Math.random() * 2); return { f: fl, g }; };
    this.wind = noise('bandpass', 500, .5); this.hiss = noise('highpass', 2200, .4); this.roll = noise('lowpass', 240, .6); this.tread = noise('bandpass', 850, .8); this.gravel = noise('bandpass', 1500, .7); this.scr = noise('bandpass', 2600, 2.2); this.rain = noise('highpass', 2500, .4); this.sea = noise('lowpass', 420, .3); this.absN = noise('bandpass', 190, 1.6);
    if (this.buf.squeal) { this.sq = C.createBufferSource(); this.sq.buffer = this.buf.squeal; this.sq.loop = true; this.sqG = this.g(0); this.sqF = this.fl('lowpass', 9000, .5); this.sqP = C.createStereoPanner(); this.sq.connect(this.sqF).connect(this.sqG).connect(this.sqP).connect(this.game); this.sq.start(); }
    this.wh = [0, 1].map(() => { const o = C.createOscillator(), g = this.g(0); o.type = 'sine'; o.frequency.value = 10; o.connect(g); g.connect(this.cMe); g.connect(this.bay.i); o.start(); return { o, g }; });
    this.around = new Surround(this);
    try { await C.audioWorklet.addModule('js/engine-worklet.js'); } catch (e1) { try { const t = await (await fetch('js/engine-worklet.js')).text(); await C.audioWorklet.addModule(URL.createObjectURL(new Blob([t], { type: 'text/javascript' }))); } catch (e2) { console.error('Engine sound unavailable in this browser', e1, e2); } }
    this.ready = true; if (this.want) this.setCar(...this.want);
  }
  /** Impulse response of a space: length in seconds, decay time, brightness. */
  room(len, decay, bright) { const C = this.ctx, L = C.sampleRate * len | 0, ir = C.createBuffer(2, L, C.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0, e = 0; for (let i = 0; i < L; i++) { const t = i / C.sampleRate; lp += ((Math.random() * 2 - 1) - lp) * lerp(bright * 2, bright * .5, clamp(t / len, 0, 1)); d[i] = lp * Math.exp(-t / decay * 1.6) * Math.min(1, i / 200); e += d[i] * d[i]; } const k = .5 / Math.sqrt(e); for (let i = 0; i < L; i++) d[i] *= k; } return ir; }
  setCar(type, pack, exh) {
    this.want = [type, pack, exh]; if (!this.ready) return; const C = this.ctx; this.stopEngine(); this.type = type; this.V = VOICE[type]; this.tune = TUNE[pack] || TUNE.stock; this.boom.gain.value = this.V.boom; const R = {}; for (const k in RUNS[type]) R[k] = this.runs[RUNS[type][k]];
    try { const n = this.node = new AudioWorkletNode(C, 'engine-sound', { numberOfInputs: 0, numberOfOutputs: 3, outputChannelCount: [1, 1, 1], processorOptions: { type, tuned: pack === 'gintani', free: this.tune[2], runs: R, ...(this.fir[type] ? { fir: this.fir[type].h, firRate: this.fir[type].rate } : {}) } }); this.outs = [0, 1, 2].map((i) => { const g = this.g(1); n.connect(g, i); return g; }); const [x, a, m] = this.outs; x.connect(this.back.i); a.connect(this.bay.i); m.connect(this.bay.i); x.connect(this.cEx); a.connect(this.cIn); m.connect(this.cMe); } catch (e) { console.error('Engine sound could not start', e); this.node = null; }
  }
  stopEngine() { if (!this.node) return; this.node.port.postMessage({ quit: true }); this.node.disconnect(); for (const g of this.outs) g.disconnect(); this.node = null; }
  /** The simulated engine this sound follows. */
  setEngine(e) { this.eng = e; }
  setVolume(v) { this.vol = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .03); }
  /** Slow motion, 0 to 1: everything drops in pitch and goes behind a wall. */
  slow(k) { if (this.sk === k) return; this.sk = k; this.pitch = 1 - .62 * k; if (!this.ctx) return; const t = this.ctx.currentTime; this.slo.frequency.setTargetAtTime(20000 * Math.pow(.021, k), t, .03); }
  pause(o) { if (!this.ctx) return; const t = this.ctx.currentTime; this.game.gain.cancelScheduledValues(t); this.game.gain.setTargetAtTime(o ? 0 : 1, t, o ? .04 : .09); }
  /** One-shot sound with an envelope. */
  one(n, vol = 1, rate = 1, dest = this.game, off = 0, dur, tone) { if (!this.ready || !this.buf[n]) return null; const s = this.ctx.createBufferSource(); s.buffer = this.buf[n]; s.playbackRate.value = rate * (dest === this.uiBus ? 1 : this.pitch ?? 1); const g = this.g(vol); let h = s; if (tone) h = s.connect(this.fl('lowpass', tone, .6)); h.connect(g); for (const d of [].concat(dest)) g.connect(d); s.start(0, off, dur); s.onended = () => g.disconnect(); return { s, g }; }
  puff(f0, f1, len, vol, q, dest) { if (!this.ready) return; const C = this.ctx, n = C.createBufferSource(), f = this.fl('bandpass', f0, q), g = this.g(0), t = C.currentTime; n.buffer = this.noise; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(.012, len * .2)); g.gain.exponentialRampToValueAtTime(1e-4, t + len); n.connect(f).connect(g); for (const d of [].concat(dest)) g.connect(d); n.start(0, Math.random() * 2); n.stop(t + len + .02); n.onended = () => g.disconnect(); }
  thud(f, len, vol, dest) { if (!this.ready) return; const C = this.ctx, o = C.createOscillator(), g = this.g(0), t = C.currentTime; o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f, t + .03); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + len); o.connect(g); for (const d of [].concat(dest)) g.connect(d); o.start(); o.stop(t + len + .02); o.onended = () => g.disconnect(); }
  tone(f, len, vol, dest = this.uiBus, slide = 1) { if (!this.ready) return; const C = this.ctx, o = C.createOscillator(), g = this.g(0), t = C.currentTime; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + len); g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(1e-4, t + len); o.connect(g).connect(dest); o.start(); o.stop(t + len + .02); o.onended = () => g.disconnect(); }
  /** Unburnt fuel cracking in the exhaust on the overrun. */
  pop(v = 1) { if (!this.ready) return; this.node?.port.postMessage({ pop: v * (.6 + Math.random() * .7) * (this.type === 'svj' ? 1 : .45 + .5 * this.tune[2]) }); /* burns inside the modelled pipes; the filters of the factory RS6 smother most of it */ }
  ui(kind) { const f = { move: 900, ok: 640, back: 420, big: 220 }[kind] || 800; this.tone(f, kind === 'big' ? .5 : .08, kind === 'big' ? .12 : .03, this.uiBus, kind === 'ok' ? 1.5 : .8); }
  hornOn(on) { if (!this.ready) return; const C = this.ctx, t = C.currentTime; if (on && !this.hn) { const g = this.hg = this.g(0); this.hn = [415, 522].map((f) => { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(this.fl('lowpass', 2200)).connect(g); o.start(); return o; }); g.gain.linearRampToValueAtTime(.16, t + .02); g.connect(this.game); } else if (!on && this.hn) { this.hg.gain.linearRampToValueAtTime(0, t + .04); this.hn.forEach((o) => o.stop(t + .06)); this.hn = null; } }
  /** Where a point of the car stands for the listener: distance, side, and how much it faces the camera. */
  place(n, p, s, facing, dt, gain, open) {
    P.copy(p).applyMatrix4(s.car.matrixWorld); D.copy(P).applyMatrix4(M); const r = Math.max(.6, D.length()), t = this.ctx.currentTime, k = s.cut ? .004 : .05; const pan = clamp(D.x / r, -1, 1) * smooth(.4, 2.5, r) * .8; n.p.pan.setTargetAtTime(pan, t, k);
    const aim = D.set(0, 0, facing).transformDirection(s.car.matrixWorld).dot(P.sub(s.cam.position).normalize()) * -1, face = .5 + .5 * aim; const bl = this.around.block; n.o.gain.setTargetAtTime(gain * 4.6 / (2.4 + r) * lerp(.62, 1.08, face) * open * (1 - .62 * bl), t, k); n.tone.frequency.setTargetAtTime(lerp(3800, 17000, face) * (1 - bl) ** 1.6 + 420 * bl, t, k); n.air.frequency.setTargetAtTime(clamp(19000 * Math.exp(-r / 70), 900, 19000), t, k);
    const delay = clamp(r / 343, 0, .55); if (s.cut) { n.d.delayTime.cancelScheduledValues(t); n.d.delayTime.setValueAtTime(delay, t); } else n.d.delayTime.linearRampToValueAtTime(delay, t + Math.max(.02, dt * 1.5)); return r;
  }
  /**
   * s: v (Vehicle or null in the garage), eng, inside, open (roadster), near (camera fixed on the body), cam, car, exh (exhaust tips), cut (camera jumped),
   * slip, tunnel, garage, wall (0 to 1), rough, scrape, wet, sea, traffic (other cars), block (0 to 1, what hides the car), jolt (vertical shock of the body, m/s²).
   */
  update(dt, s) {
    if (!this.ready) return; const t = this.ctx.currentTime, set = (p, v, k = .04) => p.setTargetAtTime(v, t, k), e = s.eng || this.eng, v = s.v, V = this.V; if (!e || !V) return; const rpm = e.rpm * (this.pitch ?? 1), nr = clamp(rpm / e.S.red, 0, 1.1), kmh = v ? Math.abs(v.kmh) : 0, ms = kmh / 3.6, on = e.state === 'running' || (e.state === 'starting' && e.fired) ? 1 : 0, cut = v ? v.box.cut || 0 : 0;
    const burning = on * (e.cutoff ? .12 : 1) * (1 - .9 * clamp(cut, 0, 1)), valve = v ? v.mode.exh : .6, load = clamp(e.load, -1, 1);
    if (this.node) { const p = this.node.parameters, q = (n, x, k) => p.get(n).setTargetAtTime(x, t, k); q('rpm', rpm, .012); q('load', load, .018); q('fire', burning, e.cutoff || cut > .3 ? .004 : .012); q('air', e.air, .02); q('boost', e.boost, .05); q('valve', clamp(valve * this.tune[1], 0, 1), .15); q('crank', e.state === 'starting' && !e.fired && rpm > 20 ? V.crank || .45 : 0, .02); }
    const inn = s.inside ? 1 : 0, k = s.cut ? .012 : .08; set(this.int.gain, inn ? 1 : s.open && s.near ? .3 : 0, k); set(this.ext.gain, inn ? 0 : 1, k); const up = clamp(load, 0, 1), T = this.tune[0];
    set(this.cExG.gain, V.cab[0] * T * lerp(.72, 1.15, valve), .1); set(this.cInG.gain, V.cab[1], .1); set(this.cMeG.gain, V.cab[2], .1); set(this.cEx.frequency, lerp(V.low, V.high, up * (.4 + .6 * nr)), .05); set(this.cIn.frequency, lerp(V.air[0], V.air[1], up), .05);
    // open air
    s.cam.updateMatrixWorld(); M.copy(s.cam.matrixWorld).invert(); this.around.update(dt, s, (x, y, z) => P.set(x, y, z).applyMatrix4(M)); const x = s.exh, tail = this.tail || (this.tail = new Vector3()), bay = this.bayP || (this.bayP = new Vector3()); tail.set(0, 0, 0); for (const q of x) tail.add(P.set(q[0], q[1], q[2])); tail.multiplyScalar(1 / Math.max(1, x.length)); bay.set(0, .7, V.eng * 1.45); this.dist = this.place(this.back, tail, s, -1, dt, V.out[0] * T, 1); this.place(this.bay, bay, s, V.eng > 0 ? 1 : -1, dt, 1, 1); set(this.outs?.[1].gain || this.uiBus.gain, 1);
    const w = s.tunnel ? 0 : s.garage ? 0 : s.wall; set(this.echo[0].g.gain, w * .28, .2); set(this.echo[1].g.gain, w * .24, .2); set(this.echo[0].d.delayTime, .012 + (1 - s.wall) * .05, .3); set(this.echo[1].d.delayTime, .017 + (1 - s.wall) * .063, .3); set(this.revG.gain, s.tunnel ? (inn ? .35 : .95) : .03, .25); set(this.garG.gain, s.garage ? (inn ? .12 : .5) : 0, .1);
    // gearbox: tooth meshing follows the output shaft, louder with torque
    const shaft = v ? Math.abs(v.shaft || 0) / (2 * Math.PI) : 0; this.wh.forEach((h, i) => { set(h.o.frequency, clamp(shaft * V.whine[i], 8, 9000), .02); set(h.g.gain, V.whineG * (i ? .5 : 1) * smooth(4, 60, kmh) * (.25 + .75 * Math.abs(load)) * (1 - .4 * nr), .05); });
    // road and air
    // The mix breathes: a screaming engine pushes wind and tyres back, lifting off lets them return.
    const cab = inn ? 1 : 0, sp = clamp(ms / 85, 0, 1.2) * (1 - .16 * this.duck); this.duck += (burning * up * smooth(.45, 1, nr) - this.duck) * (1 - Math.exp(-3 * dt)); set(this.wind.g.gain, sp ** 1.8 * (cab ? .26 : s.open ? .8 : .42)); set(this.wind.f.frequency, 300 + ms * 12); set(this.hiss.g.gain, sp ** 2.2 * (cab ? .018 : .10)); set(this.roll.g.gain, clamp(ms / 42, 0, 1.1) * (cab ? V.road : .15) * (1 - .30 * this.duck)); set(this.roll.f.frequency, 170 + ms * 2.4); set(this.tread.g.gain, clamp(ms / 45, 0, 1) ** 1.3 * (cab ? .05 : .10) * (s.wet ? 1.6 : 1)); set(this.gravel.g.gain, s.rough > .5 ? clamp(ms / 15, 0, 1) * (cab ? .28 : .4) : 0); set(this.scr.g.gain, s.scrape * .5); set(this.rain.g.gain, s.wet ? (cab ? .05 : .09) + clamp(ms / 60, 0, 1) * .10 : 0); set(this.sea.g.gain, s.sea * .08 * (.7 + .3 * Math.sin(t * .6)) * (cab ? .3 : 1));
    if (this.sq) { const q = smooth(.10, .34, s.slip) * smooth(2, 9, ms) * (s.wet ? .2 : 1); set(this.sqG.gain, q * (cab ? .20 : .36), .05); set(this.sqF.frequency, cab ? 2600 : 9000, .1); let f = 0; if (v) { let n = 1e-4, x = 0, z = 0; for (let i = 0; i < 4; i++) { const k = Math.max(0, v.slip[i] - .08); n += k; x += k * (i % 2 ? -1 : 1); z += k * (i < 2 ? 1 : -1); } f = z / n; P.set(x / n * .8, .2, f * 1.4).applyMatrix4(s.car.matrixWorld).applyMatrix4(M); set(this.sqP.pan, clamp(P.x / Math.max(1.4, P.length()), -1, 1) * .8, .06); } /* heard from the tyre that slides; the front ones scrub higher than the rear ones */ set(this.sq.playbackRate, .78 + .05 * f + .3 * clamp(s.slip, 0, 1) + ms * .002); }
    set(this.absN.g.gain, v?.abs ? (.5 + .5 * Math.sign(Math.sin(t * 90))) * (cab ? .5 : .15) : 0, .008); Object.assign(this.now, { rpm, load, burning, air: e.air, boost: e.boost, inside: cab, dist: this.dist });
  }
  event(n, x = 1) {
    if (!this.ready || !this.V) return; const V = this.V, both = [this.bay.i, this.cMe], back = [this.back.i, this.cEx], svj = this.type === 'svj', any = (m = 1) => this.one('clunk' + (1 + (Math.random() * 3 | 0)), V.clunk * m * (.85 + Math.random() * .3), .92 + Math.random() * .16, both, 0, undefined, V.clunkF);
    if (n === 'ignition') { this.tone(svj ? 980 : 1180, .16, .035, this.game); this.puff(420, 380, .7, .05, 4, both); /* fuel pump */ }
    else if (n === 'dark') this.puff(900, 500, .05, .10, 2, both);
    else if (n === 'starter') { this.thud(150, .06, .18, both); if (V.start) this.st = this.one(V.start, V.startG, 1, [this.bay.i, this.cMe]); }
    else if (n === 'fire') { if (this.st) { this.st.g.gain.setTargetAtTime(0, this.ctx.currentTime, .05); this.st = null; } this.puff(260, 90, .28, svj ? .34 : .26, .8, back); }
    else if (n === 'stall') { this.thud(46, .35, .45, both); this.puff(200, 80, .3, .15, 1, both); } else if (n === 'stop') this.thud(38, .30, .16, both);
    else if (n === 'bov') this.puff(4200, 900, .34, svj ? .16 : .13, 1.3, both);
    else if (n === 'select') any(.45); else if (n === 'deny') { this.tone(620, .09, .05, this.game); setTimeout(() => this.tone(620, .09, .05, this.game), 130); }
    else if (n === 'paddle') this.puff(3600, 2600, .022, .10, 2.4, this.cMe);
    else if (n === 'upstart' || n === 'downstart') this.puff(svj ? 2400 : 1500, svj ? 1500 : 1100, .05, svj ? .16 : .02, 1.4, both); /* hydraulic actuators */
    else if (n === 'up') { any(.6 + .5 * x); if (svj) this.thud(58, .12, .30 * (.3 + .7 * x), both); } else if (n === 'down') { any(.75); if (svj) this.thud(52, .10, .18, both); } else if (n === 'out') any(.2);
    else if (n === 'mode' || n === 'esc') { this.tone(svj ? 1320 : 1050, .07, .04, this.game); } else if (n === 'lcarm') this.tone(880, .1, .05, this.game); else if (n === 'lcready') { this.tone(1175, .1, .06, this.game); setTimeout(() => this.tone(1175, .1, .06, this.game), 120); } else if (n === 'lcoff') this.tone(520, .12, .045, this.game);
    else if (n === 'wipe') { this.puff(520, 340, .30, .020, 1.4, this.cMe); this.thud(95, .05, .035, this.cMe); }
    else if (n === 'hit') this.one('crash', clamp(x, .1, 1), .8 + Math.random() * .4); else if (n === 'tick') this.puff(2300 + 900 * x, 2100, .028, .10 * x, 3.2, this.game);
  }
  /** Measured output level, for tests and diagnosis. */
  level() { if (!this.tap) return 0; const a = this.lv || (this.lv = new Float32Array(this.tap.fftSize)); this.tap.getFloatTimeDomainData(a); let s = 0; for (const x of a) s += x * x; return Math.sqrt(s / a.length); }
}
