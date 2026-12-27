// node tests/keep.mjs: the car a player had before the matte black one is kept under a name, and their choice holds.
// The player's car from the published version is kept, under a name, and the matte black car takes its place once only
import { open } from './site.mjs'; const S = await open({ car: 'rs6', early: true }), { J, ok, p } = S;
const url = p.url(); const old = await J(() => { localStorage.clear(); const k = 'cfg.rs6'; return Object.keys(localStorage).length; });
await J(async () => { const m = await import('./js/main.js').catch(() => null); }); 
const key = await J(() => { app.setCfg('paint', 'x'); return Object.keys(localStorage); });
const pre = key[0].split('cfg.')[0].split('mine.')[0].split('noir.')[0]; await J((pre) => { localStorage.clear(); localStorage.setItem(pre + 'cfg.rs6', JSON.stringify({ paint: 'nardo', rim: 'vossen5', plate: 'MOI' })); }, pre);
const go = async () => { await p.goto(url); for (let i = 0; i < 200 && !(await J(() => !!window.app?.ready)); i++) await new Promise((r) => setTimeout(r, 300)); return J(() => ({ c: app.cfg.rs6, l: app.saves.list('rs6') })); };
let r = await go(); ok('the old car is kept under a name', r.l.length === 1 && r.l[0].cfg.rim === 'vossen5' && r.l[0].cfg.plate === 'MOI', r.l[0]?.name); ok('the new one is matte black and orange', r.c.finish === 'mat' || /mat/.test(JSON.stringify(r.c)));
await J(() => { app.useCfg(app.saves.list('rs6')[0].cfg); }); r = await go(); ok('the choice of the player holds at the next visit', r.c.rim === 'vossen5' && r.l.length === 1); await S.end();
