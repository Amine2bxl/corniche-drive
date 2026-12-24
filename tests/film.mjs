// The film from the garage to Monaco, the question asked in slow motion, and the wheel handed over: with a gamepad, the keyboard, then the mouse.
//   node tests/film.mjs rs6|svj        about a minute
import { open } from './site.mjs';
const car = process.argv[2] || 'rs6', S = await open({ car }), { p, J, ok, tap } = S, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await p.click('#enter');
const P = (sec, ax = [], b = {}) => J(([n, ax, b]) => { pad(ax, b); B(n); }, [Math.max(1, Math.round(sec * 60)), ax, b]), hit = async (b) => { await P(.02, [], { [b]: 1 }); await P(.02); };
const st = () => J(() => { const I = app.intro, d = app.drive, v = d.v, vis = (id) => { const e = document.getElementById(id); return !e.closest('[hidden]') && getComputedStyle(e).visibility !== 'hidden'; }; return { ph: I.phase, mode: app.mode, z: I.z, k: I.k, i: I.i, kmh: v.kmh, s: v.P.s, lat: v.P.lat, sel: v.box?.sel, cam: d.rig.id, shot: d.rig.shotName, slow: app.post.fx.slow, pitch: app.audio.pitch ?? 1, hud: vis('hud'), ask: vis('ask'), door: app.garage.dk, x: app.car.root.position.z - app.GP.z, on: v.engine?.state }; });
const until = async (ph, max = 14) => { const seen = new Set(); let far = 0, s; for (let t = 0; t < max; t += .25) { s = await st(); if (s.ph === ph) break; if (s.ph === 'cut') { await sleep(100); await J(() => B(1)); t -= .25; } else await J(() => B(15)); if (s.ph === 'road') { seen.add(s.shot); far = Math.max(far, s.kmh); } } return { ...s, seen: [...seen], far }; };
const steps = (n) => J((n) => { const v = app.drive.v, a = v.P.s; B(n); return Math.abs(v.P.s - a); }, n);

// gamepad, the whole film
await P(.05); await hit(9); let s = await st(); ok('Start leaves the garage as a film', s.ph === 'room' && !s.hud, s.ph);
await P(2.4); const a = await st(); await P(2.8); const b = await st(); ok('the engine is running and the doors open before the car moves', a.on !== 'off' && a.door > .4 && a.z < .01 && b.door === 1, `doors ${a.door.toFixed(2)}, car ${a.z.toFixed(2)} m, then ${b.z.toFixed(1)} m`); ok('the car rolls out by itself, wheels turning', b.x > 3 && await J(() => Math.abs(app.car.wheels[0].spin.rotation.x) > 5));
ok('the camera stays out of the car and above the floor', await J(() => { const c = app.camera.position, r = app.car.root.position; return c.y > r.y + .2 && (Math.abs(c.x - r.x) > 1.1 || Math.abs(c.z - r.z) > 2.6); }));
s = await until('ask'); ok('in Monaco the car drives itself, filmed from several places', s.seen.length >= 4 && s.far > 35 && s.mode === 'drive', `${s.seen.join(' ')}, ${s.far.toFixed(0)} km/h`); ok('it keeps its lane', Math.abs(Math.abs(s.lat) - 1.9) < 1.2, s.lat.toFixed(1));
await P(1); const real = await steps(60); s = await st(); ok('the question stops time, blurs the picture and lowers the sound', s.ask && s.slow > .95 && real < 1.6 && real > .1 && s.pitch < .5, `${real.toFixed(2)} m in a second, blur ${s.slow.toFixed(2)}, pitch ${s.pitch.toFixed(2)}`);
await hit(15); const i1 = (await st()).i; await hit(15); await hit(15); const i0 = (await st()).i; await hit(15); ok('the D-pad goes through the three answers', i1 === 1 && i0 === 0 && (await st()).i === 1 && await J(() => document.activeElement.textContent.startsWith('30')));
await hit(0); await P(.05); s = await st(); ok('A takes the wheel at 30 km/h', s.ph === 'out' && Math.abs(s.kmh - 30) < 3 && s.hud, `${s.kmh.toFixed(1)} km/h`); await P(2.4); s = await st(); ok('time is back, the speed is held until a pedal is touched', s.ph === null && s.slow === 0 && s.pitch === 1 && Math.abs(s.kmh - 30) < 5 && s.cam !== 'cine', `${s.kmh.toFixed(1)} km/h, view ${s.cam}`);
await P(1.6, [], { 7: .8 }); const v1 = (await st()).kmh; ok('the player drives', v1 > 40, `${v1.toFixed(0)} km/h`); await P(2.5, [], { 6: 1 }); await P(1.2); ok('and stops', (await st()).kmh < 2);

// keyboard, film skipped, from rest
const garage = async () => { await J(() => app.toGarage()); await J(() => { window.PAD = null; B(2); }); s = await st(); }; await garage(); ok('back in the garage the doors are closed and the car is parked', s.mode === 'garage' && s.door === 0 && Math.abs(s.x) < .01 && s.ph === null);
await J(() => { app.leave(); B(30); }); await tap('Enter'); s = await until('ask', 6); ok('Enter skips to the question', s.ph === 'ask'); await J(() => B(40)); await tap('Digit1'); await J(() => B(120)); s = await st(); ok('1 gives a car at rest, engine idling, in its lane', s.ph === null && s.kmh < .5 && s.on === 'running' && s.sel === 'D' && Math.abs(Math.abs(s.lat) - 1.9) < .2, `${s.kmh.toFixed(1)} km/h ${s.on} ${s.sel}`);
await p.keyboard.down('KeyW'); await J(() => B(150)); await p.keyboard.up('KeyW'); ok('it drives off with the accelerator alone', (await st()).kmh > 20);

// mouse, 70 km/h
await garage(); await J(() => { app.leave(); B(10); app.intro.skip = true; B(2); }); s = await until('ask', 6); await J(() => B(30)); await p.evaluate(() => document.querySelectorAll('#ask-l button')[2].click()); await J(() => B(3)); s = await st(); ok('a click on 70 km/h hands over a moving car', Math.abs(s.kmh - 70) < 4, `${s.kmh.toFixed(1)} km/h, ${await J(() => app.drive.v.gearLabel)}`); await J(() => B(90)); s = await st(); ok('still at speed, in its lane, on the wheels', s.kmh > 55 && Math.abs(Math.abs(s.lat) - 1.9) < 1.3 && s.sel === 'D', `${s.kmh.toFixed(0)} km/h, ${s.lat.toFixed(1)} m`);

// turned off in the settings
await garage(); await J(async () => { app.ui.act('film'); await app.leave(); }); s = await st(); ok('the film can be turned off', s.mode === 'drive' && s.ph === null && s.kmh < .1 && s.hud); await J(() => app.ui.act('film'));
await S.end();
