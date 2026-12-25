// Corniche for the desktop: a window for the game, and its updates. The game itself is not in here. It is fetched from the public version (main) or
// from the trial version (the open pull request), kept on this computer, and only what has changed is fetched at the next opening.
import { app, BrowserWindow, Menu, ipcMain, powerSaveBlocker, protocol, screen, session, shell } from 'electron';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { Store, NeedLogin, latest, bring } from './update.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), GAME = 'corniche://jeu/', TEST = !app.isPackaged && process.env.CORNICHE_TEST ? JSON.parse(process.env.CORNICHE_TEST) : null;
const CHANNELS = { public: { name: 'Public', base: 'https://corniche-drive.vercel.app/' }, essai: { name: 'Essai', base: 'https://corniche-drive-git-essai-amine-nq.vercel.app/', login: true } };
if (TEST) { app.setPath('userData', TEST.dir); for (const k in TEST.base) CHANNELS[k].base = TEST.base[k]; }
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', wav: 'audio/wav', glb: 'model/gltf-binary' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

// ---- settings of the application itself
const file = path.join(app.getPath('userData'), 'application.json'), S = { channel: 'public', fullscreen: true, free: false }; try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); for (const k in S) if (typeof v[k] === typeof S[k]) S[k] = v[k]; } catch (e) { if (e.code !== 'ENOENT') console.warn('Settings not readable, defaults used:', e.message); } if (!Object.hasOwn(CHANNELS, S.channel)) S.channel = 'public';
const keep = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.part', JSON.stringify(S)); fs.renameSync(file + '.part', file); };

// ---- what a browser would not grant to a page
app.commandLine.appendSwitch('force_high_performance_gpu'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-background-timer-throttling'); app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (S.free) { app.commandLine.appendSwitch('disable-frame-rate-limit'); app.commandLine.appendSwitch('disable-gpu-vsync'); } // as many pictures as the chip can make, at the price of tearing
for (const [k, v] of TEST?.switches || []) app.commandLine.appendSwitch(k, v);
protocol.registerSchemesAsPrivileged([{ scheme: 'corniche', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

const store = new Store(path.join(app.getPath('userData'), 'jeu')); let win = null, live = null, ready = null, note = '', awake = 0, busy = false, front = false;
const send = (what, data) => { if (win && !win.isDestroyed()) win.webContents.send(what, data); }, hz = () => Math.round(screen.getDisplayMatching(win.getBounds()).displayFrequency) || 60;
const ses = (c) => CHANNELS[c].login ? session.fromPartition('persist:essai') : session.defaultSession, getter = (c) => (u, o) => ses(c).fetch(u, { credentials: CHANNELS[c].login ? 'include' : 'omit', ...o });

/** Serves the files of the version being played. */
async function serve(q) {
  const u = new URL(q.url), p = decodeURIComponent(u.pathname).slice(1) || 'index.html', f = u.host === 'jeu' && live?.files[p]; if (!f) return new Response('', { status: 404 }); let b; try { b = await store.read(f[1]); } catch (e) { console.warn(p, e.message); return new Response('', { status: 500 }); }
  return new Response(b, { headers: { 'content-type': TYPES[p.split('.').pop()] || 'application/octet-stream', 'content-length': String(b.length), 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } });
}

/** Update, then open the game. Without a network the last good version opens. */
async function start() {
  if (busy) return; busy = true; front = false; const c = S.channel; try {
    const have = await store.current(c); let list = have; note = ''; send('state', { say: 'Recherche de mise à jour' });
    try { list = await latest(CHANNELS[c].base, getter(c), have ? 5000 : 20000); if (!have || list.version !== have.version) await bring(store, c, CHANNELS[c].base, list, getter(c), throttled()); else await store.open(c, list); }
    catch (e) { console.warn('Update:', e.message); if (e instanceof NeedLogin) { if (!have) return send('state', { say: 'La version d’essai demande ton compte Vercel, une seule fois.', acts: [['login', 'Se connecter'], ['public', 'Jouer à la version publique']] }); note = 'login'; } else if (!have) return send('state', { say: 'Le jeu n’a pas pu être téléchargé.', more: e.message, acts: [['again', 'Réessayer'], ...(c === 'public' ? [] : [['public', 'Jouer à la version publique']]), ['quit', 'Quitter']] }); else note = 'offline'; list = have; }
    live = list; ready = null; front = true; send('state', { say: 'Ouverture du jeu' }); await win.loadURL(GAME + 'index.html' + (TEST?.query || '')); store.tidy(Object.keys(CHANNELS), [live]).catch((e) => console.warn('Old files kept:', e.message));
  } catch (e) { console.error(e); send('state', { say: 'Le jeu n’a pas pu s’ouvrir.', more: e.message, acts: [['again', 'Réessayer'], ['quit', 'Quitter']] }); } finally { busy = false; }
}
function throttled() { let t = 0; return (done, total) => { const n = Date.now(); if (n - t < 60 && done < total) return; t = n; send('progress', { done, total }); }; }
/** While playing: the next version is fetched quietly, and waits for the next opening. */
async function look() { if (busy || !live) return; const c = S.channel; busy = true; try { const l = await latest(CHANNELS[c].base, getter(c)); if (l.version !== (ready || live).version) { await bring(store, c, CHANNELS[c].base, l, getter(c)); ready = l; send('update', about(l)); } } catch (e) { console.warn('Update check:', e.message); } finally { busy = false; } }
const about = (l) => l && { version: l.version, commit: l.commit || '', branch: l.branch || '', date: l.date || '' };

/** The page of Vercel, in a window of its own that knows nothing of the game. It closes by itself once the trial version answers. */
function login() {
  const c = 'essai', w = new BrowserWindow({ parent: win, modal: false, width: 520, height: 760, autoHideMenuBar: true, title: 'Connexion Vercel', webPreferences: { partition: 'persist:essai', sandbox: true, contextIsolation: true, nodeIntegration: false } }); let done = false;
  const test = async () => { if (done) return; try { await latest(CHANNELS[c].base, getter(c)); } catch { return; /* not signed in yet: the page stays open */ } done = true; w.close(); }; w.webContents.on('did-navigate', test); w.webContents.on('did-finish-load', test); w.on('closed', () => { start(); }); w.loadURL(CHANNELS[c].base + 'files.json').catch(() => { /* the page shows its own error */ });
}

const ACT = {
  ready: () => start(), again: () => start(), login: () => login(), quit: () => app.quit(),
  public: () => { S.channel = 'public'; keep(); return start(); }, update: () => home(), look: () => look(),
  relaunch: () => { app.relaunch(); app.exit(0); },
};
const home = () => { front = false; return win.loadFile(path.join(HERE, 'launcher.html')); };
/** Only the game and the opening page of this application may ask for anything. */
const trusted = (e) => { const u = e.senderFrame?.url || ''; return e.senderFrame === win?.webContents.mainFrame && (u.startsWith(GAME) || u.startsWith('file:') && fileURLToPath(u) === path.join(HERE, 'launcher.html')); };
ipcMain.handle('info', (e) => trusted(e) ? { shell: app.getVersion(), channel: S.channel, channels: Object.entries(CHANNELS).map(([id, c]) => ({ id, n: c.name })), ...about(live), next: about(ready), note, hz: hz(), free: S.free, fullscreen: win.isFullScreen(), platform: process.platform } : null);
ipcMain.handle('run', (e, what) => { if (trusted(e) && Object.hasOwn(ACT, what)) return ACT[what](); });
ipcMain.handle('set', (e, k, v) => { if (!trusted(e)) return; if (k === 'fullscreen') { win.setFullScreen(!!v); return; } if (k === 'channel' && Object.hasOwn(CHANNELS, v) && v !== S.channel) { S.channel = v; keep(); return home(); } if (k === 'free' && !!v !== S.free) { S.free = !!v; keep(); return ACT.relaunch(); } });

if (!app.requestSingleInstanceLock()) app.quit(); else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('web-contents-created', (_, w) => { w.on('will-attach-webview', (e) => e.preventDefault()); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'windowMenu' }]) : null); protocol.handle('corniche', serve); const grant = (p) => ['fullscreen', 'pointerLock', 'clipboard-sanitized-write'].includes(p);
    for (const s of [session.defaultSession, session.fromPartition('persist:essai')]) { s.setPermissionRequestHandler((_, p, f) => f(grant(p))); s.setPermissionCheckHandler((_, p) => grant(p)); }
    win = new BrowserWindow({ width: 1600, height: 900, show: false, fullscreen: S.fullscreen && !TEST, backgroundColor: '#0b0d0f', title: 'Corniche', icon: path.join(HERE, 'icon.png'), autoHideMenuBar: true, webPreferences: { preload: path.join(HERE, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, webgl: true } });
    win.once('ready-to-show', () => win.show()); setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show(); }, 4000); // some graphics drivers never report the first picture
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; }); win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(GAME)) e.preventDefault(); });
    win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && !i.isAutoRepeat && (i.key === 'F11' || (i.key === 'Enter' && i.alt))) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
    win.webContents.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit') { console.error('Page lost:', d.reason); home(); } });
    const tell = () => { const v = hz(); if (v !== tell.was) { tell.was = v; send('screen', { hz: v }); } }; win.on('move', tell); screen.on('display-metrics-changed', tell); for (const [n, v] of [['enter-full-screen', true], ['leave-full-screen', false]]) win.on(n, () => { S.fullscreen = v; keep(); });
    win.on('focus', () => { if (!awake) awake = powerSaveBlocker.start('prevent-display-sleep'); }); win.on('blur', () => { if (awake) powerSaveBlocker.stop(awake); awake = 0; }); home(); setInterval(() => { if (front) look(); }, TEST?.every || 600000);
  }).catch((e) => { console.error(e); app.exit(1); });
}
