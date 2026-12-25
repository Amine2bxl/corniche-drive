// The start in two steps, with the game running by itself: the garage first, Monaco behind it.   node tests/start.mjs [leave|swap|lost]
import { open } from './site.mjs';
const what = process.argv[2] || 'leave', S = await open({ early: true, live: true, lost: what === 'lost' ? /world\/terrain/ : null }), { J, ok } = S, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, s = 60) => { const t = Date.now(); while (!(await J(f))) { if (Date.now() - t > s * 1000) return false; await wait(100); } return true; };
ok('the garage opens before Monaco', await J(() => app.ready && !app.world && !app.drive && Object.keys(app.cars).length === 1));
await J(() => document.getElementById('enter').click()); ok('the garage is on screen', await until(() => app.ui.entered && !document.getElementById('garage').hidden));
if (what === 'leave') {
  await J(() => app.leave('port')); await wait(700); await J(() => document.getElementById('film-skip').click());
  ok('leaving at once shows how far Monaco is', await until(() => app.mode === 'drive' || /Monaco arrive, \d+ %/.test(document.getElementById('film-card').textContent), 20));
  ok('then the road', await until(() => app.mode === 'drive' && app.drive.v, 90)); ok('the message is gone', await J(() => !document.getElementById('film').classList.contains('wait')));
  ok('no haze left', await J(() => app.scene ? app.scene.fog.density > 0 : app.sky.mist === 0)); await until(() => app.intro.phase === 'ask' || app.intro.phase === 'road', 30); await J(() => { app.intro.skip = true; }); ok('the question comes', await until(() => app.intro.phase === 'ask', 40));
  await J(() => app.intro.choose(1)); ok('the player has the wheel', await until(() => !app.intro.on, 60)); await J(() => app.all); ok('the rest is loaded while driving', await J(() => Object.keys(app.cars).length === 2 && app.mode === 'drive'));
  await J(() => app.toGarage()); ok('back in the garage', await J(() => app.mode === 'garage'));
} else if (what === 'swap') {
  await J(() => { document.getElementById('b-menu').click(); }); await wait(300); ok('the settings open without Monaco', await J(() => !document.getElementById('menu').hidden && document.getElementById('sheet').textContent.length > 20)); await S.p.keyboard.press('Escape'); await wait(300);
  await J(() => document.getElementById('c-svj').click()); ok('the other car comes when asked for', await until(() => app.carId === 'svj' && app.car.type === 'svj', 60)); ok('Monaco still arrives', await J(() => app.all.then(() => !!app.drive && app.sky.mist < 1)));
  ok('out of the haze', await until(() => app.sky.mist === 0, 40)); await J(() => app.toDrive('port')); ok('the road with the other car', await J(() => app.mode === 'drive' && app.car.type === 'svj'));
} else {
  ok('the failure is reported', await J(() => app.all.then(() => false, () => true))); ok('the garage goes on', await J(() => app.mode === 'garage' && !document.getElementById('garage').hidden && !app.drive)); const n = S.errs.length; ok('with errors in the console', n > 0);
  await J(() => app.toDrive('port').catch(() => 0)); ok('leaving fails without a black screen', await J(() => app.mode === 'garage' && getComputedStyle(document.getElementById('fade')).opacity < .1)); S.lost = null; S.errs.length = 0;
  await J(() => app.toDrive('port')); ok('the network is back: Monaco', await J(() => app.mode === 'drive' && !!app.world));
}
await S.end();
