// Every command the player can press, with its default keys and gamepad buttons, and the player's own choices.
// Key tokens: 'KeyW' is a physical position (same place on every keyboard), '=c' is the letter printed on the key.
// Pad tokens: 'b3' is a short press of button 3 (standard mapping), 'b3L' a long press, 'a0+' a stick pushed to the right, 'a0-' to the left.
import { load, save } from './core.js';
export const ACTIONS = [
  ['Conduite', [
    ['gas', 'Accélérer', ['KeyW', 'ArrowUp'], 'b7'], ['brake', 'Freiner', ['KeyS', 'ArrowDown'], 'b6'], ['left', 'Tourner à gauche', ['KeyA', 'ArrowLeft'], ['a0-', 'b14']], ['right', 'Tourner à droite', ['KeyD', 'ArrowRight'], ['a0+', 'b15']], ['hand', 'Frein à main', ['Space'], 'b2'],
  ]],
  ['Moteur et boîte', [
    ['start', 'Démarrer, couper le moteur', ['=i', 'Enter'], 'b0'], ['up', 'Rapport supérieur (palette droite)', ['KeyE'], 'b5'], ['down', 'Rapport inférieur (palette gauche)', ['KeyQ'], 'b4'], ['selD', 'Sélecteur sur D', ['=f'], ''], ['selN', 'Sélecteur sur N', ['=n'], ''], ['selR', 'Sélecteur sur R', ['=r'], ''], ['selP', 'Parking', ['=p'], ''], ['auto', 'Automatique ou manuel', ['=x'], 'b1L'],
  ]],
  ['Électronique', [['mode', 'Mode de conduite', ['=m'], 'b1'], ['esc', 'Contrôle de stabilité : ON, SPORT, OFF', ['=o'], 'b13']]],
  ['Caméra', [['cam', 'Caméra suivante', ['=c', 'Tab'], 'b3'], ['cine', 'Vue cinéma', ['=v'], 'b3L'], ['free', 'Caméra libre', ['=u'], 'b12L'], ['shot', 'Prendre une photo (caméra libre)', ['=t'], 'b2'], ['back', 'Regarder derrière', ['=b'], 'b11'], ['lookL', 'Regarder à gauche', ['=k'], ''], ['lookR', 'Regarder à droite', ['=l'], '']]],
  ['Éclairage et signaux', [['lights', 'Phares', ['=h'], 'b12'], ['high', 'Pleins phares', ['=j'], ''], ['indL', 'Clignotant gauche', ['Digit1'], ''], ['indR', 'Clignotant droit', ['Digit3'], ''], ['hazard', 'Feux de détresse', ['Digit2'], 'b8'], ['horn', 'Klaxon', ['=g'], 'b10']]],
  ['Partie', [['reset', 'Replacer la voiture', ['Backspace'], 'b8L'], ['menu', 'Pause', ['Escape'], 'b9']]],
];
/** All there is to know in simple driving: the first five are enough, the paddles and the handbrake are extras. */
export const ESSENTIAL = [['gas', 'Accélérer'], ['brake', 'Freiner, puis reculer'], ['left', 'Tourner à gauche'], ['right', 'Tourner à droite'], ['cam', 'Changer de vue'], ['menu', 'Pause']], EXTRA = [['up', 'Monter un rapport'], ['down', 'Descendre un rapport'], ['hand', 'Frein à main']];
export const SIMPLE = new Set([...ESSENTIAL, ...EXTRA].map((x) => x[0]));
const LIST = ACTIONS.flatMap((g) => g[1]), PAD = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'Stick gauche enfoncé', 'Stick droit enfoncé', 'Croix haut', 'Croix bas', 'Croix gauche', 'Croix droite', 'Guide'], PS = ['Croix', 'Rond', 'Carré', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'Stick gauche enfoncé', 'Stick droit enfoncé', 'Flèche haut', 'Flèche bas', 'Flèche gauche', 'Flèche droite', 'PS'], STICK = { 'a0-': 'Stick gauche ←', 'a0+': 'Stick gauche →', 'a1-': 'Stick gauche ↑', 'a1+': 'Stick gauche ↓', 'a2-': 'Stick droit ←', 'a2+': 'Stick droit →', 'a3-': 'Stick droit ↑', 'a3+': 'Stick droit ↓' };
const NAMES = { Space: 'Espace', Enter: 'Entrée', Backspace: 'Retour arrière', Escape: 'Échap', Tab: 'Tab', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite', AltLeft: 'Alt', Digit1: '1', Digit2: '2', Digit3: '3' };
export class Bindings {
  constructor() { this.user = load('keys', {}); this.labels = load('keylabels', {}); this.rebuild(); navigator.keyboard?.getLayoutMap?.().then((m) => { for (const [c, k] of m) this.labels[c] = k.toUpperCase(); this.onlabels?.(); }).catch(() => { this.guess(); }); if (!navigator.keyboard?.getLayoutMap) this.guess(); }
  /** Browsers without a layout API: French locale means AZERTY until a key press proves otherwise. */
  guess() { if (/^fr(-(FR|BE|LU|MC))?$/i.test(navigator.language || '')) for (const [c, k] of [['KeyW', 'Z'], ['KeyA', 'Q'], ['KeyQ', 'A']]) this.labels[c] ||= k; }
  rebuild() { this.keys = {}; this.pads = {}; this.long = new Set(); for (const [id, , k, p] of LIST) { const u = this.user[id] || {}; this.keys[id] = u.k ? [u.k] : k; this.pads[id] = u.p === undefined ? [].concat(p).filter(Boolean) : u.p ? [].concat(u.p) : []; for (const t of this.pads[id]) if (t.endsWith('L')) this.long.add(+t.slice(1, -1)); } }
  /** Bind a key or button to an action. The same input is taken away from any other action. */
  set(id, kind, token) { for (const [o] of LIST) if (o !== id) { if (kind === 'k' && this.keys[o].includes(token)) { const left = this.keys[o].filter((x) => x !== token); this.user[o] = { ...this.user[o], k: left[0] || 'none' }; } if (kind === 'p' && this.pads[o].includes(token)) this.user[o] = { ...this.user[o], p: this.pads[o].filter((x) => x !== token) }; } this.user[id] = { ...this.user[id], [kind]: token }; save('keys', this.user); this.rebuild(); }
  reset() { this.user = {}; save('keys', {}); this.rebuild(); }
  /** Learn what is printed on a key when the browser cannot tell. */
  learn(e) { if (/^Key[A-Z]$/.test(e.code) && /^[a-z]$/i.test(e.key)) { const l = e.key.toUpperCase(); if (this.labels[e.code] !== l) { this.labels[e.code] = l; save('keylabels', this.labels); this.onlabels?.(); } } }
  keyName(t) { if (!t || t === 'none') return '—'; if (t[0] === '=') return t.slice(1).toUpperCase(); return NAMES[t] || this.labels[t] || t.replace(/^(Key|Digit|Numpad)/, ''); }
  padName(t) { return !t ? '—' : STICK[t] || (this.sony ? PS : PAD)[parseInt(t.slice(1), 10)] + (t.endsWith('L') ? ' (long)' : ''); }
  key(id) { return this.keyName(this.keys[id][0]); }
  pad(id) { return this.padName(this.pads[id][0]); }
  static token(e) { return e.code; }
}
