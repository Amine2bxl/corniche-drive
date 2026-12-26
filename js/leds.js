// Cabin lighting: six circuits of diodes. Each circuit is a line of light in car space, mirrored on the other side, that reaches the materials around it by distance, angle and roughness (CABIN in core.js).
import { THREE, G } from './core.js';
export const ZONES = [{ id: 'dash', n: 'Sous la planche de bord' }, { id: 'feet', n: 'Pieds' }, { id: 'door', n: 'Portières' }, { id: 'seat', n: 'Sous les sièges' }, { id: 'console', n: 'Console centrale' }, { id: 'line', n: 'Filets décoratifs' }];
export const ANIM = [{ id: 'fixe', n: 'Fixe' }, { id: 'respire', n: 'Respiration' }, { id: 'vague', n: 'Vague' }, { id: 'moteur', n: 'Régime moteur' }, { id: 'arc', n: 'Arc-en-ciel' }];
export const WHEN = [{ id: 'auto', n: 'À la tombée du jour' }, { id: 'oui', n: 'Toujours' }, { id: 'non', n: 'Éteint' }];
/** Ends of each line (left half of the car), the way it shines, its strength. Metres. */
const LINES = {
  rs6: { dash: [[.08, .655, .60], [.68, .655, .58], [0, -1, -.25], 1], feet: [[.20, .57, .84], [.56, .57, .84], [0, -1, -.2], .9], door: [[.715, .64, .52], [.66, .64, -.25], [-.8, -.6, 0], .55], seat: [[.18, .43, .16], [.56, .43, .16], [0, -1, .55], .8], console: [[.15, .60, .50], [.15, .60, -.30], [.75, -.65, 0], .45], line: [[.12, .905, .58], [.70, .905, .10], [-.2, -.2, -1], .22] },
  svj: { dash: [[.10, .485, .62], [.62, .485, .60], [0, -1, -.25], 1], feet: [[.20, .40, .84], [.54, .40, .84], [0, -1, -.2], .9], door: [[.635, .43, .48], [.62, .43, -.10], [-.8, -.6, 0], .55], seat: [[.16, .25, .14], [.56, .25, .14], [0, -1, .55], .8], console: [[.19, .43, .50], [.19, .43, -.20], [.75, -.65, 0], .45], line: [[.14, .655, .56], [.68, .605, .10], [-.2, -.2, -1], .22] },
};
/** Hexadecimal colour to linear light. */
const lin = (h) => { const n = parseInt(String(h || '#000').slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); };
const hue = (t) => [0, 1, 2].map((k) => { const x = Math.min(1, Math.max(0, Math.abs(((t + k / 3) % 1 + 1) % 1 * 6 - 3) - 1)); return x * x * (3 - 2 * x); });
/** What each circuit should show: six linear colours. c: configuration, base: colour chosen for the whole cabin or null, t: seconds, rev: engine speed over its limit, dusk: 0 by day, 1 at night. */
export function colours(c, base, t, rev = 0, dusk = 1) {
  const on = c.ledWhen === 'non' ? 0 : c.ledWhen === 'oui' ? 1 : dusk, all = (c.ledI ?? 70) / 100, w = .15 + (c.ledSpeed ?? 40) / 100 * 1.6, apart = c.ledZ === 'zones';
  return ZONES.map((z, i) => {
    let rgb = lin(apart ? c['led_' + z.id] || base : base), k = all * (apart ? (c['ledk_' + z.id] ?? 100) / 100 : 1); if (c.ledMode === 'respire') k *= .30 + .70 * (.5 - .5 * Math.cos(t * w * 2.2)) ** 1.4; else if (c.ledMode === 'vague') k *= .22 + .78 * Math.max(0, Math.cos(t * w * 2.4 - i * 1.05)) ** 2; else if (c.ledMode === 'moteur') { const r = Math.min(1, Math.max(0, rev)); k *= .35 + .9 * r; const h = Math.max(0, (r - .8) / .2); rgb = rgb.map((v, j) => v * (1 - h) + [1, .02, .01][j] * h); } else if (c.ledMode === 'arc' && (base || apart)) rgb = hue(t * w * .09 + i * .07); return rgb.map((v) => v * k * on);
  });
}
export class Leds {
  constructor(car) {
    this.car = car; this.t = 0; this.gain = .045; this.now = ZONES.map(() => [0, 0, 0]); this.L = LINES[car.type]; this.strips = []; if (car.type === 'svj') this.trace();
  }
  /** The RS6 model has its light guides. The Aventador gets two, laid on the real door card and dashboard. */
  trace() {
    const c = this.car, R = new THREE.Raycaster(), O = ['int|leather', 'int|gloss', 'int|metal'].flatMap((k) => c.parts[k] || []); for (const o of O) o.updateMatrixWorld(true); const hit = (p, d) => { R.set(new THREE.Vector3(...p), new THREE.Vector3(...d)); R.far = .6; return R.intersectObjects(O, false)[0]?.point; }, lay = (P, n) => { const Q = P.filter(Boolean); if (Q.length < 5) return; for (let r = 0; r < 2; r++) for (let i = 1; i < Q.length - 1; i++) Q[i].lerp(Q[i - 1].clone().add(Q[i + 1]).multiplyScalar(.5), .5); for (const q of Q) q.addScaledVector(n, .0015); const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Q), Q.length * 4, .0024, 6), c.mats.amb); m.name = 'int|led'; c.body.add(m); this.strips.push(m); };
    for (const s of [1, -1]) lay(Array.from({ length: 13 }, (_, i) => hit([s * .45, .605, -.05 + i * .038], [s, 0, 0])), new THREE.Vector3(-s, 0, 0)); lay(Array.from({ length: 13 }, (_, i) => hit([-.60 + i * .036, .655, .25], [0, 0, 1])), new THREE.Vector3(0, 0, -1));
  }
  /** base: colour for the whole cabin. Colours glide to their new value instead of switching. */
  update(dt, base, rev, dusk) {
    this.t += dt; const c = this.car.cfg, to = colours(c, base, this.t, rev, dusk), k = 1 - Math.exp(-7 * dt), U = G; let sum = 0; const mean = [0, 0, 0];
    ZONES.forEach((z, i) => { const n = this.now[i], [a, b, d, s] = this.L[z.id]; for (let j = 0; j < 3; j++) { n[j] += (to[i][j] - n[j]) * k; if (n[j] < 1e-5) n[j] = 0; mean[j] += n[j] * s; sum += n[j]; } U.uLed.value[i].set(n[0] * s, n[1] * s, n[2] * s).multiplyScalar(this.gain); U.uLedA.value[i].set(...a); U.uLedB.value[i].set(...b); U.uLedD.value[i].set(...d).normalize(); });
    U.uLedOn.value = sum > 1e-4 ? 1 : 0; U.uAmb.value.setRGB(mean[0] * .0035, mean[1] * .0035, mean[2] * .0035); const l = this.now[5], m = this.car.mats.amb; m.emissive.setRGB(l[0], l[1], l[2]); m.emissiveIntensity = 1.5;
  }
}
