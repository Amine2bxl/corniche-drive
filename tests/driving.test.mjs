// Driving behaviour of both cars, tests A to G of the brief: start-up, acceleration, upshifts, downshifts, braking, launch, stability control.
import test from 'node:test'; import assert from 'node:assert/strict'; import { load } from './helpers.mjs'; import { car, roll, drive, I } from './flat.mjs';
const { CARS, MODES } = await load('js/sim/specs.js'); const G = 9.81, near = (x, a, b, what) => assert.ok(x >= a && x <= b, `${what}: ${typeof x === 'number' ? x.toFixed(3) : x}, expected ${a} to ${b}`);
const sprint = (v, marks, T = 30) => { const m = {}; drive(v, I({ throttle: 1 }), T, (t) => { for (const k of marks) if (!m[k] && v.kmh >= k) m[k] = t; if (marks.every((k) => m[k])) return false; }); return m; };

for (const type of ['rs6', 'svj']) {
  const S = CARS[type], svj = type === 'svj', sporty = svj ? 'sport' : 'dynamic', calm = svj ? 'strada' : 'comfort';

  test(`${type} A: ignition, starter, idle, revving and shutdown`, () => {
    const v = car(type, { warm: false }); assert.equal(v.engine.state, 'off'); drive(v, I({ throttle: 1 }), 1); assert.equal(v.rpm, 0, 'throttle on a dead engine'); assert.ok(v.speed < .05);
    assert.match(v.button(0), /frein/); assert.equal(v.engine.state, 'ignition'); drive(v, I({ brake: 1 }), .3); assert.equal(v.button(1), ''); assert.equal(v.engine.state, 'starting');
    let crank = 0, flare = 0; const seen = new Set(); drive(v, I({ brake: 1 }), 3, (t, _, ev) => { ev.forEach((e) => seen.add(e)); if (v.engine.state === 'starting' && !v.engine.fired) crank = Math.max(crank, v.rpm); flare = Math.max(flare, v.rpm); }); near(crank, 150, 400, 'cranking speed'); near(flare, S.engine.idle * 1.3, S.engine.idle * 3, 'start-up flare'); const warm = S.engine.start.warm || 0; near(v.rpm, S.engine.idle * .93 + warm * .2, S.engine.idle * 1.07 + warm, 'idle just after a cold start'); if (warm) { drive(v, I({ brake: 1 }), 12); near(v.rpm, S.engine.idle * .93, S.engine.idle * 1.07, 'warm idle'); } for (const e of ['starter', 'fire', 'running']) assert.ok(seen.has(e), e + ' event');
    let t80 = 0; drive(v, I({ brake: 1, throttle: 1 }), 1.6, (t) => { if (!t80 && v.rpm > S.engine.red * .8) t80 = t; }); near(t80, .3, 1.2, 'time to rev to 80 %'); assert.ok(v.rpm < S.engine.limit * 1.02, 'limiter'); drive(v, I({ brake: 1 }), 3.5); near(v.rpm, S.engine.idle * .9, S.engine.idle * 1.1, 'back to idle'); assert.ok(v.speed < .05, 'the car must not move in neutral');
    assert.equal(v.button(1), ''); drive(v, I({ brake: 1 }), 2); assert.equal(v.engine.state, 'off'); assert.equal(v.rpm, 0);
  });

  test(`${type} A: selector protections`, () => {
    const v = car(type, { warm: false }); assert.equal(v.select('D'), false, 'drive with a dead engine'); v.button(1); drive(v, I({ brake: 1 }), 2.5); drive(v, I({}), .3); assert.equal(v.select('D'), false, 'drive without the brake'); assert.match(v.box.why, /frein/); drive(v, I({ brake: 1 }), .3); assert.equal(v.select('D'), true);
    drive(v, I({ throttle: .6 }), 4); assert.ok(v.kmh > 20); assert.equal(v.select('R'), false, 'reverse while moving forward'); assert.equal(v.select('P'), false, 'park while moving'); assert.ok(v.gear > 0);
    drive(v, I({ brake: .5 }), 6); assert.ok(v.speed < .05, 'stopped'); assert.ok(v.gear === 1, 'holding the brake must never engage reverse'); assert.equal(v.select('R'), true); assert.equal(v.gearLabel, 'R'); drive(v, I({ throttle: .35 }), 2.5); assert.ok(v.vx < -.8, 'reverse goes backwards'); assert.equal(v.gear, -1);
  });

  test(`${type} B: acceleration matches the published figures and follows the pedal`, () => {
    const m = sprint(car(type, { mode: sporty }), [100, 200]); near(m[100], svj ? 2.7 : 3.3, svj ? 3.3 : 3.9, '0-100 without launch control'); near(m[200], svj ? 7.8 : 11, svj ? 9.4 : 13, '0-200');
    const d = [.2, .5, 1].map((p) => { const v = car(type, { mode: sporty }); drive(v, I({ throttle: p }), 5); return v.kmh; }); assert.ok(d[0] < d[1] * .75 && d[1] < d[2] * .85, 'speed after 5 s at 20, 50 and 100 %: ' + d.map((x) => x.toFixed(0))); assert.ok(d[0] > 8, 'a small throttle opening moves the car: ' + d[0].toFixed(0));
    const v = roll(car(type, { mode: sporty }), 100, 3); v.auto = false; v.manT = 0; drive(v, I({ throttle: .8 }), 1); const top = v.vx; let hold = -99; drive(v, I({}), 2, (t) => { if (t > .3) hold = Math.max(hold, v.ax); }); assert.ok(hold < 0, 'no drive after lifting off'); near((top - v.vx) / 2 / G, .08, .35, 'engine braking in third (g)');
    const low = roll(car(type), 100, 3), high = roll(car(type), 100, 6); for (const x of [low, high]) { x.auto = false; x.manT = 0; drive(x, I({}), 1.5); } assert.ok(low.vx < high.vx - .3, 'engine braking depends on the gear');
  });

  test(`${type} B: engine speed is tied to the wheels by the ratio`, () => {
    for (const [kmh, g] of [[60, 2], [100, 3], [150, 5]]) { const v = roll(car(type), kmh, g); v.auto = false; v.manT = 0; drive(v, I({ throttle: .4 }), 1.2); const want = v.shaft * v.box.ratio(g) * 60 / (2 * Math.PI); assert.equal(v.gear, g); near(v.rpm / want, .985, 1.03, `gear ${g} at ${kmh} km/h`); }
  });

  test(`${type} C: upshift: ${svj ? 'drive is cut, the revs fall, the clutch kicks' : 'drive continues while the revs fall'}`, () => {
    const v = roll(car(type, { mode: svj ? 'corsa' : 'dynamic' }), 95, 3); v.auto = false; v.manT = 0; drive(v, I({ throttle: 1 }), 1.2); const r0 = v.rpm, a0 = v.ax; assert.equal(v.paddle(1), true); assert.equal(v.gear, 3, 'the gear must not change at once'); let min = 99, peak = -99, tg = 0, open = false; const ev = []; drive(v, I({ throttle: 1 }), .6, (t, _, e) => { ev.push(...e); min = Math.min(min, v.ax); if (tg) peak = Math.max(peak, v.ax); if (!tg && v.gear === 4) tg = t; if (v.gear === 0) open = true; });
    near(tg, .015, .16, 'time to the new gear'); near(v.rpm / r0, S.gearbox.gears[3] / S.gearbox.gears[2] * .95, S.gearbox.gears[3] / S.gearbox.gears[2] * 1.12, 'revs fall with the ratio'); assert.ok(ev.includes('upstart') && ev.includes('up'));
    if (svj) { assert.ok(open, 'the single clutch box passes through neutral'); assert.ok(min < a0 * .55, `torque interruption: ${min.toFixed(1)} from ${a0.toFixed(1)}`); assert.ok(peak > v.ax * 1.15, `clutch engagement kick: ${peak.toFixed(1)} settling at ${v.ax.toFixed(1)}`); } else { assert.ok(!open, 'the converter box never leaves the drive open'); assert.ok(min > a0 * .72, `drive keeps coming: ${min.toFixed(1)} from ${a0.toFixed(1)}`); }
  });

  test(`${type} D: downshift: revs rise, over-rev refused, one shift at a time`, () => {
    const v = roll(car(type, { mode: svj ? 'corsa' : 'dynamic' }), 110, 5); v.auto = false; v.manT = 0; drive(v, I({}), .3); const r0 = v.rpm; assert.equal(v.paddle(-1), true); assert.equal(v.paddle(-1), false, 'second request during the shift'); assert.ok(v.queue, 'it waits its turn'); v.queue = null; const ev = []; drive(v, I({}), .7, (t, _, e) => { ev.push(...e); }); assert.equal(v.gear, 4); near(v.rpm / r0, 1.1, 1.45, 'revs rise'); assert.ok(ev.includes('down'));
    const w = roll(car(type), svj ? 190 : 160, 4); w.auto = false; w.manT = 0; drive(w, I({}), .3); let n = 0; while (n++ < 6) { w.paddle(-1); drive(w, I({}), .6); } assert.ok(w.gear >= 3, `gear ${w.gear}`); assert.match(w.box.why, /haut/); assert.ok(w.rpm < S.engine.limit, 'never over the limit');
    const u = roll(car(type), 30, 3); u.auto = false; u.manT = 0; drive(u, I({ brake: .35 }), 4); assert.equal(u.gear, 1, 'manual mode still drops to first at a stop'); assert.equal(u.engine.state, 'running', 'no stall');
  });

  test(`${type} C/D: automatic mode, calm and sporty maps, kickdown`, () => {
    const at = (mode, p) => { const v = car(type, { mode }); let up = 0; drive(v, I({ throttle: p }), 14, (t, _, e) => { if (!up && e.includes('up')) { up = v.kmh; return false; } }); return up; }; const a = at(calm, .3), b = at(sporty, .3); assert.ok(a > 5 && b > a * 1.15, `first upshift at ${a.toFixed(0)} km/h calm and ${b.toFixed(0)} km/h sporty`);
    const v = roll(car(type, { mode: calm }), 80, svj ? 5 : 7); drive(v, I({ throttle: .2 }), 1.5); const g0 = v.gear; drive(v, I({ throttle: 1 }), 1.2); assert.ok(v.gear <= g0 - 2, `kickdown from ${g0} to ${v.gear}`);
    const c = roll(car(type, { mode: calm }), 110, 4); let last = 4, n = 0; drive(c, I({ throttle: .25 }), 25, () => { if (c.gear && c.gear !== last) { last = c.gear; n++; } }); assert.ok(n < 7, `gear hunting: ${n} changes in 25 s`);
  });

  test(`${type} E: braking: normal, hard, ABS, locked wheels, handbrake`, () => {
    const stop = (p, abs = true) => { const v = roll(car(type), 100, 4); v.absOn = abs; drive(v, I({}), .05); const z = v.z, v0 = v.vx; let peak = 0, dive = 0, front = 0, lock = 0, act = 0; const f0 = (v.load[0] + v.load[1]) / (v.load[0] + v.load[1] + v.load[2] + v.load[3]); const T = drive(v, I({ brake: p }), 14, (t) => { peak = Math.min(peak, v.gz); dive = Math.max(dive, v.pitch); front = Math.max(front, (v.load[0] + v.load[1]) / (v.load.reduce((a, b) => a + b, 0) + 1)); if (v.vx > 5) { lock += v.w.some((w) => w === 0); act += v.abs; } return v.vx > .15; }); return { d: (v.z - z) * (27.778 / v0) ** 2, peak: -peak, dive, front, f0, lock, act, T, v }; };
    const n = stop(.3), h = stop(1), k = stop(1, false); near(n.peak, .22, .75, 'normal braking (g)'); assert.equal(n.act, 0, 'no ABS in normal braking'); near(h.d, svj ? 28.5 : 32, svj ? 34 : 39, 'emergency stop from 100 km/h (m)'); assert.ok(h.act > 20, 'ABS works in an emergency stop'); assert.equal(h.lock, 0, 'no locked wheel with ABS'); assert.ok(k.lock > 20, 'wheels lock without ABS'); assert.ok(k.d > h.d * 1.04, `locked ${k.d.toFixed(1)} m, ABS ${h.d.toFixed(1)} m`); assert.ok(h.dive > .006, 'nose dive'); assert.ok(h.front > h.f0 + .10, `load moves forward: ${h.f0.toFixed(2)} to ${h.front.toFixed(2)}`);
    drive(h.v, I({ brake: 1 }), 2); assert.ok(h.v.speed < .02 && h.v.gear === 1, 'stays still, still in first'); const v = roll(car(type), 60, 3); let rear = 0; drive(v, I({ hand: 1 }), 1.2, () => { rear += v.w[2] === 0 && v.w[3] === 0 && v.w[0] > 5; }); assert.ok(rear > 30, 'the handbrake locks the rear wheels only'); const press = roll(car(type), 100, 4); drive(press, I({ brake: 1 }), .02); assert.ok(press.press < .6, 'pressure builds up progressively');
  });

  test(`${type} F: launch control`, () => {
    const ok = svj ? ['corsa', 'off'] : ['dynamic', 'sport']; const bad = car(type, { mode: calm }); drive(bad, I({ brake: 1, throttle: 1 }), 2); assert.equal(bad.launch, 'off'); assert.match(bad.lc.why, /requis/, 'says which condition is missing'); assert.ok(bad.speed < .1);
    const go = (use) => { const v = car(type, { mode: ok[0], esc: ok[1] }); drive(v, I({ brake: 1 }), .3); const seen = []; if (use) { drive(v, I({ brake: 1, throttle: 1 }), 2.6, (t, _, e) => { seen.push(...e); }); assert.equal(v.launch, 'ready'); near(v.rpm, S.limits.launch * .84, S.limits.launch * 1.06, 'held engine speed'); assert.ok(v.speed < .3, 'held by the brakes'); assert.ok(seen.includes('lcarm') && seen.includes('lcready')); } let t100 = 0, a = 0, slip = 0; const auto = !v.auto; drive(v, I({ throttle: 1 }), 8, (t) => { if (auto && v.rpm > S.engine.red * .97 && !v.box.shifting) v.paddle(1); a = Math.max(a, v.gz); if (v.vx > 5) slip = Math.max(slip, ...v.kap); if (v.kmh > 100) { t100 = t; return false; } }); return { t100, a, slip }; };
    const L = go(true), N = go(false); near(L.t100, svj ? 2.45 : 3.05, svj ? 3.0 : 3.6, '0-100 with launch control'); assert.ok(L.t100 < N.t100, `launch ${L.t100.toFixed(2)} s, plain ${N.t100.toFixed(2)} s`); assert.ok(L.a < 1.5, `no impulse: ${L.a.toFixed(2)} g`); assert.ok(L.slip < .45, `wheel slip under control: ${L.slip.toFixed(2)}`);
  });

  test(`${type} G: stability control on, sport and off`, () => {
    const run = (esc) => { const v = roll(car(type, { mode: sporty, esc }), 90, 3); let b = 0, a = 0, k = 0, act = 0; drive(v, (t) => I({ steer: t < .3 ? 0 : t < .9 ? 1 : t < 1.6 ? -1 : 0, throttle: 0 }), 4, () => { b = Math.max(b, Math.abs(Math.atan2(v.vy, Math.max(v.vx, 1)))); a = Math.max(a, Math.abs(v.ay)); k = Math.max(k, ...v.kap); act += v.escOn; }); return { b: b * 57.3, a: a / G, k, act }; };
    const on = run('on'), sp = run('sport'), off = run('off'); assert.ok(on.act > 20, 'intervenes when on'); assert.equal(off.act, 0, 'never intervenes when off'); assert.ok(on.b < 14, `on: ${on.b.toFixed(1)}° of slip`); assert.ok(off.b > on.b * 1.25, `off: ${off.b.toFixed(1)}°, on: ${on.b.toFixed(1)}°`); assert.ok(sp.b >= on.b * .9 && sp.b <= off.b * 1.1, `sport: ${sp.b.toFixed(1)}°`); assert.ok(off.a < 1.6, `grip has a limit: ${off.a.toFixed(2)} g`);
    const burn = (esc) => { const v = car(type, { mode: sporty, esc }); let k = 0; drive(v, I({ throttle: 1, steer: .6 }), 2.5, () => { if (v.speed > 2) k = Math.max(k, ...v.kap); }); return k; }; assert.ok(burn('off') > burn('on') * 1.5, `wheelspin off ${burn('off').toFixed(2)}, on ${burn('on').toFixed(2)}`);
  });

  test(`${type}: every mode changes the car`, () => {
    const keys = ['thr', 'shift', 'steer', 'spring', 'damp', 'exh', 'esc', 'front']; for (const m of MODES[type]) for (const k of keys) assert.ok(k in m, `${m.id}.${k}`); const L = MODES[type]; for (let i = 1; i < L.length; i++) assert.ok(keys.filter((k) => L[i][k] !== L[i - 1][k]).length >= 5, `${L[i].id} is almost the same as ${L[i - 1].id}`);
    const pitch = (mode) => { const v = roll(car(type, { mode }), 100, 4); let p = 0; drive(v, I({ brake: 1 }), 1.2, () => { p = Math.max(p, v.pitch); }); return p; }; assert.ok(pitch(calm) > pitch(svj ? 'corsa' : 'dynamic') * 1.2, 'softer suspension dives more'); const pull = (mode) => { const v = car(type, { mode, esc: 'on' }); drive(v, I({ throttle: .4 }), 3); return v.kmh; }; assert.ok(pull(sporty) > pull(calm) * 1.08, 'throttle map');
  });

  test(`${type}: same result at any frame rate`, () => {
    const end = (fps) => { const v = car(type, { mode: sporty }); drive(v, (t) => I({ throttle: t < 4 ? 1 : 0, brake: t > 5 ? .6 : 0, steer: t > 2 && t < 3 ? .1 : 0 }), 6, null, 1 / fps); return v; }; const a = end(240), b = end(60), c = end(27); near(Math.abs(a.z - b.z), 0, .8, '240 and 60 frames/s'); near(Math.abs(a.z - c.z), 0, 1.6, '240 and 27 frames/s'); const v = car(type); drive(v, I({ throttle: .5 }), 2); assert.ok(v.view.z <= v.z && v.view.z >= v.prev.z, 'the drawn pose lies between two steps');
  });

  test(`${type}: stable on ice-cold numbers: no NaN with wild input`, () => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; const v = car(type, { mode: sporty, esc: 'off' }); drive(v, () => I({ throttle: rnd() > .4 ? rnd() : 0, brake: rnd() > .7 ? rnd() : 0, steer: rnd() * 2 - 1, hand: rnd() > .9 ? 1 : 0 }), 40, () => { if (rnd() > .99) v.paddle(rnd() > .5 ? 1 : -1); if (rnd() > .997) v.nextMode(); assert.ok(Number.isFinite(v.x + v.z + v.yaw + v.rpm + v.pitch), 'NaN'); assert.ok(v.speed < 110 && Math.abs(v.r) < 12, `speed ${v.speed}, yaw ${v.r}`); });
  });
}

for (const type of ['rs6', 'svj']) test(`${type}: a stop in D never stalls the engine, whatever the braking`, () => {
  for (const mode of type === 'svj' ? ['strada', 'sport'] : ['comfort', 'dynamic']) for (const top of [25, 75, 160]) for (const brake of [.25, .6, 1]) for (const coast of [0, 1.5]) {
    const v = car(type, { mode }); v.auto = true; v.select('D'); drive(v, I({ throttle: 1 }), 20, (t, c) => c.kmh < top, 1 / 60); drive(v, I({}), coast, null, 1 / 60); let low = 9e9; drive(v, I({ brake }), 8, (t, c) => { low = Math.min(low, c.engine.rpm); }, 1 / 60); assert.ok(v.engine.running && low > v.D.idle * .6, `${mode} from ${top} km/h, brake ${brake}: ${v.engine.state}, lowest ${low.toFixed(0)} rpm`);
  }
});

for (const type of ['rs6', 'svj']) test(`${type}: a paddle pulled during a shift is kept and served right after it`, () => {
  const v = car(type, { mode: type === 'svj' ? 'sport' : 'dynamic' }); v.auto = false; roll(v, 90, 4); drive(v, I({ throttle: .3 }), .4); assert.ok(v.paddle(-1)); drive(v, I({ throttle: .3 }), .03); assert.ok(v.box.busy); v.paddle(1); assert.notEqual(v.box.to, 5); drive(v, I({ throttle: .3 }), 1.2); assert.equal(v.box.gear, 4);
});
