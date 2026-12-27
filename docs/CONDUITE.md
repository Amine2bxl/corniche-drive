# Conduite : audit, fonctionnement, sources

Ce document décrit ce qui n'allait pas dans la conduite, ce qui l'a remplacé, d'où viennent les chiffres et ce qui reste à faire.

## Causes trouvées

| Problème ressenti | Cause dans le code |
|---|---|
| Régime faux, accélération sans vie | Le régime était la vitesse des roues lissée. Pas d'inertie de vilebrequin, pas d'embrayage, pas d'état moteur. |
| Vitesses identiques sur les deux voitures | Une seule logique de passage, 60 à 75 ms, pour la boîte à convertisseur et la boîte robotisée. |
| Pédales tout ou rien | Au clavier, les pédales montaient presque d'un coup. Freiner à l'arrêt passait la marche arrière. |
| Son toujours au maximum | Boucles enregistrées à pleine charge, saturation et compresseur placés après le réglage de charge, volume plancher de 0,30. Aucune couche de ralenti ni de décélération. |
| Modes sans effet | Le mode changeait surtout un texte. L'ESC était une valeur de menu. |
| Fonctions absentes | Pas de démarrage, pas d'arrêt moteur, pas de Launch Control, pas de position N ou P. |
| Caméra difficile | Souris et molette inactives en conduite. La touche C rétrogradait. |
| Tremblements | Calcul au rythme de l'image, sans pas fixe ni interpolation. |
| Rapports de la RS6 faux | 5,000 et pont de 3,076 au lieu de 4,714 et 3,204. |

État dupliqué, supprimé : puissance et couple recalculés pour les effets, second moteur factice dans le garage, zones rouges recopiées dans trois fichiers.

## Fonctionnement actuel

    entrées (input.js, bindings.js)
      -> véhicule (physics.js), 240 pas par seconde, 4 sous-pas
           moteur (sim/engine.js)
           boîte (sim/gearbox.js)
           ESC, ABS, antipatinage, Launch Control (sim/control.js)
           pneus, freins, suspension, transfert de charge
      -> état partagé, interpolé à chaque image
           carrosserie et effets (drive.js), compteurs (screens.js), son (audio.js), caméras (cameras.js)

Les compteurs, le son et les animations lisent cet état. Aucun ne recalcule un régime ou un rapport.

- **Moteur** : états coupé, contact, démarreur, en marche, calé. Le régime vient du couple, des frottements et de l'inertie. La RS6 a un temps de montée du turbo, la SVJ répond sans suralimentation.
- **Pédale** : rapport engagé, elle demande une part du couple. 20 % donne une poussée douce, 100 % toute la poussée.
- **RS6** : convertisseur, verrouillage, huit rapports qui se chevauchent, rétrogradage forcé au plancher. La voiture avance seule en D.
- **SVJ** : un seul embrayage. Couple coupé, rapport changé, embrayage refermé. La voiture n'avance pas seule.
- **Protections** : surrégime et sous-régime refusés, un seul passage à la fois. Un appui sur une palette pendant un passage est gardé une demi-seconde, puis servi.
- **Freins** : répartition avant et arrière, température et perte d'efficacité, ABS par roue, roues bloquées sans ABS, frein à main séparé, frein moteur.
- **ESC** : actif, sport, désactivé. L'ABS reste indépendant.
- **Conduite simple** : cinq choses à savoir, accélérer, freiner (puis reculer), tourner, changer de vue, pause. Palettes et frein à main en plus, sans obligation. Les autres touches ne répondent pas, sauf celles que le joueur règle lui-même. Tout reste accessible dans le menu, et au complet en Simulation.
- **Stick au repos** : un stick usé ne revient pas toujours au même endroit. Le jeu retient les endroits où il s'arrête sans être tenu et n'y braque jamais, ni au vrai centre. Un appui léger et prolongé pendant la conduite n'est pas pris pour un centre : c'était la cause de la voiture qui tirait à droite. Butée à butée, le braquage reste complet. Bouton « Recentrer les sticks » dans Commandes, Ma manette.
- **Anti-mur** (conduite simple, avec l'aide au volant) : si la trajectoire de la prochaine seconde touche le bord, un peu de volant ramène la voiture, et si le virage arrive trop vite, elle lève et freine au dernier moment. Seules les commandes sont corrigées, la physique ne change pas. Simulation sur la vraie route, joueur en retard de 0,25 s, accélérateur à fond, sept départs de 40 s : contact avec les murs 8,2 % du temps avant, 0,9 % après (RS6), 15,0 % puis 0,8 % (SVJ).

## Du garage à la route

`js/intro.js` tient le film. « Prendre la route » le lance, une touche le passe, un réglage l'éteint (Réglages, Caméras).

1. Garage, 6,6 s : moteur lancé, portes vitrées qui coulissent, voiture qui sort. Trois plans.
2. Monaco, environ 9 s : la voiture roule avec le pilote automatique, 54 km/h au plus. Vue d'en haut, roue avant, bord de route, puis travelling.
3. Question au ralenti (temps à 6 %) : à l'arrêt, 30 km/h ou 70 km/h. Manette, clavier, souris ou doigt.
4. Le joueur reprend le volant. Vitesse des roues, rapport et régime sont posés ensemble. La vitesse choisie est tenue jusqu'au premier appui sur une pédale, cinq secondes au plus.

La question tombe toujours sur la ligne droite la plus proche du point de départ, sans voiture devant.

## Roues

Les fichiers d'origine contenaient des jantes prises sur une roue avant braquée : 16° de travers et hors axe sur la SVJ, 2 à 3° de carrossage sur les disques, les pneus et une jante RS6. `tools/assets/straighten_rims.mjs` remet chaque pièce sur son axe, `tests/wheels.test.mjs` le vérifie (moins de 0,35°).

## Mesures

Route plate, essais automatiques, conditions idéales.

| Voiture et mode | 0 à 100 km/h | 0 à 200 km/h | 100 à 0 km/h | Passage |
|---|---|---|---|---|
| RS6 Comfort | 3,7 s | 12,2 s | 34 m | 333 ms |
| RS6 Dynamic | 3,7 s | 12,0 s | 35 m | 150 à 170 ms |
| SVJ Strada | 3,4 s | 9,6 s | 31 m | 250 à 520 ms |
| SVJ Sport | 3,0 s | 8,6 s | 31 m | 117 ms |
| SVJ Corsa | 2,9 s | 8,2 s | 31 m | 67 à 83 ms |

Valeurs publiées : RS6 3,6 s et 12 s ; SVJ 2,8 s, 8,6 s et 30 m.

## Données et sources

**Audi RS 6 Avant C8.** Publié : cylindrée 3 996 cm³, 600 ch, 800 Nm de 2 050 à 4 500 tr/min, rapports, pont, répartition 40:60 (jusqu'à 70 % avant ou 85 % arrière), disques 440 et 370 mm.
Sources : [Audi, moteur](https://www.audi-mediacenter.com/en/the-new-audi-rs-6-avant-the-fourth-generation-of-the-rs-icon-12345/engine-12348), [transmission](https://www.audi-mediacenter.com/en/the-new-audi-rs-6-avant-the-fourth-generation-of-the-rs-icon-12345/drivetrain-12349), [systèmes](https://www.audi-mediacenter.com/en/the-new-audi-rs-6-avant-the-fourth-generation-of-the-rs-icon-12345/control-system-12355), [suspension](https://www.audi-mediacenter.com/en/the-new-audi-rs-6-avant-the-fourth-generation-of-the-rs-icon-12345/suspension-12352), [auto123](https://www.auto123.com/en/specs/audi/rs-6-avant/audi-rs-6-avant-2024-performance-40-tfsi-quattro-442173/), [auto motor und sport](https://www.auto-motor-und-sport.de/oberklasse/audi-rs6-2020/technische-daten/).

**Lamborghini Aventador SVJ.** Publié : 6 498 cm³, 770 ch à 8 500 tr/min, 720 Nm à 6 750 tr/min, 1 525 kg à sec, 43:57, rapports, jusqu'à 60 % du couple à l'avant, Corsa en manuel uniquement.
Sources : [Lamborghini](https://lamborghini.com/en-en/history/aventador-svj), [innovations](https://lamborghini.com/en-en/news/lamborghini-aventador-10-innovations-in-10-years), [LamboCars](https://www.lambocars.com/aventador-svj-specs-performance/), [Digital Trends](https://www.digitaltrends.com/car-reviews/2019-lamborghini-aventador-svj-review/), [autoevolution](https://www.autoevolution.com/news/is-the-aventador-svj-braking-system-as-good-as-the-car-150979.html).

**Estimations du projet, à ne pas citer comme données constructeur** : régimes de Launch Control (2 600 et 4 800 tr/min), coupure de la SVJ à 8 700 tr/min, durées de passage, bouts des courbes de couple, inerties, frottements, adhérence, réglages de suspension, répartition du couple par mode, seuils de l'ESC, distance d'arrêt de la RS6. Le pont de la SVJ (3,86) est déduit de la vitesse maximale publiée par rapport.

## Son

Un vilebrequin virtuel, calé sur le régime simulé, pilote deux sources : des enregistrements découpés par cycle de combustion et un modèle qui produit une impulsion par cylindre dans l'ordre d'allumage. Le volume et la brillance suivent la charge.

**SVJ.** L'échappement est calculé onde par onde (`V12` dans `js/engine-worklet.js`) : ouverture de chaque soupape dans l'ordre 1-12-4-9-2-11-6-7-3-10-5-8, douze tubes primaires, collecteurs 3 en 1, un tube par banc, silencieux commun avec clapets, sorties. Les ondes fortes vont plus vite que les faibles et se raidissent en chemin : c'est ce qui fait hurler le moteur à haut régime. Rien n'est lu en boucle au-dessus de 4 200 tr/min. En dessous, l'enregistrement d'un vrai V12 Lamborghini (Murciélago) se mêle au calcul. Les détonations à la décélération brûlent dans ces mêmes tubes. Les longueurs de tubes sont des estimations, pas des données du constructeur.

**RS6.** Le V8 biturbo est aussi calculé onde par onde (`V8` dans `js/engine-worklet.js`) : allumage 1-3-7-2-6-5-4-8, huit conduits courts, deux turbos à double entrée placés entre les bancs, un tube par banc, un boîtier qui les relie, silencieux, clapets et sorties. Les deux bancs battent de façon irrégulière et n'arrivent pas ensemble : c'est le grondement du V8. Les longueurs sont des estimations. La préparation (Performance, ABT, MTM) ouvre plus ou moins la ligne : timbre, souffle et détonations changent. Écart avec l'enregistrement libre d'un V8 biturbo S63, harmonique par harmonique : 10,3 dB avant, 4,8 dB maintenant. **Ce n'est pas l'enregistrement d'une RS6.** Le battement irrégulier reste plus discret que sur cet enregistrement.

Couches : ralenti, bas, milieu, haut, régime maximal, charge, décélération, frein moteur, passages, échappement, turbo (RS6), admission, transmission. L'habitacle filtre le moteur. Dehors s'ajoutent distance, direction, effet Doppler et échos des murs.

| Enregistrement | Usage | Licence |
|---|---|---|
| [Lambo idle and rev](https://freesound.org/s/112075/), cheesepuff (Murciélago LP 670) | V12, ralenti et bas régime, et référence du timbre | CC0 |
| [S63 AMG V8 Engine Revs](https://freesound.org/s/505321/), marcelweiss | couleur du V8 biturbo | CC0 |
| [Car Ignition Starting with Idle and Stop](https://freesound.org/s/756000/), EvanBoyerman | démarreur RS6, coupé et filtré | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Shifting Lotus Elise 1-6](https://freesound.org/s/697836/), conicity | chocs de boîte | CC0 |

**Limite** : aucun enregistrement libre d'une RS6 C8 ou d'une Aventador SVJ n'a été trouvé. Le son s'approche de ces voitures, il n'en est pas la copie. Le moteur de la RS6 est entièrement calculé.

`tools/audio/ramps.py` et `tools/audio/colour.py` refabriquent les échantillons. Lancer ensuite `node tools/manifest.mjs`.

## Tests

    node --test "tests/*.test.mjs"
    node tests/play.mjs svj keyboard
    node tests/play.mjs svj pad
    node tests/play.mjs svj camera
    node tests/play.mjs svj audio
    node tests/film.mjs svj

Même chose avec `rs6`. Le premier essai vérifie la mécanique sur route plate et un tour complet. Les autres jouent comme une personne dans Chromium : démarrage, accélération, passages, freinage, Launch Control, ESC, caméras, manette, niveaux sonores.

Une manette virtuelle remplace la vraie. Aucun essai n'a été fait avec une manette physique, ni à l'oreille.

## Suite

- [ ] Avis à l'oreille, puis réglage des niveaux
- [ ] Essai avec une vraie manette, vibrations comprises
- [ ] Enregistrements autorisés d'une RS6 C8 et d'une Aventador SVJ
- [ ] Gestes des mains sur les palettes et le bouton de démarrage
