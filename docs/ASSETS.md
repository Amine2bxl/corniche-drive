# Fichiers 3D et textures

## Organisation

    assets/models/   voitures, garage, mains, circulation (.glb)
    assets/tex/      matières (.webp)
    assets/env/      ciels
    assets/world/    relief, routes, bâtiments
    tools/assets/    scripts qui fabriquent et allègent les modèles

## Noms

- Modèles : `voiture.glb`, version haute définition `voiture_hd.glb`, pièces ajoutées `voiture_cabin.glb`.
- Pièces dans un modèle : `groupe|matière`, par exemple `int|chrome` ou `WF|caliper`. Le jeu choisit la matière d'après ce nom.
- Textures : `nom_diff`, `nom_nor`, `nom_rough`, suffixe `_hd` pour la version 2K.

## Ville

- `js/facade.js` : plan des ouvertures, écrit deux fois. `opening()` place les vraies pièces près de la route, `PLAN` creuse les mêmes ouvertures dans le mur au pixel près. Changer l'un impose de changer l'autre.
- `js/ornament.js` : corniches, balcons, volets, stores, enseignes. Pièces répétées, chargées autour de la voiture.
- `js/street.js` : voitures garées, terrasses, bancs, bornes, panneaux.
- `assets/models/street.glb` : mobilier de rue et voitures allégées pour la distance. Fabriqué par `street.py`, puis `optimize-street.mjs`.
- `cars_far.mjs` ajoute au même fichier la silhouette des voitures vues à plus de 170 m (environ 320 triangles).
- Les noms de commerces sont inventés.

## Circulation et piétons

- `js/traffic.js` : de 0 à 60 voitures, réglage « Circulation ». Les tampons suivent le nombre choisi, chaque file est tenue dans l'ordre.
- `js/crowd.js` : de 0 à 120 piétons, réglage « Piétons ». `walkways()` calcule la bande libre de chaque trottoir à partir du relevé, des façades, des lampadaires, des arbres et du mobilier. Personne ne traverse la chaussée. À zéro, aucun fichier n'est lu.
- `assets/models/people.glb` : huit personnes, trois niveaux de détail (6 000, 1 500 et 400 triangles). `people.bin` : squelettes et cinq mouvements. `assets/tex/people_*` : couleur, relief, et une seule planche pour les lointains.
- Fabrication : `tools/assets/people.py` (Blender) puis `people.mjs`. Source : Microsoft Rocketbox, licence MIT, texte dans `assets/models/people-LICENSE.txt`. Seulement des adultes.
- Ajouter une personne : l'écrire dans la liste de `people.py`, relancer les deux scripts, ajouter ses couleurs de vêtement dans `DYES`.

## Formats et limites

| Élément | Règle |
|---|---|
| Modèle | GLB, compression meshopt, positions quantifiées |
| Axes | mètres, avant +Z, haut +Y, gauche +X |
| Texture | WebP, côtés en puissance de deux, 4 096 au maximum |
| Voiture standard | RS6 770 000 triangles, SVJ 520 000 |
| Voiture haute définition | 1 250 000 triangles |
| Pièces d'habitacle | 110 000 triangles |
| Mobilier de rue | 2 600 triangles par objet |
| Piéton | 6 000 triangles de près |

`tests/assets.test.mjs` vérifie ces règles.

## Ajouter ou modifier un modèle

1. Vérifier la licence. Refuser tout fichier sans licence claire.
2. Préparer le modèle dans Blender avec les noms ci-dessus. `rs6_cabin.py` et `garage.py` montrent la méthode. Le dossier de travail est donné par la variable `ASSET_WORK`.
3. Alléger avec `tools/assets/optimize.mjs`. Contrôler de près les petits emblèmes : l'allègement peut les détruire. `copy-mesh.mjs` les reprend depuis la version haute définition.
4. Lancer `node tools/manifest.mjs`, puis les tests.
5. Ajouter l'auteur et la licence dans les crédits du jeu.

Les scripts d'allègement demandent `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, `meshoptimizer` et `sharp`. Les modèles sources complets ne sont pas dans le dépôt à cause de leur taille.
