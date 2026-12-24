// The controller drawn on screen: it shows what the player really presses, and guides the first drive step by step.
import { load, save } from './core.js';
const T = { 0: ['A', '✕'], 1: ['B', '○'], 2: ['X', '□'], 3: ['Y', '△'], 4: ['LB', 'L1'], 5: ['RB', 'R1'], 6: ['LT', 'L2'], 7: ['RT', 'R2'] };
const face = (i, x, y) => `<g class="k" data-b="${i}"><circle cx="${x}" cy="${y}" r="19"/><text x="${x}" y="${y + 7}"></text></g>`;
const SVG = `<svg viewBox="40 0 560 392" aria-hidden="true">
<g class="k trig" data-b="6"><path class="bg" d="M150 58V38q0-28 32-28h22q24 0 24 24v24z"/><path class="fill" d="M150 58V38q0-28 32-28h22q24 0 24 24v24z"/><text x="190" y="42"></text></g>
<g class="k trig" data-b="7"><path class="bg" d="M490 58V38q0-28-32-28h-22q-24 0-24 24v24z"/><path class="fill" d="M490 58V38q0-28-32-28h-22q-24 0-24 24v24z"/><text x="450" y="42"></text></g>
<g class="k" data-b="4"><path d="M134 88q6-22 34-22h66q10 0 10 10v12z"/><text x="190" y="84"></text></g><g class="k" data-b="5"><path d="M506 88q-6-22-34-22h-66q-10 0-10 10v12z"/><text x="450" y="84"></text></g>
<path class="body" d="M172 94q58-14 98 0h100q40-14 98 0c54 16 80 74 100 156 18 74 14 126-26 132-36 6-60-34-88-62-22-22-42-28-72-28H258c-30 0-50 6-72 28-28 28-52 68-88 62-40-6-44-58-26-132 20-82 46-140 100-156z"/>
<g class="st" data-s="0"><circle class="well" cx="182" cy="166" r="42"/><circle class="cap" cx="182" cy="166" r="28"/></g><g class="st" data-s="2"><circle class="well" cx="388" cy="242" r="42"/><circle class="cap" cx="388" cy="242" r="28"/></g>
<g class="cross"><path d="M240 212h24v20h20v24h-20v20h-24v-20h-20v-24h20z"/><path class="k" data-b="12" d="M241 213h22v19h-22z"/><path class="k" data-b="13" d="M241 256h22v19h-22z"/><path class="k" data-b="14" d="M221 233h19v22h-19z"/><path class="k" data-b="15" d="M264 233h19v22h-19z"/></g>
${face(0, 458, 204)}${face(1, 496, 166)}${face(2, 420, 166)}${face(3, 458, 128)}
<g class="k" data-b="8"><circle cx="290" cy="166" r="10"/></g><g class="k" data-b="9"><circle cx="350" cy="166" r="10"/></g></svg>`;
/** One drawing of the controller, kept in step with the real one. */
export class PadView {
  constructor(el) { this.el = el; el.innerHTML = SVG; el.classList.add('padv'); this.k = [...el.querySelectorAll('.k')].map((e) => [e, +e.dataset.b, e.querySelector('.fill')]); this.s = [...el.querySelectorAll('.st')].map((e) => [e, +e.dataset.s, e.querySelector('.cap')]); this.last = new Map(); this.name(false); }
  name(sony) { if (this.sony === sony) return; this.sony = sony; for (const [e, i] of this.k) { const t = e.querySelector('text'); if (t) t.textContent = T[i][sony ? 1 : 0]; } }
  put(e, key, v, f) { if (this.last.get(key) !== v) { this.last.set(key, v); f(v); } }
  show(p, sony, mark = []) {
    this.name(!!sony); for (const [e, i, fill] of this.k) { const v = Math.round((p?.b[i] || 0) * 50) / 50; if (fill) this.put(e, 'f' + i, v, (x) => { fill.style.clipPath = `inset(${100 - x * 100}% 0 0 0)`; }); this.put(e, 'k' + i, fill ? v > .04 : v > .5, (x) => e.classList.toggle('on', x)); this.put(e, 'm' + i, mark.includes('b' + i), (x) => e.classList.toggle('ask', x)); }
    for (const [e, i, cap] of this.s) { const x = Math.round((p?.a[i] || 0) * 40) / 2.6, y = Math.round((p?.a[i + 1] || 0) * 40) / 2.6; this.put(e, 's' + i, x + ',' + y, () => { cap.style.transform = `translate(${x}px,${y}px)`; e.classList.toggle('on', Math.hypot(x, y) > 1.5); }); this.put(e, 'q' + i, mark.includes('s' + i), (z) => e.classList.toggle('ask', z)); }
  }
}

/** The guided first drive. Each step ends when the car has really done the thing. */
const STEPS = [
  { id: 'go', t: 'Roule', pad: ['b7'], act: ['gas'], say: (c) => `Appuie sur ${c('gas')}. Le moteur démarre et la voiture part.`, ok: (v) => v.vx > 4 },
  { id: 'steer', t: 'Tourne', pad: ['s0'], act: ['left', 'right'], say: (c, k) => (k === 'pad' ? 'Pousse le stick gauche à gauche, puis à droite.' : `${c('left')} à gauche, ${c('right')} à droite.`), ok: (v, m, I) => { if (I.steer > .35) m.l = 1; if (I.steer < -.35) m.r = 1; return m.l && m.r; } },
  { id: 'brake', t: 'Freine', pad: ['b6'], act: ['brake'], say: (c) => `Garde ${c('brake')} jusqu’à l’arrêt.`, ok: (v) => Math.abs(v.vx) < .6 && v.brake > .1 },
  { id: 'rev', t: 'Recule', pad: ['b6'], act: ['brake'], say: (c) => `À l’arrêt, garde ${c('brake')} : la voiture recule. ${c('gas')} repart en avant.`, ok: (v) => v.vx < -1 },
  { id: 'shift', t: 'Change de rapport', pad: ['b5', 'b4'], act: ['up', 'down'], say: (c) => `Roule, puis ${c('up')} monte un rapport et ${c('down')} descend. Sinon la boîte s’en charge.`, ok: (v, m, I) => { if ((I.up || I.down) && v.vx > 2) m.n = (m.n || 0) + 1; return m.n >= 2; } },
  { id: 'launch', t: 'Launch Control', pad: ['b6', 'b7'], act: ['brake', 'gas'], say: (c, k, v) => (v.launch === 'ready' ? `Prêt. Lâche ${c('brake')}.` : `Arrête-toi. Enfonce ${c('brake')} et ${c('gas')} ensemble, puis lâche ${c('brake')}.`), ok: (v) => v.launch === 'go' },
  { id: 'cam', t: 'Change de vue', pad: ['b3', 's2'], act: ['cam'], say: (c, k) => `${c('cam')} change de vue. ${k === 'pad' ? 'Le stick droit' : 'La souris'} tourne la caméra.`, ok: (v, m, I) => I.cam },
];
export class Demo {
  constructor(app) {
    this.app = app; const $ = (id) => document.getElementById(id); this.box = $('h-demo'); this.txt = $('h-demo-t'); this.view = new PadView($('h-pad')); this.keys = $('h-keys'); this.i = load('demo', 0); this.m = {}; this.done = 0; this.set = load('padshow', true);
    this.skip = $('h-demo-skip'); this.skip.addEventListener('click', () => this.next()); $('h-demo-end').addEventListener('click', () => this.stop());
  }
  get on() { return this.i < STEPS.length; }
  restart() { this.i = 0; this.m = {}; this.done = 0; save('demo', 0); }
  stop() { this.i = STEPS.length; save('demo', this.i); }
  next() { this.i++; this.m = {}; this.done = 0; save('demo', this.i); if (!this.on) this.app.ui.toast('Démo terminée. Bonne route.', 3200); }
  toggle(v) { this.set = v; save('padshow', v); }
  update(dt, I, v) {
    const pad = I.last === 'pad', kind = pad ? 'pad' : I.last === 'touch' ? 'touch' : 'key', run = this.on && this.app.drive.easy && kind !== 'touch', S = run ? STEPS[this.i] : null, ui = this.app.ui; this.box.hidden = !run; const mark = S && !this.done ? S.pad : []; const show = pad && (run || this.set); this.view.el.hidden = !show; if (show) this.view.show(I.pad, I.pads.sony, mark); this.view.el.classList.toggle('big', !!run); this.view.el.parentNode.classList.toggle('run', !!run);
    this.keys.hidden = !(run && kind === 'key'); if (!run) return;
    if (kind === 'key') { const B = I.bind, id = S.act.join() + S.act.map((a) => B.key(a)).join(); if (id !== this.kid) { this.kid = id; this.keys.innerHTML = S.act.map((a) => `<kbd data-a="${a}">${B.key(a)}</kbd>`).join(''); } for (const e of this.keys.children) e.classList.toggle('on', B.keys[e.dataset.a].some((k) => I.keys.has(k))); }
    const sk = !!I.pad?.b[8] && I.pad.b[8] > .5; if (pad && sk && !this.sk) { I.hazard = false; this.sk = true; return this.next(); } this.sk = sk; if (pad) I.hazard = false; this.skip.textContent = pad ? `Étape suivante (${I.bind.padName('b8')})` : 'Étape suivante';
    const c = (id) => ui.ctl(id), t = this.done ? 'Bien.' : S.say(c, kind, v), key = this.i + t; if (key !== this.key) { this.key = key; this.txt.innerHTML = `<b>${this.i + 1}/${STEPS.length} ${S.t}</b><span></span>`; this.txt.lastChild.textContent = t; }
    this.box.classList.toggle('ok', !!this.done); if (this.done) { if ((this.done -= dt) <= 0) this.next(); } else if (S.ok(v, this.m, I)) { this.done = .9; this.app.audio.ui('ok'); }
  }
}
