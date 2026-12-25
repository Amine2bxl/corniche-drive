const $ = (id) => document.getElementById(id), A = window.corniche, mb = (n) => (n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',');
A.on('progress', ({ done, total }) => { document.querySelector('#bar i').style.width = total ? `${done / total * 100}%` : '100%'; $('say').textContent = total ? 'Mise à jour du jeu' : 'Jeu à jour'; $('more').textContent = total ? `${mb(done)} sur ${mb(total)} Mo` : ''; });
A.on('state', ({ say, more, acts }) => { $('say').textContent = say || ''; $('more').textContent = more || ''; $('acts').replaceChildren(...(acts || []).map(([what, name]) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => { $('acts').replaceChildren(); A.run(what); }; return b; })); $('acts').firstElementChild?.focus(); });
A.run('ready');
