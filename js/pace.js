// Keeps the pictures arriving at the wanted rate. The picture on screen always has the size of the screen; what changes is how many pixels
// are computed in 3D before the temporal resolve rebuilds it, and for the last steps a few effects. The graphics chip's own clock tells how
// long a picture takes, so nothing is lowered when the processor, or the screen itself, is what limits the rate.

/** Time spent by the graphics chip on each picture. Answers come a few pictures later, never by waiting. Absent from some browsers. */
export class GpuClock {
  constructor(gl) { this.gl = gl; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.free = []; this.wait = []; this.on = null; }
  begin() { if (!this.x || this.on || this.wait.length > 7) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.on = q; }
  end() { if (!this.on) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.wait.push(this.on); this.on = null; }
  /** Calls back with the milliseconds of every picture that is finished. */
  read(add) { const gl = this.gl; if (!this.wait.length) return; const bad = gl.getParameter(this.x.GPU_DISJOINT_EXT); while (this.wait.length && gl.getQueryParameter(this.wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.wait.shift(); if (!bad) add(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); this.free.push(q); } }
}

/** The graphics chip in plain words, from what the browser says of it. kind: 'soft' (no chip at all), 'shared' (the one inside the processor of a computer, sharing its memory), 'card', or '' when it cannot be told. */
export function chip(raw) {
  const s = String(raw || ''), a = s.match(/^ANGLE \((.*)\)$/s); let n = a ? a[1].split(', ').slice(1).join(', ') || a[1] : s; n = n.replace(/^ANGLE Metal Renderer: /, '').replace(/,? ?(OpenGL|Unspecified Version|D3D\d+|Metal).*$/i, '').replace(/ Direct3D\d+.*$/i, '').replace(/ \(0x[\da-f]+\)/gi, '').replace(/\/(PCIe|SSE2)[^ ,]*/gi, '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
  const kind = /SwiftShader|llvmpipe|softpipe|Basic Render|Software/i.test(s) ? 'soft' : /NVIDIA|GeForce|Quadro|RTX|\bGTX\b|Radeon (RX|Pro|R[579] (?!Graphics)|HD \d)|\bArc A\d|\bArc B\d/i.test(n) ? 'card' : /Intel|Iris|UHD|HD Graphics/i.test(n) || /Radeon ?(Vega)? ?(Graphics|\d{3}M\b)|Vega \d+|Radeon R\d Graphics/i.test(n) ? 'shared' : '';
  return { name: kind === 'soft' ? 'aucune, calcul par le processeur' : n, kind };
}

const RATES = [50, 60, 72, 75, 90, 100, 120, 144, 160, 165, 170, 180, 200, 240, 280, 300, 360, 480, 500];
/** Share of the cost left once effects are given up, see ease() in core.js. A first guess: what a chip really gains is learnt from its own clock. */
export const EASY = [1, .9, .78, .68, .6];
/** Refresh rate of the screen, from the intervals (ms) between callbacks while the page has nothing to draw. */
export function refresh(gaps) { const g = gaps.filter((x) => x > 1).sort((a, b) => a - b); if (g.length < 8) return 60; const hz = 1000 / g[g.length >> 1]; return RATES.reduce((a, b) => Math.abs(b - hz) < Math.abs(a - hz) ? b : a); }

/** Super resolution: share of each side computed in 3D. `auto` follows the wanted rate, between the full picture and a third of each side. */
export const SHARE = { auto: 0, native: 1, quality: .67, balanced: .58, perf: .5, ultra: 1 / 3 };
/** Sizes of the finished picture, in lines. `screen`: as many pixels as the screen has. */
export const LINES = { screen: 0, k4: 2160, k5: 2880, k8: 4320 };
/** Finished picture and canvas, in pixels. The canvas never exceeds the screen: a larger picture is computed whole, then reduced once, by the game. cap: ceiling of the quality level in megapixels, for the screen's own size only. max: largest side the chip accepts. */
export function sizes(w, h, dpr, lines, cap, max) {
  const o = Math.min(dpr, Math.sqrt(cap * 1e6 / (w * h)), max / w, max / h), even = (x) => Math.max(2, Math.round(x)); let cw = even(w * o), ch = even(h * o), W = cw, H = ch;
  if (lines) { const s = even(w * dpr), t = even(h * dpr), k = Math.min(Math.max(1, lines / Math.min(s, t)), max / s, max / t); if (k >= 1) { cw = s; ch = t; W = even(s * k); H = even(t * k); } } return { cw, ch, W, H };
}

/** Steps from the finest picture to the lightest one: [pixels in millions, effects given up 0 to 4, share of each side of the screen]. max: budget of the quality level, out: pixels of the finished picture, share: see SHARE. With a share chosen by the player the number of pixels never moves. shrink: on a screen far larger than what the chip can fill, the last steps also make the finished picture smaller, down to 1080 lines. */
export function ladder(max, out, fast, share = 0, shrink = false) {
  if (share) { const p = out * share * share, L = []; for (let e = fast ? 1 : 0; e <= 4; e++) L.push([p, e]); return L; }
  const top = Math.min(max, out), low = Math.min(top, out * .25), P = []; for (let p = top; p > low * 1.05; p *= .86) P.push(p); P.push(low); const n = P.length, L = P.map((p, i) => [p, Math.max(fast ? 1 : 0, Math.min(2, Math.floor(i * 3 / Math.max(3, n))))]);
  L.push([low, 3]); for (const k of [.19, .145, 1 / 9]) if (out * k < low * .95) L.push([out * k, 3]); L.push([L.at(-1)[0], 4]); if (shrink) for (const s of [.75, .5]) if (out * s * s > 1.9) L.push([Math.min(L.at(-1)[0], out * s * s), 4, s]); return L; // half of each side loses little, a third is for chips out of their depth
}

export class Pace {
  constructor() { this.hz = 60; this.L = [[1, 0]]; this.i = 0; this.now = 0; this.lean = 0; this.fix = .3; this.reset(); }
  reset() { this.t = this.n = this.cpu = this.gpu = this.g = 0; this.good = 0; this.skip = .25; this.hold = 12; this.long = 0; this.block = -1; this.until = 0; this.fps = this.fps || 0; this.bound = ''; this.age = 0; this.was = null; this.slow = 0; }
  /** steps: see ladder(). i: step to start from. */
  use(steps, hz, i = 0) { this.L = steps; this.hz = hz; this.i = Math.max(0, Math.min(steps.length - 1, i | 0)); this.reset(); }
  /** Expected cost of a step, relative. fix: the part that does not depend on the number of pixels (geometry, shadows, passes at output size), learnt while playing. */
  cost(i) { const [p, e, s = 1] = this.L[i]; return (this.fix * (.5 + .5 * s * s) + (1 - this.fix) * p / this.L[0][0]) * EASY[e]; }
  get step() { return this.L[this.i]; }
  /** The picture was interrupted (loading, pause, hidden page): what was measured means nothing. */
  rest(s = .5) { this.t = this.n = this.cpu = this.gpu = this.g = 0; this.skip = Math.max(this.skip, s); }
  sample(ms) { if (this.skip <= 0) { this.gpu += ms; this.g++; } }
  go(j, load) { this.was = load ? [this.i, load] : null; this.i = j; this.rest(this.age < 1.6 ? .07 : .25); return true; }
  /** Two costs measured at two steps tell how much of a picture does not depend on its pixels. */
  learn(load) { const w = this.was; this.was = null; if (!w || !load) return; const [p0, e0, s0] = this.L[w[0]], [p1, e1, s1] = this.L[this.i], q = this.L[0][0]; if (s0 !== s1 || Math.abs(p0 - p1) < .15 * p0) return; const a = w[1] / EASY[e0], b = load / EASY[e1], slope = (a - b) / (p0 - p1), zero = a - slope * p0; this.fix += (clip(zero / (zero + slope * q), .05, .9) - this.fix) * .6; }
  /** dt: seconds since the last picture, cpu: milliseconds spent preparing it. Returns true when the step has changed. */
  tick(dt, cpu) {
    this.now += dt; if (dt > .25) { this.rest(); if (++this.long < 5 || this.i === this.L.length - 1) return false; this.long = 0; this.bound = 'gpu'; this.fps = 1 / dt; this.i = Math.min(this.L.length - 1, this.i + 6); return true; /* one long gap is a loading, five in a row are a chip out of its depth */ } this.long = 0; if (this.skip > 0) { this.skip -= dt; return false; }
    this.t += dt; this.age += dt; this.n++; this.cpu += cpu; const young = this.age < 1.6; if (this.t < (young ? .12 : .35) || this.n < (young ? 5 : 12)) return false; // the first second and a half: short looks, one leap to the right step
    const fps = this.fps = this.n / this.t, ms = 1000 / this.hz, own = this.cpu / this.n, clock = this.g >= (young ? 2 : 4), load = clock ? this.gpu / this.g : own < 850 / fps ? 1000 / fps : 0, late = fps < this.hz * .955; this.load = clock ? load : 0; this.own = own; this.t = this.n = this.cpu = this.gpu = this.g = 0; if (clock) this.learn(load); const c = this.cost(this.i);
    if (late) {
      this.good = 0; if (!load || (clock && load < ms * .80)) { this.bound = 'cpu'; if (++this.slow >= 3) this.lean = Math.min(1, fps < this.hz * .9 ? 1 : this.lean); return false; } this.bound = 'gpu'; if (this.i === this.L.length - 1) return false;
      let j = this.i + 1; const far = young && clock ? this.L.length : this.i + 5; while (j < this.L.length - 1 && j < far && load * this.cost(j) / c > ms * .86) j++; if (this.now < this.until + 30) this.hold = Math.min(300, this.hold * 2); else this.hold = 12; this.block = Math.max(this.i, j - 1); this.until = this.now + this.hold; return this.go(j, clock ? load : 0);
    }
    this.bound = ''; this.slow = 0; this.good++; if (this.lean && own < ms * .45 && this.good > 40) { this.lean = 0; this.good = 0; } if (!this.i || (this.i - 1 <= this.block && this.now < this.until)) return false;
    if (clock ? this.good >= 4 && load * this.cost(this.i - 1) / c < ms * .84 : this.good >= 16) { this.good = 0; let j = this.i - 1; if (clock) while (j > 0 && j - 1 > this.block && load * this.cost(j - 1) / c < ms * .72) j--; return this.go(j, clock ? load : 0); } return false;
  }
}
const clip = (x, a, b) => x > b ? b : x > a ? x : a;
