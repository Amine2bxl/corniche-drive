# Corniche

Jeu de conduite 3D dans le navigateur (three.js) : configurateur RS6 Avant et Aventador SVJ, puis boucle ouverte de 23 km autour de Monaco, à la manette, au clavier ou au tactile.

Il se joue sur le site ou dans une [application de bureau](docs/APPLICATION.md) qui se met à jour toute seule.

Site statique : le déploiement ne fait que lister les fichiers (`tools/files.mjs`). En local :

    python3 -m http.server 8000

## Tests

    node --test "tests/*.test.mjs"
    node tests/smoke.mjs low garage rs6
    node tests/smoke.mjs low drive svj
    node tests/views.mjs rs6
    node tests/cams.mjs svj
    node tests/advert.mjs rs6
    node tests/keep.mjs
    node tests/smoke.mjs low sky rs6
    node tests/play.mjs svj keyboard
    node tests/weather.mjs svj
    node tests/film.mjs rs6
    node tests/start.mjs leave

`play.mjs` accepte `rs6` ou `svj`, puis `keyboard`, `pad`, `camera`, `audio`, `simple`, `raw` ou `around`. `weather.mjs` contrôle la météo, les essuie-glaces et la montre. `film.mjs` joue la sortie du garage jusqu'à la prise du volant. `views.mjs` compare le coût des trois vues, `cams.mjs` leur mouvement. `advert.mjs` joue le film publicitaire. `keep.mjs` vérifie que la voiture d'un joueur survit à la mise à jour. `start.mjs` suit le démarrage réel en deux temps : `leave` part avant l'arrivée de Monaco, `swap` change de voiture tôt, `lost` coupe le réseau.

Après un changement de fichier dans `assets/`, lancer `node tools/manifest.mjs`. Après un nouveau module, `node tools/preload.mjs`. Un test signale l'oubli.

La première commande vérifie le code, les modèles, les commandes et la physique en quelques secondes. Les autres ouvrent le jeu dans Chromium (Playwright requis) et peuvent tourner en parallèle.

## Documentation

- [Audit](docs/AUDIT.md)
- [Photoréalisme : limites et suite](docs/PHOTOREALISME.md)
- [Feuille de route](docs/ROADMAP.md)
- [Conduite, son et sources](docs/CONDUITE.md)
- [Rendu, effets et limites](docs/RENDU.md)
- [Fluidité des trois vues, avant et après](docs/PERFORMANCE.md)
- [Application de bureau et mises à jour](docs/APPLICATION.md)
- [Fichiers 3D et textures](docs/ASSETS.md)

Projet personnel non commercial, sans lien avec Audi, Lamborghini ni les préparateurs cités. Les crédits complets sont dans le jeu : Réglages, puis Crédits.
