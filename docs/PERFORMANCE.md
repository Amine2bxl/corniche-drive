# Fluidité des trois vues : cause, correction, mesures

## Ce qui n'allait pas

Les vues troisième personne et cockpit dessinaient les écrans du tableau de bord dans un canevas 2D, puis envoyaient ce canevas entier à la carte graphique plus d'une image sur deux. La vue avant ne montre pas ces écrans : elle n'envoyait rien. C'est la seule grande différence trouvée entre les trois vues, et elle fait attendre le processeur et la carte l'un après l'autre.

C'est la cause **très probable** de la chute de 90 %. Elle n'est pas prouvée sur le PC concerné : il faut une vraie carte graphique pour cela (voir « Mesurer sur son PC »).

## Ce qui a changé

- Les écrans sont dessinés par un second fil du processeur (`js/screens-worker.js`). Seules les zones modifiées partent vers la carte.
- Aucune baisse de définition, d'effet ou de distance d'affichage.
- Les changements de vue glissent d'une caméra à l'autre au lieu de sauter.

## Avant et après

RS6, port, 50 km/h, niveau Moyen, 256 × 144, même machine, deux séries concordantes. « Avant » est la version publiée (c8fae64).

| Par image | Avant : avant / 3e pers. / cockpit | Après : avant / 3e pers. / cockpit |
|---|---|---|
| Canevas copié vers la carte | 0 / 2 341 / 2 630 Ko | 0 / 0 / 0 Ko |
| Total envoyé à la carte | 31 / 2 378 / 2 670 Ko | 48 / 447 / 634 Ko |
| Temps du fil principal (médiane) | 9,3 / 18,1 / 16,2 ms | 9,8 / 12,8 / 11,4 ms |
| Appels de dessin (environ) | 330 / 500 / 430 | 350 / 540 / 460 |
| Triangles (millions, environ) | 3,2 / 4,4 / 3,8 | 3,1 / 4,4 / 3,8 |

Avant, la troisième personne occupait le processeur presque deux fois plus que la vue avant. L'écart restant est d'environ un tiers : cette vue montre plus de décor. Les kits, les plaques et les LED ajoutent 20 à 40 appels de dessin. Le démarrage jusqu'au garage est inchangé (environ 20 s sur cette machine sans carte graphique, tous les modèles compris).

## Mesurer sur son PC

Réglages, Image et son, « Mesurer la fluidité ». Les trois vues roulent au même endroit, à la même vitesse, sous la même lumière et à la même définition. Le rapport donne pour chacune : images par seconde, 1 % les plus lentes, temps moyen et pire image, pics, temps du processeur et de la carte, appels de dessin, mémoire vidéo estimée. Il se copie, rien n'est envoyé.

## Ce qui n'est pas connu

- **Images par seconde réelles, 1 % low, temps de la carte graphique** : les essais tournent sur un rendu logiciel. Seule la mesure du jeu, sur le PC, peut les donner.
- La mémoire vidéo est une estimation, le pilote ne la communique pas.

## Contrôles automatiques

- `tests/views.mjs rs6|svj` échoue si une vue recommence à copier un canevas, relit la carte ou coûte beaucoup plus que les autres.
- `tests/cams.mjs rs6|svj` contrôle stabilité, distance, absence de traversée de la carrosserie et transitions.
