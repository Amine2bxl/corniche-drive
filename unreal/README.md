# Corniche Drive sous Unreal Engine 5

Version Unreal du jeu, construite en parallèle du jeu web. Tout tient dans ce dossier. Le site et l'application de bureau ne l'embarquent pas (`.vercelignore`, `tools/files.mjs`).

## Jouer, en trois étapes

Il faut un PC Windows avec les [quatre programmes](#installer-et-jouer) de la liste plus bas.

1. Mettre le dépôt à jour, ou le télécharger : [archive du jeu](https://github.com/Amine2bxl/corniche-drive/archive/refs/heads/main.zip), à extraire dans un dossier court, par exemple `C:\Corniche`.
2. Double-cliquer sur `unreal\Setup.bat` et le laisser aller au bout. La première fois est longue : il fabrique tout le monde.
3. Double-cliquer sur `unreal\Play.bat`.

Si l'un des deux s'arrête, il écrit un seul fichier à envoyer pour faire réparer : `unreal\Saved\Corniche\Rapport.txt`.

## État au 28 décembre 2026

**Vérifié hors d'Unreal**

- Physique, transmission, aides, caméras, météo, ciel, lampadaires, effets, son et circulation : noyau C++ sans dépendance au moteur, 105 essais, avec deux compilateurs et les contrôles de mémoire. Les 50 premiers sont aussi passés sous Windows, où ce noyau compile et se charge dans Unreal 5.9. Les deux voitures font le tour complet de la route mesurée sans quitter l'asphalte.
- Monde construit depuis les relevés publics : 23,6 km de route, collines, 11 447 bâtiments, 123 000 pièces de façade et de mobilier, 106 000 arbres placés là où le laser les a vus, mer, côte jusqu'à 65 km, quatre ports et 935 bateaux, 7 700 lampes le long des vraies rues.
- RS6 et SVJ : carrosserie, habitacle, moteur, roues et pneus fabriqués avec Blender, aux cotes du constructeur.
- Circulation : jusqu'à 24 voitures qui tiennent leur droite et leurs distances, freinent avant les virages et derrière le joueur, ralentissent en ville, s'arrêtent après un choc puis repartent. Les trois modèles du jeu web sont décodés octet pour octet.
- Matières, ciel, éclairage des rues et effets : compilés avec le compilateur de Microsoft, puis vus de jour, au coucher du soleil, sous la pluie et de nuit dans un aperçu par lancer de rayons fait hors du moteur. Celle des autres voitures n'a passé que le compilateur de Khronos.

**Écrit, pas encore vérifié dans Unreal**

- Module de jeu : écran de chargement, voiture conduisible, déformations, son, tableau de bord, phares, lampadaires, ciel, fumée, embruns, pluie, traces, chute en mer et retour sur la route, profils graphiques, mesures automatiques. Chaque nom du moteur qu'il emploie a été comparé à la documentation d'Unreal 5.9 ; pour la circulation, à la documentation en ligne d'Epic.
- Circulation : corps physiques de deux tonnes, matière, feux de nuit, feux stop. Jamais compilée avec Unreal.
- Module d'éditeur et scripts qui importent le monde et les voitures. Ils ont tourné contre un faux module bâti sur la documentation Python d'Epic, jamais dans l'éditeur.
- Installation en une commande : essayée avec un faux moteur.
- Aucune image ni mesure de fluidité de ce contenu ne vient encore d'Unreal.

**Reste à faire**

- Bruit des autres voitures, que le jeu web fait entendre.
- Brouillard volumétrique, coupure des feux de croisement, remous autour d'une voiture qui coule.
- Scène de référence : captures et mesures avant et après.
- DLSS et Reflex, facultatifs : le projet doit s'ouvrir sans le module de NVIDIA.

## Installer et jouer

Il faut, sous Windows :

- Unreal Engine 5.9, depuis l'Epic Games Launcher ;
- Visual Studio avec le développement de jeux en C++ ;
- [Python](https://www.python.org/downloads/) 3.11 ou plus récent ;
- [Blender](https://www.blender.org/download/) 5.0 ou plus récent, pour les voitures : sans lui, des formes simples les remplacent ;
- 25 Go libres et une connexion : le monde n'est pas dans le dépôt, il se fabrique depuis les relevés publics.

Double-cliquer sur `Setup.bat`. Il installe les bibliothèques, construit le monde et les voitures, compile le jeu, importe tout dans Unreal et règle la carte de départ. Relancé après une mise à jour, il ne refait que ce qui a changé. S'il s'arrête, il dit pourquoi ; le détail est dans `Saved/Corniche/Setup/`, et l'essentiel dans `Saved/Corniche/Rapport.txt`.

Ensuite, `Play.bat` lance le jeu et `Corniche.uproject` ouvre l'éditeur. Un écran cache le monde tant que des matières se préparent : plusieurs minutes au premier lancement, bien moins ensuite. Une voiture tombée à l'eau flotte, se remplit, puis revient sur la route.

| Touche | Manette | Action |
| --- | --- | --- |
| ZQSD (WASD) ou flèches | gâchettes, manche gauche | conduire |
| Espace | X | frein à main |
| C ou Tab | Y | changer de vue |
| B | clic du manche droit | regarder derrière |
| V | | changer de voiture |
| M | B | mode de conduite |
| X, puis E et A (E et Q) | RB et LB | boîte manuelle, rapport supérieur et inférieur |
| O | croix bas | contrôle de stabilité |
| J | croix haut | pleins phares |
| 1, 2, 3 | croix gauche, croix droite | clignotant gauche, feux de détresse, clignotant droit |
| Retour arrière | Retour | replacer et réparer la voiture |
| P | | conduite automatique |
| G | | profil graphique suivant |
| H | | mesures |
| Échap, deux fois | | quitter |

Dans la console :

| Commande | Effet |
| --- | --- |
| `Corniche.Rain 6 1` | pluie en millimètres par heure ; 1 : tout de suite |
| `Corniche.Clouds 0.4 5 1` | part du ciel couverte, vent en m/s |
| `Corniche.Time 19.5 60` | heure, puis vitesse du temps |
| `Corniche.Date 10 26` | mois et jour : soleil, étoiles et phase de la lune suivent |
| `Corniche.Go 4600 90` | mètres le long de la route, puis km/h |
| `Corniche.Lamps high` | `high`, `left`, `right`, `hazard` |
| `Corniche.Traffic 14` | nombre d'autres voitures, de 0 à 24 ; chaque profil graphique a le sien |
| `Corniche.Profile` | `Fluid144` (au départ), `HighPerformance`, `UltraRealtime`, `UltraCinematic` |
| `Corniche.Run Straight Lap` | essais mesurés, résultats dans `Saved/Corniche/` |

### Images par seconde

Le jeu démarre dans le profil `Fluid144`, qui vise 144 images par seconde sans images générées : pas d'éclairage Lumen, reflets de ce qui est à l'écran, pas de flou de mouvement, définition interne de 45 à 67 % reconstruite par Unreal. Il s'allège seul si la carte ne suit pas. La touche G passe aux profils plus beaux et plus lents, qui visent 90 et 60 images par seconde. 144 est un objectif : il n'a encore été mesuré sur aucune carte.

## Une étape à la fois

| Commande | Effet |
| --- | --- |
| `Setup.bat world` | relevés, route, bâtiments, végétation, mer, ciel, textures, dans `Import/` |
| `Setup.bat cars` | les deux voitures, avec Blender |
| `Setup.bat compile` | code C++ |
| `Setup.bat import` | textures, matériaux, maillages et carte `/Game/Generated/Maps/Corniche` |
| `Setup.bat measure` | essais mesurés des deux voitures : images par seconde, 1 % bas, p99, à-coups. Environ 25 minutes |
| `Setup.bat --force` | tout refaire |

Si un programme n'est pas trouvé : `Setup.bat --engine "D:\Epic Games\UE_5.9"` ou `Setup.bat --blender "D:\Blender 5.3"`.

## Tests

```bash
cmake -S unreal/Tests/Core -B build-core -DCMAKE_BUILD_TYPE=Release
```

```bash
cmake --build build-core --config Release
```

```bash
ctest --test-dir build-core -C Release
```

```bash
python unreal/Tests/config_test.py
```

```bash
python unreal/Tests/setup_test.py
```

```bash
python unreal/Tests/cars_test.py
```

```bash
python unreal/Tests/pipeline_test.py
```

```bash
python unreal/Tests/shader_test.py
```

`pipeline_test.py` et `cars_test.py` contrôlent aussi ce que les deux chaînes ont fabriqué, si `Import/` est là. `shader_test.py` compile les matériaux si la variable `DXC` donne le chemin de `dxc`.

L'aperçu hors d'Unreal (`Pipeline/corniche_preview`) dessine le monde avec les mêmes textes de matériaux, sans carte graphique : `python -m corniche_preview --help`.

## Sources et licences

**Voitures.** Modèles 3D de Sketchfab, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), découpés, réparés, remis aux cotes et rhabillés : Audi RS 6 par AWMehmet52. Habitacle et jante RS7 par PisanoIndustries. Aventador SVJ et jantes par Lambo_SC04 (SDC). Habitacle, moteur et aérodynamique SVJ par blackcube4. Jantes Vossen par jonver87. BBS LM par Lexyc16. Circulation par sipanbareyan, tosbin, lplp32 et ministephen, modèles allégés et réassemblés par le jeu web. Projet non commercial, sans lien avec Audi ni Lamborghini ; noms et logos appartiennent à leurs propriétaires.

**Monde.**

- Relief, hauteur des bâtiments et des arbres, bord de la route, photographies aériennes : IGN, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/), par la [Géoplateforme](https://data.geopf.fr/). Contours des bâtiments : BD TOPO de l'IGN, par les données du jeu web. Rues où se dressent les lampadaires : [BD TOPO](https://geoservices.ign.fr/bdtopo) également.
- Tracé de départ de la route : © les contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL.
- Relief au-delà de la carte : Copernicus DEM GLO-30. © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni sous COPERNICUS par l'Union européenne et l'ESA ; tous droits réservés.
- Couleurs au-delà de la carte : EOxCloudless, https://cloudless.eox.at, par EOX IT Services GmbH (contient des données Copernicus Sentinel modifiées de 2016), CC BY 4.0.

**Ciel.** Étoiles : Yale Bright Star Catalogue, 5e édition, Hoffleit et Warren, par la [HEASARC](https://heasarc.gsfc.nasa.gov/W3Browse/star-catalog/bsc5p.html) de la NASA. Lune : [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/), NASA's Scientific Visualization Studio, sonde Lunar Reconnaissance Orbiter.

**Matières.** [Poly Haven](https://polyhaven.com/license), CC0 : auteurs dans `Pipeline/corniche_world/textures.json`. Police Barlow, licence SIL OFL 1.1.

**Son.** Aucun enregistrement : moteurs, échappements, pneus, vent et boîte sont calculés en direct.

À ne jamais versionner, le dépôt est public : code source d'Unreal, module DLSS de NVIDIA, `Config/DefaultInput.ini` et la section `AndroidFileServer` que l'éditeur ajoute seul (elle contient un jeton).
