// Vehicle data for the driving simulation. Every value marked "published" comes from the maker or from a specialist sheet
// listed in docs/CONDUITE.md. Every other value is an engineering estimate, tuned against published performance figures.
export const RPM = 60 / (2 * Math.PI);

export const CARS = {
  rs6: {
    name: 'Audi RS 6 Avant',
    engine: {
      cyl: 8, litres: 3.996, idle: 650, red: 6600, limit: 6800, // cylinders and displacement published
      // 800 Nm from 2,050 to 4,500 rpm and 441 kW from 6,000 to 6,250 rpm are published, the ends of the curve are estimates
      curve: [[500, 300], [1000, 470], [1500, 660], [2050, 800], [4500, 800], [5200, 760], [6000, 702], [6250, 674], [6800, 590]],
      hp: 600, nm: 800, inertia: .36, fric: [38, 6, .8], pump: 24, // friction Nm: constant, per 1000 rpm, per (1000 rpm)²
      turbo: { base: .50, from: 1100, full: 2050, up: .42, down: .22 }, // share of torque without boost, spool time constants
      start: { crank: 230, time: .62, flare: 1350 },
    },
    gearbox: { type: 'converter', gears: [4.714, 3.143, 2.106, 1.667, 1.285, 1.0, .839, .667], reverse: 3.317, final: 3.204, eff: .915, stall: .0100, ratio0: 1.85, lock: 1150 }, // ratios published
    drive: { front: .40, min: .15, max: .70, lock: 95, rear: 'sport' }, // 40:60, up to 70 front and 85 rear: published
    body: { L: 2.93, a: 1.36, h: .55, tw: 1.66, J: 1.30, unsprung: 210 },
    tyre: { mu: [1.26, 1.27], kp: .092, ap: [.122, .112], sens: 2.0e-5, I: [1.75, 1.75] },
    brake: { max: 15500, bias: .62, mass: [11.5, 8.2], area: [.052, .040] }, // Nm for the whole car at full pressure; ceramic discs 440 and 370 mm published
    aero: { cd: .35, area: 2.42, cl: [.04, .06] },
    steer: { ratio: 13.0, max: .60, rear: .085, low: 60, high: 100 }, // 12.6 to 15.8:1 and all-wheel steering published
    susp: { f: [1.45, 1.55], z: .34, arb: 1.15, dive: .36, roll: .10 },
    limits: { creep: true, park: true, launch: 2600 },
  },
  svj: {
    name: 'Lamborghini Aventador SVJ',
    engine: {
      cyl: 12, litres: 6.498, idle: 900, red: 8500, limit: 8700,
      // 720 Nm at 6,750 rpm and 770 PS at 8,500 rpm are published
      curve: [[600, 330], [1000, 430], [2000, 535], [3000, 590], [4000, 628], [5000, 664], [6000, 706], [6750, 720], [7500, 700], [8000, 670], [8500, 636], [8800, 600]],
      hp: 770, nm: 720, inertia: .20, fric: [55, 7, .75], pump: 30, turbo: null,
      start: { crank: 260, time: 1.05, flare: 2500, warm: 420 },
    },
    // Ratios published. The overall final ratio is derived from the published top speed of each gear (76, 121, 163, 203, 249 km/h).
    gearbox: { type: 'isr', gears: [3.909, 2.438, 1.810, 1.458, 1.185, .967, .844], reverse: 2.929, final: 3.86, eff: .87, clutch: 1250 },
    drive: { front: .28, min: 0, max: .60, lock: 150, rear: 'lsd' }, // up to 60 % to the front axle: published
    body: { L: 2.70, a: 1.539, h: .445, tw: 1.70, J: 1.02, unsprung: 190, fluids: 100 }, // 43:57 published; the published 1,525 kg is a dry weight, so fuel, oil and coolant are added
    tyre: { mu: [1.34, 1.38], kp: .088, ap: [.112, .102], sens: 1.7e-5, I: [1.5, 2.2] },
    brake: { max: 12800, bias: .60, mass: [9.5, 8.6], area: [.048, .046] }, // 400 and 380 mm ceramic discs published
    aero: { cd: .36, area: 2.02, cl: [.34, .52], ala: { cd: -.05, cl: .30 } }, // ALA open: less drag, less downforce
    steer: { ratio: 12.5, max: .56, rear: .052, low: 55, high: 95 }, // rear-wheel steering published
    susp: { f: [2.15, 2.35], z: .42, arb: 1.0, dive: .30, roll: .16 },
    limits: { creep: false, park: false, launch: 4800 },
  },
};

// Driving modes. thr: pedal exponent (above 1 = calmer). shift: seconds. sharp: how hard the clutch or shift elements bite.
// up/down: gear map between economy (0) and full use of the revs (1). esc: system state chosen by the mode.
export const MODES = {
  rs6: [
    { id: 'comfort', n: 'Comfort', thr: 1.45, shift: .34, sharp: .35, map: .10, steer: .90, spring: .86, damp: .80, exh: .25, front: 0, vector: .35, esc: 'on' },
    { id: 'auto', n: 'Auto', thr: 1.20, shift: .26, sharp: .5, map: .30, steer: 1, spring: 1, damp: 1, exh: .45, front: 0, vector: .55, esc: 'on' },
    { id: 'dynamic', n: 'Dynamic', thr: .88, shift: .16, sharp: .8, map: .72, steer: 1.12, spring: 1.3, damp: 1.35, exh: 1, front: -.03, vector: 1, esc: 'on' },
    { id: 'rs1', n: 'RS1', thr: .95, shift: .18, sharp: .75, map: .60, steer: 1.08, spring: 1.12, damp: 1.15, exh: 1, front: 0, vector: .8, esc: 'on', custom: true },
    { id: 'rs2', n: 'RS2', thr: .80, shift: .14, sharp: .9, map: .85, steer: 1.15, spring: 1.35, damp: 1.45, exh: 1, front: -.05, vector: 1, esc: 'sport', custom: true },
  ],
  svj: [
    { id: 'strada', n: 'Strada', thr: 1.40, shift: .22, sharp: .35, map: .18, steer: .94, spring: .92, damp: .85, exh: .35, front: .12, vector: 0, esc: 'on' },
    { id: 'sport', n: 'Sport', thr: 1.0, shift: .12, sharp: .7, map: .62, steer: 1.05, spring: 1.08, damp: 1.1, exh: .8, front: -.18, vector: 0, esc: 'sport' }, // most torque to the rear: published
    { id: 'corsa', n: 'Corsa', thr: .82, shift: .05, sharp: 1, map: 1, steer: 1.12, spring: 1.28, damp: 1.35, exh: 1, front: -.08, vector: 0, esc: 'sport', manual: true }, // manual only: published
    { id: 'ego', n: 'Ego', thr: 1.0, shift: .10, sharp: .8, map: .7, steer: 1.05, spring: 1, damp: 1.05, exh: 1, front: -.08, vector: 0, esc: 'sport', custom: true },
  ],
};
/** What the driver may set in the configurable modes, each borrowed from the fixed ones. */
export const CUSTOM = { drive: ['thr', 'shift', 'sharp', 'map', 'exh'], chassis: ['spring', 'damp', 'front', 'vector'], steering: ['steer'] };
export function modeFor(type, id, custom = {}) {
  const L = MODES[type], m = L.find((x) => x.id === id) || L[0]; if (!m.custom || !custom[m.id]) return m; const out = { ...m };
  for (const k in CUSTOM) { const src = L.find((x) => x.id === custom[m.id][k] && !x.custom); if (src) for (const f of CUSTOM[k]) out[f] = src[f]; } return out;
}
export const interp = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, p] = T[i - 1], [b, q] = T[i]; return p + (q - p) * (x - a) / (b - a); } return T[T.length - 1][1]; };
