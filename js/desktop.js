// Link with the desktop application, when the game runs in it: refresh rate of the screen, versions, updates. In a browser `desk` is null.
import { html } from './core.js';
export const desk = window.corniche || null; export const info = {};
/** app: the game. Keeps `info` up to date and tells the player what matters, once. */
export async function link(app) {
  if (!desk) return; const read = async () => { Object.assign(info, await desk.info()); app.setScreen(info.free ? Math.max(240, info.hz) : info.hz, info.free); }; desk.on('screen', () => read()); desk.on('update', async () => { await read(); app.ui.toast('Nouvelle version prête, elle s’ouvrira la prochaine fois', 4500); });
  await read(); if (info.note === 'login') app.ui.toast('Version d’essai : connexion Vercel à refaire dans Réglages, Application', 5000); if (info.note === 'offline') app.ui.toast('Pas de connexion : dernière version enregistrée', 4000);
}
const when = (d) => { const t = new Date(d); return isNaN(t) ? '' : t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + ' à ' + t.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
/** Page of the menu. chips: the menu's own row of choices. */
export function page(chips) {
  const n = info.next, essai = info.channel === 'essai'; return `<div class="two"><div><h3>Version du jeu</h3>${chips('chan', info.channels || [], info.channel)}<p>${essai ? 'La version en préparation, avant sa publication. Elle demande un compte Vercel qui a accès au projet.' : 'La version publiée. Elle se met à jour toute seule à chaque ouverture.'}</p><p>${html([info.commit || info.version, when(info.date)].filter(Boolean).join(', '))}</p><div class="chips">${n ? '<button id="m-dn" data-m="desk" data-v="update">Installer la mise à jour maintenant</button>' : '<button id="m-dl" data-m="desk" data-v="look">Chercher une mise à jour</button>'}${essai && info.note === 'login' ? '<button id="m-dc" data-m="desk" data-v="login">Se connecter à Vercel</button>' : ''}</div></div>
<div><h3>Affichage</h3><div class="chips"><button id="m-dfull" data-m="full" aria-pressed="${!!info.fullscreen}">Plein écran</button><button id="m-dfree" data-m="free" aria-pressed="${!!info.free}">Cadence au-delà de l’écran</button></div><p>Écran à ${info.hz} Hz. Au-delà, l’image peut se déchirer. Ce choix relance l’application.</p><h3>Application ${html(info.shell || '')}</h3><div class="chips"><button id="m-dq" data-m="desk" data-v="quit">Quitter le jeu</button></div></div></div>`;
}
