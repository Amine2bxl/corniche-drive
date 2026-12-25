// First lines of the application, written to change as little as possible. Everything else (shell.mjs and the files beside it) follows the published
// game: the newest set kept on this computer is started, checked file by file. If it does not open the game, the one of the installer comes back.
import { app } from 'electron'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { Shells } from './update.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), test = !app.isPackaged && process.env.CORNICHE_TEST ? JSON.parse(process.env.CORNICHE_TEST) : null; if (test) app.setPath('userData', test.dir);
if (!app.requestSingleInstanceLock()) app.quit(); else {
  const shells = new Shells(path.join(app.getPath('userData'), 'coquille'), HERE), pick = shells.choose(); let run = null;
  if (pick) try { ({ run } = await import(pathToFileURL(path.join(pick, 'shell.mjs')).href)); if (typeof run !== 'function') throw new Error('nothing to start'); } catch (e) { console.error('Newer application not usable, the installed one starts:', e.message); shells.fail(); run = null; }
  if (!run) ({ run } = await import('./shell.mjs')); run({ shells, test });
}
