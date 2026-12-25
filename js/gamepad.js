// Reads any game controller and presents it as a standard one: 17 buttons with a value, 4 stick axes.
// Browsers only guarantee a layout for controllers they know (mapping "standard"). The others arrive in raw order:
// known raw layouts are translated here, and the player can teach the game any other one in a few seconds.
import { load, save, clamp } from './core.js';
export const SONY = /054c|sony|dualshock|dualsense|playstation|wireless controller/i;
const B = (i) => ({ b: i }), A = (i, r, e) => ({ a: i, r, e }), H = (i, ...v) => ({ h: i, v });
const hat = (i) => ({ 12: H(i, -1, -.714, 1), 13: H(i, .143, -.143, .429), 14: H(i, .714, .429, 1), 15: H(i, -.429, -.714, -.143) }); // eight directions on one axis
const S4 = (x, y, u, v) => [A(x, 0, 1), A(y, 0, 1), A(u, 0, 1), A(v, 0, 1)];
/** Raw layouts seen in the wild. Each standard button or axis says where to read it. */
export const RAW = {
  xpad: { b: { 0: B(0), 1: B(1), 2: B(2), 3: B(3), 4: B(4), 5: B(5), 6: A(2, -1, 1), 7: A(5, -1, 1), 8: B(6), 9: B(7), 16: B(8), 10: B(9), 11: B(10), 12: A(7, 0, -1), 13: A(7, 0, 1), 14: A(6, 0, -1), 15: A(6, 0, 1) }, a: S4(0, 1, 3, 4) },
  sony: { b: { 0: B(1), 1: B(2), 2: B(0), 3: B(3), 4: B(4), 5: B(5), 6: A(3, -1, 1), 7: A(4, -1, 1), 8: B(8), 9: B(9), 10: B(10), 11: B(11), 16: B(12), ...hat(9) }, a: S4(0, 1, 2, 5) },
  dinput: { b: { 0: B(1), 1: B(2), 2: B(0), 3: B(3), 4: B(4), 5: B(5), 6: B(6), 7: B(7), 8: B(8), 9: B(9), 10: B(10), 11: B(11), 16: B(12), ...hat(9) }, a: S4(0, 1, 2, 5) },
};
export function layoutFor(p) {
  if (p.mapping === 'standard') return null; const n = p.axes.length;
  if (SONY.test(p.id)) return RAW.sony; if (n >= 8 && n < 10) return RAW.xpad; if (/xbox|x-box|045e|xinput/i.test(p.id) && n >= 6) return RAW.xpad; return n >= 10 ? RAW.dinput : null;
}
/** The questions asked when the player teaches a controller. Kind: 'x' is a direction of a stick, 'p' a pedal or trigger, 'b' a button. */
export const LEARN = [['right', 'x', 'Pousse le stick de direction à droite', 'a0'], ['gas', 'p', 'Appuie à fond sur l’accélérateur', 7], ['brake', 'p', 'Appuie à fond sur le frein', 6], ['up', 'b', 'Bouton pour monter un rapport', 5], ['down', 'b', 'Bouton pour descendre un rapport', 4], ['ok', 'b', 'Bouton pour valider', 0], ['cam', 'b', 'Bouton pour changer de vue', 3], ['menu', 'b', 'Bouton de pause', 9]];

export class Pads {
  constructor() { this.maps = load('padmaps', {}); this.sel = -1; this.seen = new Map(); this.out = null; this.learn = null; }
  get id() { return this.raw?.id || ''; }
  get sony() { return SONY.test(this.id); }
  /** The controller in use is the last one that was really touched. Idle or phantom devices never take over. */
  pick() {
    let list = []; try { list = [...(navigator.getGamepads?.() || [])].filter((g) => g && g.connected !== false && g.axes.length + g.buttons.length > 1); } catch { /* gamepad access refused by the embedding page */ }
    for (const k of this.seen.keys()) if (!list.some((g) => g.index === k)) this.seen.delete(k);
    let act = -1; for (const g of list) {
      const o = this.seen.get(g.index); if (!o || o.id !== g.id) { this.seen.set(g.index, { id: g.id, rest: [...g.axes], moved: g.axes.map(() => false) }); if (g.buttons.some((b) => b.pressed)) act = g.index; continue; }
      if (g.buttons.some((b) => b.pressed || b.value > .5)) act = g.index; g.axes.forEach((v, i) => { if (Math.abs(v - o.rest[i]) > .02) o.moved[i] = true; if (Math.abs(v - o.rest[i]) > .5 && act < 0) act = g.index; });
    }
    const cur = list.find((g) => g.index === this.sel), busy = cur && (cur.buttons.some((b) => b.pressed) || cur.axes.some((v, i) => Math.abs(v - (this.seen.get(cur.index)?.rest[i] || 0)) > .3)); if (act >= 0 && !busy) this.sel = act;
    return list.find((g) => g.index === this.sel) || list.find((g) => g.mapping === 'standard') || list.find((g) => g.buttons.length > 6) || null;
  }
  source(s, p, seen) {
    if (!s) return 0; if (s.b !== undefined) { const b = p.buttons[s.b]; return b ? b.value || (b.pressed ? 1 : 0) : 0; } const v = p.axes[s.h ?? s.a]; if (v === undefined) return 0;
    if (s.h !== undefined) return Math.abs(v) < 1.05 && s.v.some((x) => Math.abs(v - x) < .06) && (seen?.moved[s.h] || Math.abs(v) > .01) ? 1 : 0; if (s.r && !seen?.moved[s.a]) return 0; /* a trigger that has never moved reads 0 instead of its rest value */ return clamp((v - s.r) / (s.e - s.r), -1, 1);
  }
  /** One reading, or null without a controller. */
  read(dt) {
    const p = this.raw = this.pick(); if (!p) { this.out = null; this.known = false; return null; } const seen = this.seen.get(p.index), m = this.maps[p.id] || layoutFor(p); this.known = !!m || p.mapping === 'standard'; const val = m ? (i) => Math.max(0, this.source(m.b[i], p, seen)) : (i) => { const b = p.buttons[i]; return b ? b.value || (b.pressed ? 1 : 0) : 0; }, axis = m ? (i) => this.source(m.a[i], p, seen) : (i) => p.axes[i] || 0;
    const o = this.out ||= { b: new Array(17).fill(0), a: [0, 0, 0, 0], c: [0, 0, 0, 0] }; if (o.id !== p.id) { o.id = p.id; o.c.fill(0); } for (let i = 0; i < 17; i++) o.b[i] = val(i);
    for (let i = 0; i < 4; i++) { const v = axis(i), c = o.c[i]; if (Math.abs(v) < .22 && Math.abs(v - c) < .12) o.c[i] += (v - c) * Math.min(1, dt * .8); /* worn sticks rest off centre */ const x = v - o.c[i], d = .08; o.a[i] = Math.abs(x) < d ? 0 : clamp((x - Math.sign(x) * d) / (1 - d - Math.abs(o.c[i])), -1, 1); }
    o.actuator = p.vibrationActuator; if (this.learn) this.study(p, dt); return o;
  }
  // ---- teaching an unknown controller
  begin(cb) { if (!this.raw) return false; this.learn = { i: 0, m: { b: {}, a: [null, null, null, null] }, cb, wait: true, t: 0, rest: null, used: [] }; cb(LEARN[0], 0); return true; }
  cancel() { this.learn = null; }
  study(p, dt) {
    const L = this.learn, still = !p.buttons.some((b) => b.pressed || b.value > .3); L.t += dt;
    if (L.wait) { /* everything released before the next question */ const ax = [...p.axes]; if (still && L.last && ax.every((v, i) => Math.abs(v - L.last[i]) < .02)) L.q = (L.q || 0) + dt; else L.q = 0; L.last = ax; if (L.q > .25) { L.wait = false; L.rest = ax; L.q = 0; } return; }
    const [, kind, , to] = LEARN[L.i]; let s = null, best = kind === 'x' ? .6 : .7; p.axes.forEach((v, i) => { const d = v - L.rest[i]; if (Math.abs(d) > best && !L.used.includes('a' + i + (kind === 'x' ? '' : Math.sign(d)))) { best = Math.abs(d); s = A(i, Math.abs(L.rest[i]) < .15 ? 0 : L.rest[i], kind === 'x' ? Math.sign(d) * Math.max(.9, Math.abs(v)) : v); } });
    if (kind !== 'x' || !s) { const b = p.buttons.findIndex((x, i) => (x.pressed || x.value > .6) && !L.used.includes('b' + i)); if (b >= 0) s = B(b); } if (!s) { L.pend = 0; return; } if (s.a !== undefined && (L.pend = (L.pend || 0) + dt) < .22) { L.far = Math.max(L.far || 0, Math.abs(s.e)); return; } if (kind === 'x' && s.a === undefined) return; L.pend = 0;
    if (to === 'a0') { L.m.a[0] = s; L.used.push('a' + s.a, 'a' + s.a + '1', 'a' + s.a + '-1'); const y = s.a % 2 ? s.a - 1 : s.a + 1; if (y < p.axes.length) L.m.a[1] = A(y, 0, 1); } else { L.m.b[to] = s; L.used.push(s.b !== undefined ? 'b' + s.b : 'a' + s.a + Math.sign(s.e - s.r)); }
    L.i++; L.wait = true; L.q = 0; L.last = null; if (L.i < LEARN.length) { L.cb(LEARN[L.i], L.i); return; }
    const base = layoutFor(p) || (p.mapping === 'standard' ? { b: Object.fromEntries([...Array(17).keys()].map((i) => [i, B(i)])), a: S4(0, 1, 2, 3) } : { b: {}, a: [] }), taken = new Set(Object.values(L.m.b).filter((x) => x.b !== undefined).map((x) => x.b)); for (const i in base.b) if (!L.m.b[i] && !taken.has(base.b[i].b)) L.m.b[i] = base.b[i]; for (let i = 1; i < 4; i++) L.m.a[i] ||= base.a[i] || null;
    this.maps[p.id] = L.m; save('padmaps', this.maps); this.learn = null; L.cb(null, LEARN.length);
  }
  forget() { delete this.maps[this.id]; save('padmaps', this.maps); }
}
