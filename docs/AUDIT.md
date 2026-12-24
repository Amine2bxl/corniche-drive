# Audit du projet

État mesuré sur la branche `claude/image-4k-interieurs`. Les chiffres viennent du dépôt et des tests, pas d'estimations.

## Ce qui est bon et reste en place

| Domaine | État | Décision |
|---|---|---|
| Architecture | Modules ES sans étape de build, three.js r187 embarqué, environ 2 250 lignes | Conserver. Aucune migration nécessaire. |
| Carrosseries RS6 et SVJ | Modèles détaillés, sous licence CC BY 4.0 | Conserver, versions haute définition ajoutées |
| Physique | RS6 0 à 100 km/h entre 3,2 et 3,8 s, SVJ entre 2,5 et 3,1 s, boucle de 23 km parcourue par pilote automatique | Conserver, désormais couverte par un test |
| Données du monde | Relief, routes et bâtiments issus de données réelles | Conserver la structure, refaire les façades |
| Configurateur | Options, préparations, sauvegarde locale | Conserver |

## Causes des pixels et du flou, et corrections

| Constat | Cause | Correction |
|---|---|---|
| Image floue ou en escalier | Rendu interne agrandi par simple étirement | Reconstruction temporelle à la taille native de l'écran, jusqu'à 3840 × 2160 |
| Écrans, plaque et bords doublés en mouvement | Matrices en simple précision, à plusieurs kilomètres de l'origine | Matrices composées en double précision côté processeur |
| Peinture en gros carrés de près | Paillettes générées par cubes de 1,6 et 4,3 mm | Grains irréguliers de 0,4 mm, qui s'effacent avant de devenir plus petits qu'un pixel |
| Trame de points dans les ombres | Bruit fixe du filtre d'ombre de three.js | Bruit décalé à chaque image, donc moyenné |
| Arcs sur le bardage en bois | Lattes projetant une ombre sur elles-mêmes | Auto-ombrage retiré |
| Reflets LED en dents de scie | Carte de réflexion de 512 pixels | 1 024 pixels aux niveaux Ultra et Cinéma |
| Anneaux arrière de la RS6 incomplets | Allègement automatique : 58 sommets restants sur 3 255 | Emblème complet rétabli |
| Emblème absent du volant de la SVJ | Pièce manquante dans le modèle source | Emblème 3D posé dans son logement |
| Route, sol et murs flous de près | Textures 1K | Textures 2K à partir du niveau Élevé |

## Ce qui reste insuffisant

- **Façades de la ville** (corrigé à l'étape 2) : les immeubles étaient plats. Cause trouvée : le contour des 11 489 bâtiments était lu à l'envers, donc le jeu affichait la face intérieure des murs. Les façades sont refaites avec de vraies ouvertures, et le mobilier de rue est ajouté.
- **Relief et végétation éloignés** : collines lisses et arbres répétitifs.
- **Rétroviseurs extérieurs** : le miroir intérieur montre la vraie vue arrière, les deux extérieurs reflètent seulement l'environnement.
- **Mains** : posées par cinématique inverse, avec mitaines. Pas encore d'animation propre pour chaque commande.
- **Carte du GPS au garage** : vide, car la villa est loin de l'itinéraire.

## Fidélité des intérieurs

L'habitacle RS6 combine un modèle existant et des pièces reconstruites : ciel de toit, console, aérateurs, palettes, commodos, pédales, commandes de porte. L'habitacle SVJ vient d'un modèle existant complété. **Aucune cote n'a été vérifiée sur une voiture réelle ni sur des plans du constructeur.** Le résultat est ressemblant, pas certifié à l'échelle 1:1.

## Performance

| Mesure, niveau Élevé | Valeur |
|---|---|
| Triangles par image, garage avec reflet du sol | environ 7,3 millions |
| Triangles par image, conduite | environ 6,5 millions |
| Appels de dessin, conduite | environ 1 470 |
| Fichiers du jeu | 52,7 Mo, deux niveaux de détail compris |

Ces valeurs ont été relevées avec un rendu logiciel. **La fluidité sur une vraie carte graphique n'a pas été mesurée.** Le niveau de détail à distance des voitures est la première optimisation à faire si une machine peine.
