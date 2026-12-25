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

const RATES = [50, 60, 72, 75, 90, 100, 120, 144, 160, 165, 170, 180, 200, 240, 280, 300, 360, 480, 500], EASY = [1, .9, .78, .66];
/** Refresh rate of the screen, from the intervals (ms) between callbacks while the page has nothing to draw. */
export function refresh(gaps) { const g = gaps.filter((x) => x > 1).sort((a, b) => a - b); if (g.length < 8) return 60; const hz = 1000 / g[g.length >> 1]; return RATES.reduce((a, b) => Math.abs(b - hz) < Math.abs(a - hz) ? b : a); }

/** Steps from the finest picture to the lightest one: [pixels in millions, effects given up 0 to 3]. */
export function ladder(max, out, fast) { const top = Math.min(max, out), low = Math.min(top, out * .25), P = []; for (let p = top; p > low * 1.05; p *= .86) P.push(p); P.push(low); const n = P.length, L = P.map((p, i) => [p, Math.max(fast ? 1 : 0, Math.min(2, Math.floor(i * 3 / Math.max(3, n))))]); L.push([low, 3]); return L; }

export class Pace {
  constructor() { this.hz = 60; this.L = [[1, 0]]; this.i = 0; this.now = 0; this.reset(); }
  reset() { this.t = this.n = this.cpu = this.gpu = this.g = 0; this.good = 0; this.skip = .6; this.hold = 12; this.long = 0; this.block = -1; this.until = 0; this.fps = this.fps || 0; this.bound = ''; }
  /** steps: see ladder(). i: step to start from. */
  use(steps, hz, i = 0) { this.L = steps; this.hz = hz; this.i = Math.max(0, Math.min(steps.length - 1, i | 0)); this.reset(); }
  cost(i) { const [p, e] = this.L[i]; return (.25 + .75 * p / this.L[0][0]) * EASY[e]; }
  get step() { return this.L[this.i]; }
  /** The picture was interrupted (loading, pause, hidden page): what was measured means nothing. */
  rest(s = .5) { this.t = this.n = this.cpu = this.gpu = this.g = 0; this.skip = Math.max(this.skip, s); }
  sample(ms) { if (this.skip <= 0) { this.gpu += ms; this.g++; } }
  /** dt: seconds since the last picture, cpu: milliseconds spent preparing it. Returns true when the step has changed. */
  tick(dt, cpu) {
    this.now += dt; if (dt > .25) { this.rest(); if (++this.long < 5 || this.i === this.L.length - 1) return false; this.long = 0; this.bound = 'gpu'; this.fps = 1 / dt; this.i = Math.min(this.L.length - 1, this.i + 4); return true; /* one long gap is a loading, five in a row are a chip out of its depth */ } this.long = 0; if (this.skip > 0) { this.skip -= dt; return false; } this.t += dt; this.n++; this.cpu += cpu; if (this.t < .35 || this.n < 12) return false;
    const fps = this.fps = this.n / this.t, ms = 1000 / this.hz, own = this.cpu / this.n, clock = this.g >= 4, load = clock ? this.gpu / this.g : own < 850 / fps ? 1000 / fps : 0, late = fps < this.hz * .955; this.load = clock ? load : 0; this.own = own; this.t = this.n = this.cpu = this.gpu = this.g = 0; const c = this.cost(this.i);
    if (late) {
      this.good = 0; if (!load || (clock && load < ms * .80)) { this.bound = 'cpu'; return false; } this.bound = 'gpu'; if (this.i === this.L.length - 1) return false;
      let j = this.i + 1; while (j < this.L.length - 1 && j < this.i + 4 && load * this.cost(j) / c > ms * .86) j++; if (this.now < this.until + 30) this.hold = Math.min(300, this.hold * 2); else this.hold = 12; this.block = Math.max(this.i, j - 1); this.until = this.now + this.hold; this.i = j; this.rest(); return true;
    }
    this.bound = ''; this.good++; if (!this.i || (this.i - 1 <= this.block && this.now < this.until)) return false;
    if (clock ? this.good >= 4 && load * this.cost(this.i - 1) / c < ms * .84 : this.good >= 16) { this.i--; this.good = 0; this.rest(); return true; } return false;
  }
}
