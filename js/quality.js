// Réglages avancés : netteté, résolution 3D et nombre de voitures.
// Chargé après main.js : il étend le menu Image et son sans modifier les autres modules.
import { Q, clamp, save, load } from './core.js';
const app = window.app;

Q.sharp = clamp(load('sharp', 1), 0, 2);
Q.scale = clamp(load('scale', 1), .5, 1);
Q.traffic = Math.round(clamp(load('traffic', Q.id === 'low' ? 14 : 24), 0, 24));

// Netteté : multiplie la force du filtre RCAS déjà appliqué par post.js.
const uK = app.post.mSh.uniforms.uK; let rawK = uK.value;
Object.defineProperty(uK, 'value', {
  configurable: true,
  get: () => rawK * (Q.sharp ?? 1),
  set: (v) => { rawK = v; },
});

// Résolution 3D : l'échelle s'applique au budget de pixels internes choisi par pace.js.
const pace = app.pace, origUse = pace.use.bind(pace);
pace.use = (steps, hz, i = 0) => origUse(steps.map(([p, e]) => [p * (Q.scale ?? 1), e]), hz, i);

// Circulation : limite le nombre de voitures actives de traffic.js.
function patchTraffic(tr) {
  if (tr.__q) return; tr.__q = true;
  tr.cars.forEach((c, i) => { c.id = i; });
  const lim = () => Math.max(0, Math.min(tr.cars.length, Q.traffic ?? tr.cars.length));
  const spawn = tr.spawn.bind(tr), update = tr.update.bind(tr);
  tr.spawn = (c, ps, first) => c.id < lim() ? spawn(c, ps, first) : false;
  tr.update = (dt, p, pd) => {
    const L = lim(); for (const c of tr.cars) if (c.id >= L) c.on = 0;
    return update(dt, p, pd);
  };
}
const waitTraffic = () => {
  if (app.drive?.traffic) patchTraffic(app.drive.traffic);
  else setTimeout(waitTraffic, 250);
};
waitTraffic();

app.setSharp = (v) => { Q.sharp = clamp(+v || 0, 0, 2); save('sharp', Q.sharp); };
app.setScale = (v) => {
  const old = Q.scale ?? 1; Q.scale = clamp(+v || 1, .5, 1); save('scale', Q.scale);
  const base = pace.L.map(([p, e]) => [p / old, e]); pace.use(base, pace.hz, 0); app.resize(true);
};
app.setTraffic = (v) => { Q.traffic = Math.round(clamp(+v || 0, 0, 24)); save('traffic', Q.traffic); };

const ui = app.ui;
if (ui) {
  const origDraw = ui.drawMenu.bind(ui);
  ui.drawMenu = () => {
    origDraw();
    if (!ui.menuOpen || ui.page !== 'image') return;
    const sheet = document.getElementById('sheet'); if (!sheet) return;
    const box = document.createElement('div');
    const pct = (v) => Math.round(v * 100) + ' %';
    box.innerHTML = [
      '<h3 class="rg">Netteté<span id="q-vl-sharp">' + pct(Q.sharp) + '</span></h3>',
      '<input type="range" id="q-sharp" min="0" max="2" step=".05" value="' + Q.sharp + '" aria-label="Netteté">',
      '<h3 class="rg">Résolution 3D<span id="q-vl-scale">' + pct(Q.scale) + '</span></h3>',
      '<input type="range" id="q-scale" min=".5" max="1" step=".05" value="' + Q.scale + '" aria-label="Résolution 3D">',
      '<h3 class="rg">Circulation<span id="q-vl-traffic">' + Q.traffic + ' voitures</span></h3>',
      '<input type="range" id="q-traffic" min="0" max="24" step="1" value="' + Q.traffic + '" aria-label="Circulation">',
    ].join('');
    const h = [...sheet.querySelectorAll('h3')].find((x) => x.textContent.includes('Images par seconde visées'));
    if (h) h.parentNode.insertBefore(box, h); else sheet.appendChild(box);
    const bind = (id, vl, f, txt) => {
      const e = box.querySelector('#' + id);
      e.addEventListener('input', () => { f(+e.value); box.querySelector('#' + vl).textContent = txt(+e.value); });
    };
    bind('q-sharp', 'q-vl-sharp', app.setSharp, (v) => Math.round(v * 100) + ' %');
    bind('q-scale', 'q-vl-scale', app.setScale, (v) => Math.round(v * 100) + ' %');
    bind('q-traffic', 'q-vl-traffic', app.setTraffic, (v) => Math.round(v) + ' voitures');
  };
}
