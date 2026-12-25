# Application de bureau

L'application est une fenêtre dédiée au jeu. Elle s'installe une fois, puis suit `main` toute seule. Le jeu, lui, n'est pas dedans : elle le télécharge, le garde sur l'ordinateur et ne reprend ensuite que les fichiers modifiés.

## Mises à jour

1. À l'ouverture, avant même d'afficher sa fenêtre, elle lit `files.json`, la liste des fichiers du jeu avec leur empreinte SHA-256. Vercel fabrique cette liste à chaque déploiement (`tools/files.mjs`).
2. Elle télécharge les fichiers dont l'empreinte a changé et vérifie chacun d'eux.
3. Quand tout est là, elle passe à la nouvelle version d'un seul coup. Un téléchargement coupé ou abîmé laisse l'ancienne version en place.
4. Sans connexion, la dernière version enregistrée s'ouvre.
5. L'attente est bornée : 1,5 s pour la liste, 6 s pour les fichiers modifiés. Au-delà, la version déjà présente s'ouvre et la mise à jour continue derrière le jeu.
6. En cours de partie, elle regarde toutes les trois minutes et quand on revient sur sa fenêtre. Une nouvelle version s'installe à la prochaine ouverture, ou tout de suite avec « Installer la mise à jour » dans le garage.

| Version | Vient de | Accès |
|---|---|---|
| Public | `main`, le site publié | libre |
| Essai | branche `essai`, qui porte la pull request en cours | compte Vercel du projet, une seule connexion |

La version Essai est protégée par Vercel. La connexion se fait dans une fenêtre de Vercel, et l'application ne voit jamais le mot de passe. Aucun jeton n'est écrit dans le code.

Pour qu'une pull request arrive dans Essai, depuis sa branche :

    tools/essai.sh

Le script pousse le même contenu avec un commit à part : Vercel ne redéploie pas un commit déjà vu sur une autre branche.

### L'application elle-même

Depuis la version 1.1.0, le code de l'application (`desktop/`) suit aussi `main`. `files.json` en donne la liste et les empreintes. L'application prend ces fichiers en silence, les vérifie, et démarre dessus à l'ouverture suivante. Une version qui n'atteint pas le jeu trois fois de suite, ou dont un fichier est abîmé, est écartée pour un jour : celle de l'installateur reprend la main.

Restent dans l'installateur : Electron et les premières lignes (`desktop/main.mjs`). Changer d'Electron demande une nouvelle installation. Dans ce cas, augmenter `API` dans `desktop/update.mjs` : les anciennes applications gardent leur code et proposent le téléchargement dans Réglages, Application.

La version 1.0.0 ne sait pas se renouveler : elle met à jour le jeu, pas son propre code. Il faut installer la 1.1.0 une fois.

## Ce que l'application apporte à l'image

- Carte graphique la plus puissante demandée d'office sur les portables qui en ont deux.
- Fréquence exacte de l'écran transmise au jeu, y compris quand la fenêtre change d'écran.
- Plein écran sans barre, pas de ralentissement en arrière-plan, écran qui ne se met pas en veille.
- « Cadence au-delà de l'écran » : l'image n'attend plus l'écran. Délai plus court, mais elle peut se déchirer.

Le moteur de rendu est le même que dans un navigateur (Chromium, WebGL2). 240 images par seconde demandent un écran à 240 Hz et une carte graphique à la hauteur. En 4K, le jeu baisse d'abord la densité de calcul pour tenir la cadence (voir [Rendu](RENDU.md)).

## Fabriquer l'installateur

    cd desktop
    npm install
    npm run windows

Le résultat est dans `desktop/dist`. Sous Linux, il faut Wine 32 et 64 bits. `npm run mac` donne une archive pour Mac Apple Silicon : non essayée, non signée.

L'installateur n'est pas signé : Windows affiche « Windows a protégé votre ordinateur » au premier lancement. Une signature demande un certificat payant à ton nom.

## Sécurité

- La page du jeu n'a pas accès à l'ordinateur : isolation et bac à sable actifs, trois demandes possibles vers l'application (`info`, `set`, `run`), refusées à toute autre page.
- Le code de l'application a, lui, accès à l'ordinateur. Il ne vient que du site public, en HTTPS, jamais de la version Essai. Qui peut publier sur `main` ou sur le projet Vercel peut donc faire tourner du code sur les ordinateurs où l'application est installée : protéger ces deux comptes (double authentification).
- Les noms de fichiers reçus sont contrôlés : aucun ne peut sortir du dossier du jeu.
- Les liens externes s'ouvrent dans le navigateur habituel.
