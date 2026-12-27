# Corniche Drive sous Unreal Engine 5

Version Unreal du jeu, construite en parallèle du jeu web. Tout tient dans ce dossier. Le site et l'application de bureau ne l'embarquent pas (`.vercelignore`, `tools/files.mjs`).

## État au 27 décembre 2026

**Vérifié**

- Physique, transmission, aides, caméras, météo et son : noyau C++ sans dépendance au moteur, 64 tests. Deux voitures (RS6 et SVJ) font le tour complet de la route mesurée sans quitter l'asphalte.
- Monde construit depuis les relevés publics : 23,6 km de route, collines, 11 442 bâtiments, 128 000 pièces de façade et de mobilier.
- Matériaux : compilés avec le compilateur de Microsoft, puis vus de jour, sous la pluie et de nuit dans un rendu par lancer de rayons fait hors du moteur.

**Écrit, pas encore vérifié dans Unreal**

- Module de jeu : voiture conduisible, son, tableau de bord, ciel, profils graphiques, mesures automatiques.
- Module d'éditeur et scripts qui importent le monde. Ils ont tourné contre un faux module bâti sur la documentation Python d'Epic, jamais dans l'éditeur.
- Aucune image ni mesure de fluidité de ce contenu ne vient encore d'Unreal.

**Pas commencé**

- Modèles des voitures : la voiture est une boîte sur quatre cylindres.
- Végétation, mer, horizon, bateaux.
- Pluie, fumée et projections, lumières réelles des lampadaires, DLSS et Reflex.
- Installation en une commande.

## Ouvrir le projet

Il faut Unreal Engine 5.9 et Visual Studio avec les outils C++. Ouvrir `Corniche.uproject` et accepter la compilation. La carte de départ est un modèle vide du moteur, sur lequel la voiture roule.

| Touche | Action |
| --- | --- |
| ZQSD (WASD) ou flèches | conduire |
| Espace | frein à main |
| C | changer de vue |
| V | changer de voiture |
| M | mode de conduite |
| X, puis E et A (E et Q) | boîte manuelle, rapport supérieur et inférieur |
| Retour arrière | replacer la voiture |
| P | conduite automatique, sur la route construite |
| G | profil graphique suivant |
| H | mesures |

Dans la console : `Corniche.Rain 6 1` pour la pluie, `Corniche.Time 21` pour l'heure, `Corniche.Run Straight` pour un essai mesuré. Les résultats vont dans `Saved/Corniche/`.

## Construire le monde

Il n'est pas dans le dépôt : il se refabrique depuis les sources. Prévoir 4 Go libres, dont les téléchargements.

```bash
python -m pip install -r unreal/Pipeline/corniche_world/requirements.txt
```

```bash
cd unreal/Pipeline
```

```bash
python -m corniche_world
```

Puis, dans la console de l'éditeur ouvert sur le projet, `py build_world.py`. Le compte rendu est dans `Saved/Corniche/Build.json`, la carte dans `/Game/Generated/Maps/Corniche`. Un second passage ne refait que ce qui a changé.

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
python unreal/Tests/pipeline_test.py
```

```bash
python unreal/Tests/shader_test.py
```

`pipeline_test.py` demande le monde construit. `shader_test.py` compile les matériaux si la variable `DXC` donne le chemin de `dxc`.

## Sources et licences

- Relief, hauteur des bâtiments, tracé précis de la route et photographies aériennes : IGN, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/), par la [Géoplateforme](https://data.geopf.fr/).
- Textures : [Poly Haven](https://polyhaven.com/license), CC0.
- Contours des bâtiments et route de départ : données du jeu web, `assets/world`.
- Enregistrements et modèles du jeu web : voir [docs/ASSETS.md](../docs/ASSETS.md) et [docs/CONDUITE.md](../docs/CONDUITE.md).

À ne jamais versionner, le dépôt est public : code source d'Unreal, module DLSS de NVIDIA, `Config/DefaultInput.ini` et la section `AndroidFileServer` que l'éditeur ajoute seul (elle contient un jeton).
