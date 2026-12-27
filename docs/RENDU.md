# Rendu, effets et sensations : audit, fonctionnement, limites

Le jeu tourne dans un navigateur ou dans son [application de bureau](APPLICATION.md), avec le même moteur. Ce document dit ce que ce choix permet, ce que chaque passe calcule, et ce qui n'est pas atteint.

## Moteur et capacités réelles

- three.js r187 sur WebGL2, modules servis tels quels, sans outil de compilation.
- Tous les effets sont des shaders qui tournent sur la carte graphique. Aucun filtre CSS n'est utilisé sur l'image.
- Limites de WebGL2 : pas de lancer de rayons matériel, pas de calcul généraliste (compute), une seule file de rendu. L'illumination globale en temps réel n'est donc pas proposée. La lumière indirecte vient du ciel, d'une réflexion de l'environnement mise à jour en route, et de l'occlusion.

## Ordre d'une image

1. Réflexions vivantes : une face de cube par image autour de la voiture, rétroviseur intérieur une image sur deux, rétroviseurs extérieurs quand ils sont visibles.
   Chaque réflexion retient aussi la distance de ce qu'elle montre. La carrosserie et la route mouillée retrouvent ainsi le bon point du décor, au lieu de le supposer infiniment loin. Écart avec une vraie prise de vue faite depuis la tôle : 57 % de moins vers le sol, 30 % de moins au-dessus de l'horizon. C'est une approximation, pas du ray tracing : ce qui était caché depuis le point de prise de vue reste inconnu.
2. Ombres du soleil sur deux cascades.
3. Scène en HDR, avec profondeur. La route et les surfaces mouillées écrivent leur brillance dans le canal alpha.
4. Occlusion ambiante et ombres de contact (marche dans la profondeur vers le soleil).
5. Réflexions en espace écran : marche en perspective, puis dichotomie. Filtre 3 × 3 pour éliminer le bruit, échantillon isolé trop brillant ramené à ses voisins.
6. Lumière diffusée par l'air : rayons entre les immeubles et les arbres, faisceaux des phares.
7. Nuages de particules à demi-résolution, fondus au contact du décor.
8. Anti-crénelage temporel vers la résolution native, avec suivi séparé de la carrosserie.
9. Œil : luminosité moyenne pondérée vers le centre, suivie dans le temps sur la carte graphique.
10. Bloom, puis composition : flou de vitesse, rotation des jantes, profondeur de champ, air chaud, reflets d'objectif, courbe AgX.
11. Netteté adaptative et tramage.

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
- Flou de vitesse : nul à l'arrêt, croissant avec la vitesse. Les roues ont leur propre flou.

## Heures et ciel

Cinq moments fixes, et « Les heures passent » : un jour complet dure environ dix minutes. Le soleil, le ciel, la brume et l'exposition glissent d'un moment au suivant. Les nuages dérivent avec le vent.

Le ciel vient de panoramas photographiés, pas de nuages en volume. Les matins réutilisent les panoramas du soir tournés d'un demi-tour.

### Nuit

- **Étoiles** : les plus brillantes sont à leur vraie place et à leur éclat relatif, elles tournent avec l'heure et apparaissent par ordre d'éclat quand la nuit tombe. Les plus faibles et la Voie lactée sont tirées au hasard selon une densité plausible.
- **Lune** : dessinée environ deux fois plus grande qu'en réalité, sinon elle se réduit à quelques pixels.
- **Feux de croisement** : coupure à l'horizon de la voiture, lumière portée loin, sol proche peu éclairé. La forme est réglée à l'œil, pas relevée sur les phares réels.
- **LED d'habitacle** : six zones calculées dans la matière de l'habitacle. Elles éclairent cuir, carbone et moquette, mais ne projettent pas d'ombre.

## Caméras

Sept vues, plus une caméra libre (touche U, ou appui long sur Select). Elle arrête le temps ou laisse la voiture rouler seule dans sa voie. Zoom de 8 à 95°, photo enregistrée en PNG à la définition de l'écran (T, ou X à la manette). En conduite simple, elle s'ouvre par le bouton Photo du menu.

**Ralenti de la question** : la composition disperse 30 échantillons en spirale, étirés depuis le centre et plus larges vers les bords, puis comble avec le premier niveau du bloom. Couleurs, lumière et son baissent avec le même coefficient (`post.fx.slow`, `audio.slow`).

**Flous larges** : au-delà de quelques pixels, la profondeur de champ et le ralenti lisent une copie de l'image à demi-taille, déjà filtrée. Trente échantillons suffisent alors sans grain. Cette copie n'est calculée que si l'un des deux est actif.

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

La résolution interne baisse d'elle-même quand la carte graphique ne suit pas. La sortie reste native.

## Cadence

Le choix « Images par seconde visées » (Réglages, Image et son) va de 60 à 240, ou suit l'écran. Le jeu mesure le temps que la carte graphique passe sur chaque image et règle le coût pour tenir la cadence.

- Ce qui baisse, par petits pas : le nombre de pixels calculés, puis en même temps l'anti-crénelage matériel, la lumière de l'air, la finesse des réflexions et des ombres. Les réflexions en espace écran ne s'arrêtent qu'au tout dernier pas. La sortie reste à la taille native de l'écran, et l'anti-crénelage temporel reconstruit l'image.
- Le niveau trouvé est gardé par mode, taille d'image et cadence. Il sert de départ la fois suivante.
- La physique tourne à 240 pas par seconde et l'image est interpolée entre deux pas : elle reste régulière quelle que soit la cadence.
- Le flou de vitesse correspond à une pose de 8,5 ms, quelle que soit la cadence. À 240 images par seconde, il couvre donc deux images.
- Bateaux, ville et objets de la route sont regroupés par secteur : 1 014 appels de dessin ramenés à 441 devant le port, 6,67 millions de triangles à 4,40, image inchangée (écart moyen de 0,10 sur 255).
- Les programmes graphiques sont compilés avant le départ, avec la bonne cible, pour éviter les à-coups des premières secondes.

La cadence réelle dépend de la carte graphique et de l'écran. Elle n'a pas pu être mesurée ici : les essais tournent sur un rendu logiciel. « Compteur en conduite » l'affiche.

## Mesures

Temps d'une image sur un rendu logiciel (processeur seul, 640 × 360, niveau Moyen, meilleure image sur huit). Ces valeurs servent à comparer deux versions, pas à prévoir la fluidité sur une carte graphique.

| Vue | Version précédente | Cette version |
|---|---|---|
| Poursuite, Monaco | 1070 ms | 1130 ms |
| Cockpit, corniche | 1058 ms | 1271 ms |

Le cockpit coûte plus cher à cause des rétroviseurs extérieurs, dessinés à tour de rôle.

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
- Netteté inspirée de FidelityFX RCAS (AMD, licence MIT).
- Bruit à gradient entrelacé (Jorge Jimenez, 2014).
- Anti-crénelage temporel avec limitation par voisinage, réflexions en espace écran par marche en perspective, projection triplanaire : techniques publiées, code écrit pour ce projet.

Aucune bibliothèque n'a été ajoutée.

## Ce qui n'est pas atteint

- Pas de lancer de rayons ni d'illumination globale dynamique.
- Nuages photographiés, sans volume.
- Pas d'enregistrement de RS6 C8 ni d'Aventador SVJ : le V12 part d'enregistrements libres d'autres voitures, le V8 est entièrement calculé ([sources](CONDUITE.md)).
- Aucun essai avec une manette physique, à l'oreille, ni sur une vraie carte graphique dans l'environnement de développement.
