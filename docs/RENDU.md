# Rendu, effets et sensations : audit, fonctionnement, limites

Le jeu tourne dans un navigateur ou dans son [application de bureau](APPLICATION.md), avec le même moteur. Ce document dit ce que ce choix permet, ce que chaque passe calcule, et ce qui n'est pas atteint.

## Moteur et capacités réelles

- three.js r187 sur WebGL2, modules servis tels quels, sans outil de compilation.
- Tous les effets sont des shaders qui tournent sur la carte graphique. Aucun filtre CSS n'est utilisé sur l'image.
- Limites de WebGL2 : pas de lancer de rayons matériel, pas de calcul généraliste (compute), une seule file de rendu. La lumière indirecte vient du ciel, d'une réflexion de l'environnement mise à jour en route, de l'occlusion, et en Ultra d'un rebond entre les surfaces à l'écran. Ce qui est hors du cadre n'éclaire rien.

## Ordre d'une image

1. Réflexions vivantes : une face de cube par image autour de la voiture, rétroviseur intérieur une image sur deux, rétroviseurs extérieurs quand ils sont visibles.
2. Ombres du soleil sur deux cascades.
3. Scène en HDR, avec profondeur. La route et les surfaces mouillées écrivent leur brillance dans le canal alpha.
4. Distance de chaque point, à demi-taille, pour les longues marches des passes suivantes. Puis occlusion ambiante et ombres de contact (marche dans la profondeur vers le soleil).
5. Niveau Ultra : lumière renvoyée d'une surface à l'autre, un seul rebond, entre les surfaces présentes à l'écran.
6. Réflexions en espace écran : marche en perspective, puis dichotomie. Filtre 3 × 3 pour éliminer le bruit, échantillon isolé trop brillant ramené à ses voisins.
7. Lumière diffusée par l'air : rayons entre les immeubles et les arbres, faisceaux des phares. Nuages de particules, fondus au contact du décor.
8. Mélange, à la taille du calcul 3D : tout est additionné une fois, avec pour chaque point son déplacement depuis l'image précédente, sa distance, et la confiance à accorder à son passé.
9. Super résolution : l'image finie est reconstruite à la taille de l'écran, ou plus grande.
10. Bloom, œil : luminosité moyenne pondérée vers le centre, suivie dans le temps sur la carte graphique. Les petits écarts ne le font pas bouger.
11. Dernière passe, à la taille de l'écran : netteté, exposition, courbe AgX, tramage. Les roues qui tournent et l'air chaud ne sont calculés que dans le rectangle qu'ils occupent. Flous et optique : au choix du joueur, éteints au départ.

## Super résolution

Chaque image est calculée avec un léger décalage, différent à chaque fois. La passe 9 replace les images précédentes au bon endroit et les additionne : quelques images suffisent pour retrouver les détails d'une image calculée en entier.

- **Déplacement** : calculé pour chaque point depuis sa distance, avec un suivi séparé pour la carrosserie. À l'intérieur d'une surface, il est lu entre les points. Au bord d'un objet, c'est celui de l'objet. Prendre partout celui du voisin le plus proche, comme avant, faisait glisser la route d'une fraction de point à chaque image.
- **Traînées** : la distance attendue est comparée à celle de l'image précédente. Si quelque chose se trouvait devant, le passé est oublié.
- **Filtre** : large comme un point du calcul 3D tant qu'on sait peu de chose, puis étroit comme un point de l'écran.
- **Netteté** : plus forte quand moins de points sont calculés, et bornée aux couleurs voisines pour ne pas dessiner de contour.
- **Textures** : `G.uMip` suit le rapport entre calcul 3D et image finie, pour que les textures gardent la finesse de l'image finie.

Réglages, Image et son : Auto, Native, Qualité (67 % de chaque côté), Équilibré (58 %), Performance (50 %), Ultra performance (33 %). Ce n'est pas DLSS, qui n'est pas accessible depuis une page web : l'idée est la même, sans réseau de neurones.

**Définition de l'image** : Écran, 4K, 5K ou 8K. Au-delà de l'écran, l'image finie est calculée en entier à cette taille, puis réduite une seule fois par la dernière passe. Le canevas garde la taille de l'écran : le navigateur n'a rien à redimensionner. Seules les définitions que la carte accepte sont proposées, et la mémoire prise est affichée. Si la mémoire manque, la définition de l'écran revient.

@@SR@@

## Matières

| Matière | Ce qui est simulé |
|---|---|
| Peinture | Base, paillettes, vernis séparé avec légère peau d'orange, couleur selon l'angle |
| Verre | Reflets selon l'angle, teinte, gouttes. Vu du siège, il reflète l'habitacle sombre et non le ciel |
| Métaux et chromes | Rugosité propre à chaque pièce, reflets de l'environnement et des lampadaires |
| Disques | Carbone-céramique, rougeoiement selon la température simulée, visible à partir de 480 °C environ |
| Asphalte | Texture, relief, fissures, marquages usés, flaques et film d'eau |
| Falaises | Roche projetée sur trois axes, teintée par la photo aérienne, à la place de la photo étirée |

## Effets reliés à la simulation

- Fumée de pneu : part du glissement réel de chaque roue. Elle est éclairée par le soleil, les lampadaires et les feux arrière.
- Poussière et gravillons hors de la route, gouttes et brouillard d'eau sur sol mouillé, fumée de plaquettes au-dessus de 700 °C, vapeur d'échappement par temps froid ou humide.
- Passage de rapport : coupure de couple, son, mouvement de la tête, bascule du moteur sur ses supports, palette qui bouge sous les doigts, vibration de la manette. La force dépend de la boîte : la boîte à simple embrayage de la SVJ secoue bien plus que le convertisseur de la RS6.
- Les roues qui tournent sont floues le long de leur rotation, toujours. Le flou de vitesse du décor, le flou d'arrière-plan, le grain et l'optique sont des options, éteintes au départ pour que l'image soit nette.

## Heures et ciel

Cinq moments fixes, et « Les heures passent » : un jour complet dure environ dix minutes. Le soleil, le ciel, la brume et l'exposition glissent d'un moment au suivant. Les nuages dérivent avec le vent.

Le ciel vient de panoramas photographiés, pas de nuages en volume. Les matins réutilisent les panoramas du soir tournés d'un demi-tour.

## Caméras

Sept vues, plus une caméra libre (touche U, ou appui long sur Select). Elle arrête le temps ou laisse la voiture rouler seule dans sa voie. Zoom de 8 à 95°, photo enregistrée en PNG à la définition de l'écran (T, ou X à la manette). En conduite simple, elle s'ouvre par le bouton Photo du menu.

**Ralenti de la question** : la composition disperse 30 échantillons en spirale, étirés depuis le centre et plus larges vers les bords, puis comble avec le premier niveau du bloom. Couleurs, lumière et son baissent avec le même coefficient (`post.fx.slow`, `audio.slow`).

**Flous larges** : au-delà de quelques pixels, la profondeur de champ et le ralenti lisent une copie réduite de l'image (la moitié des lignes, un quart à partir de 1440), déjà filtrée. Trente échantillons suffisent alors sans grain. Cette copie n'est calculée que si l'un des deux est actif.

**Voitures du trafic** : elles partageaient leur matière avec les bateaux lointains, dont le modèle n'a pas de normales. three.js compilait un programme à facettes et le gardait pour toutes les voitures de la ville. Les bateaux lointains ont maintenant leur propre matière, et `tests/smoke.mjs` refuse tout nouveau partage de ce genre. `tools/assets/traffic_cars.mjs` a ajouté les feux arrière absents du Range Rover et retiré la Classe S, sans vitres latérales ni lunette.

## Son des alentours

- Trois véhicules proches ont leur propre voix : pneus, moteur, position et effet Doppler par délai variable.
- Plaquettes sur les disques, sifflement possible d'un disque froid à basse vitesse, chocs de suspension.
- Le crissement vient du pneu qui glisse.
- Une colline ou un mur de tunnel entre la caméra et la voiture étouffe le son. Les immeubles ne sont pas encore pris en compte.

## Niveaux

| Niveau | Réflexions en espace écran | Ombres de contact | Lumière dans l'air | Rétroviseurs extérieurs | Ombres |
|---|---|---|---|---|---|
| Performance | non | non | non | non | 1024 |
| Moyen | 16 pas | oui | non | oui | 2048 |
| Élevé | 26 pas | oui | oui | oui | 2048 |
| Ultra réaliste | 40 pas | oui | oui | oui | 4096 |
| Cinéma (images fixes) | 64 pas | oui | oui | oui | 4096 |

La lumière renvoyée n'existe qu'en Ultra et en Cinéma. La résolution interne baisse d'elle-même quand la carte graphique ne suit pas. La sortie reste native.

## Cadence

Le choix « Images par seconde visées » (Réglages, Image et son) va de 60 à 240, ou suit l'écran. Le jeu mesure le temps que la carte graphique passe sur chaque image et règle le coût pour tenir la cadence.

- Ordre de ce qui baisse, du moins visible au plus visible : nombre de pixels calculés, jusqu'à la moitié de chaque côté, et en même temps l'anti-crénelage matériel, puis la lumière renvoyée, la lumière de l'air, la finesse des réflexions et des ombres. Ensuite les réflexions en espace écran. Ensuite le tiers de chaque côté. En tout dernier, l'occlusion et les ombres de contact.
- Aux derniers pas, les réflexions vivantes et les rétroviseurs sont redessinés moins souvent : chacun est une image de plus à calculer.
- La première seconde et demie, les mesures sont courtes et le jeu saute directement au bon pas. Il apprend aussi, en comparant deux pas, la part du coût qui ne dépend pas du nombre de pixels.
- Quand le processeur est en retard, la définition ne bouge pas, elle n'y ferait rien. Les réflexions vivantes et les rétroviseurs passent à 33 par seconde, ce qui lui enlève des appels de dessin.
- Le pas trouvé est gardé par mode, taille d'image, cadence, choix de super résolution et carte graphique. Il sert de départ la fois suivante.
- « Compteur en conduite » donne la cadence, ce qui la limite et le nom de la carte graphique. Si le jeu tourne sur la puce du processeur ou sans carte graphique, il le dit une fois et indique le réglage de Windows à changer.
- La physique tourne à 240 pas par seconde et l'image est interpolée entre deux pas : elle reste régulière quelle que soit la cadence.
- Le flou des roues correspond à une pose de 8,5 ms, quelle que soit la cadence.
- Bateaux, ville et objets de la route sont regroupés par secteur : 1 014 appels de dessin ramenés à 441 devant le port, 6,67 millions de triangles à 4,40, image inchangée (écart moyen de 0,10 sur 255).
- Les programmes graphiques sont compilés avant le départ, avec la bonne cible, pour éviter les à-coups des premières secondes.

@@PASS@@

La cadence réelle dépend de la carte graphique et de l'écran. Elle n'a pas pu être mesurée ici : les essais tournent sur un rendu logiciel. « Compteur en conduite » l'affiche.

## Mesures

Temps d'une image sur un rendu logiciel (processeur seul, 640 × 360, niveau Moyen, meilleure image sur huit). Ces valeurs servent à comparer deux versions, pas à prévoir la fluidité sur une carte graphique.

| Vue | Version précédente | Cette version |
|---|---|---|
| Poursuite, Monaco | 1070 ms | 1130 ms |
| Cockpit, corniche | 1058 ms | 1271 ms |

Le cockpit coûte plus cher à cause des rétroviseurs extérieurs, dessinés à tour de rôle.

## Allègement des vues de conduite

Même méthode de mesure (rendu logiciel, niveau Élevé, 960 × 540, port), donc comparaison entre versions seulement.

| Poste | Avant | Après |
|---|---|---|
| Poursuite, image entière | 5055 ms | 2248 ms |
| Poursuite, décor et voiture | 4142 ms | 1746 ms |
| Cockpit, image entière | 6177 ms | 3181 ms |
| Reflets en direct | 647 ms | 155 ms |

- Terrain : seules les couches présentes sont lues, les falaises sur leurs axes utiles, le bruit vient d'une petite texture.
- Reflets en direct : le flou des reflets se calculait d'un coup, une image sur sept. Il est étalé sur quatre images et lit 32 échantillons au lieu de 256.
- Rétroviseurs et reflets : une seule vue secondaire par image du jeu, avec des matériaux simplifiés.
- Ombres lointaines du décor fixe gardées d'une image à l'autre.
- Dessiner « du plus proche au plus loin » par famille d'objets a été essayé et abandonné : l'image coûtait deux fois plus.

## Chargement

Le garage s'ouvre d'abord, Monaco se construit derrière.

1. Premier temps : garage, voiture choisie, moteur graphique. Les programmes graphiques sont remis tous ensemble au pilote, qui les prépare en parallèle.
2. Second temps, garage à l'écran : fichiers de Monaco, construction par tranches de quelques millisecondes, envoi des textures et des volumes un par un, programmes de la route, puis l'autre voiture. La ligne sous « Prendre la route » montre l'avancée. La ville sort de la brume quand elle est prête.
3. Départ avant la fin : le film commence, puis un écran noir indique le pourcentage jusqu'à l'arrivée de Monaco.
4. Fichier manquant ou réseau coupé : le garage continue, « Prendre la route » réessaie.

Les images sont décodées hors du fil principal, et libérées une fois sur la carte graphique. La page annonce ses modules d'avance (`tools/preload.mjs`). Un fichier dont l'adresse porte l'empreinte est gardé un an par le navigateur.

Mesuré sur la même machine de test, sans carte graphique, dessin neutralisé pour ne compter que le travail du jeu, niveau Élevé :

| | Avant | Après |
|---|---|---|
| Garage utilisable, fichiers locaux | 10,7 s | 2,2 s |
| Garage utilisable, ligne à 50 Mb/s | 15,6 s | 4,8 s |
| Téléchargé avant le garage | 47 Mo | 16,7 Mo |
| Programmes graphiques avant le garage | 111 | 58 |

Monaco est prête environ au même moment qu'avant, mais le joueur est déjà dans le garage. L'image finale est la même au pixel près, vérifiée sur dix vues. Les temps sur un vrai PC restent à relever : seuls les rapports sont transposables.

## Techniques utilisées

- Courbe AgX (Troy Sobotka), approximation de Benjamin Wrensch, licence MIT.
- Netteté inspirée de FidelityFX RCAS (AMD, licence MIT), bornée pour ne pas créer de contour.
- Contraste en puissance autour du gris moyen : le contraste linéaire d'avant rendait noir pur tout ce qui était plus de trois diaphragmes et demi sous le gris moyen.
- Bruit à gradient entrelacé (Jorge Jimenez, 2014).
- Anti-crénelage temporel avec limitation par voisinage, réflexions en espace écran par marche en perspective, projection triplanaire : techniques publiées, code écrit pour ce projet.

Aucune bibliothèque n'a été ajoutée.

## Ce qui n'est pas atteint

- Pas de lancer de rayons. Le rebond de lumière du niveau Ultra ne connaît que ce qui est à l'écran.
- Les voitures du trafic et les passants n'ont pas de déplacement propre dans la super résolution : à 33 %, ils sont un peu moins fins que le décor.
- Nuages photographiés, sans volume.
- Pas d'enregistrement de RS6 C8 ni d'Aventador SVJ : le V12 part d'enregistrements libres d'autres voitures, le V8 est entièrement calculé ([sources](CONDUITE.md)).
- Aucun essai avec une manette physique, à l'oreille, ni sur une vraie carte graphique dans l'environnement de développement.
