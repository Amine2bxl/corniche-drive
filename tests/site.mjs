// Serves the game under its production security policy and opens it in Chromium, with a virtual gamepad and stepped time.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { ROOT } from './helpers.mjs';
const TYPE = { js: 'text/javascript', html: 'text/html', css: 'text/css', json: 'application/json', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:";
/** early: hand over as soon as the garage opens, Monaco still on its way. */
export async function open({ car = 'rs6', tier = 'low', width = 256, height = 144, early = false } = {}) {
  const { chromium } = createRequire('/')('playwright');
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); fs.readFile(f.startsWith(ROOT) ? f : ROOT, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[f.split('.').pop()] || 'application/octet-stream', 'content-security-policy': CSP }); r.end(e ? '' : d); }); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width, height } }); p.setDefaultTimeout(170000);
  const S = { p, errs: [], bad: 0 }; const { errs } = S; p.on('console', (m) => { if (m.type() === 'error' || /THREE|Shader|WebGL.*(error|invalid)/i.test(m.text())) errs.push(m.text().slice(0, 300)); }); p.on('pageerror', (e) => errs.push('page: ' + e.message)); p.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
  S.ok = (n, v, d = '') => { console.log(v ? 'ok  ' : 'FAIL', n, d); if (!v) S.bad++; }; S.J = (f, a) => p.evaluate(f, a);
  await p.addInitScript(() => { window.PAD = null; const get = () => [window.PAD]; Object.defineProperty(navigator, 'getGamepads', { value: get, configurable: true }); window.pad = (axes = [], buttons = {}) => { window.PAD = { connected: true, mapping: 'standard', timestamp: performance.now(), id: 'test pad', axes: [0, 1, 2, 3].map((i) => axes[i] || 0), buttons: Array.from({ length: 17 }, (_, i) => ({ value: buttons[i] || 0, pressed: (buttons[i] || 0) > .5 })) }; }; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?test=1&q=${tier}&car=${car}`); const t0 = Date.now(); while (!(await S.J(() => !!window.app?.ready || document.title.startsWith('ERR'))) && Date.now() - t0 < 120000) await new Promise((r) => setTimeout(r, 300)); /* polled from outside: waitForFunction needs unsafe-eval, which the policy forbids */
  if (!early) await S.J(() => app.all?.then(() => true)); // Monaco and the other car
  S.ok('boot', await S.J(() => window.app?.ready === true), await p.title());
  // F draws every frame, B runs the car without drawing
  await S.J(() => { app.still = 1; app.auto = false; window.F = (n, d = 1 / 60) => { for (let i = 0; i < n; i++) app.frame(d); }; window.B = (n, d = 1 / 60) => { app.blind = 1; for (let i = 0; i < n; i++) app.frame(d); app.blind = 0; }; });
  S.run = (sec, f, a) => S.J(([sec, f, a]) => { const o = []; const g = f && window[f]; for (let i = 0; i < Math.round(sec * 60); i++) { B(1); if (g) { const r = g(i / 60, a); if (r !== undefined) o.push(r); } } return o; }, [sec, f, a]);
  S.tap = async (k) => { await p.keyboard.down(k); await S.J(() => B(1)); await p.keyboard.up(k); await S.J(() => B(1)); };
  S.end = async () => { S.ok('no console, shader or network errors', !errs.length, [...new Set(errs)].slice(0, 6).join('\n')); await b.close(); srv.close(); console.log(S.bad ? S.bad + ' failed' : 'all passed'); process.exit(S.bad ? 1 : 0); }; return S;
}
