# Photoréalisme : audit, limites et suite

Objectif : qu'une capture du jeu se confonde avec une vidéo tournée dans une vraie SVJ. Ce document dit ce qui est fait, ce qui est approché et ce qui manque.

## Limite du moteur

Le jeu tourne dans un navigateur, avec three.js et WebGL2. L'application Windows affiche la même page.

| Technologie | Possible ici | Ce que le jeu fait à la place |
|---|---|---|
| Ray tracing matériel | Non. WebGL2 n'y donne pas accès, WebGPU non plus à ce jour | Reflets en espace écran, sonde de réflexion en direct, cartes d'ombre. **Ce sont des approximations, pas du ray tracing.** |
| Path tracing en temps réel | Non à une cadence jouable | Lumière du ciel recalculée, lumière rebondie approchée dans l'habitacle |
| Lumen, Nanite, MetaSounds | Non, propres à Unreal Engine | Niveaux de détail, façades construites à l'avance, son calculé dans un AudioWorklet |

**Passer à Unreal Engine 5** donnerait la lumière globale et les reflets par ray tracing. Il faut pour cela un poste Windows avec une carte RTX récente, plus de 100 Go libres et une réécriture : le code JavaScript (physique, boîte, caméras, son, interface) ne se convertit pas. Les modèles, les textures, les données de Monaco et les réglages de physique se réutilisent. Ce travail ne peut pas se faire depuis l'environnement actuel, sans carte graphique.

## Fait à cette étape

**Son de la SVJ.** Plus de boucle dont le volume monte. Douze cylindres allumés dans l'ordre 1-12-4-9-2-11-6-7-3-10-5-8 envoient leurs pulsations dans des tuyaux simulés : collecteurs, silencieux, clapets, sorties. Ralenti irrégulier, montée, charge, coupure au passage de rapport, retenue moteur et crépitements viennent de ce calcul. Seul enregistrement de V12 Lamborghini dont la licence permet l'usage : une Murciélago LP 670, mêlée à bas régime et servant de référence de timbre. **Ce n'est pas l'enregistrement d'une SVJ.** Un échantillon attribué à tort (une Huracán) et un autre d'origine inconnue ont été retirés.

**Pluie.** Gouttes sur le pare-brise, les vitres et la peinture, qui montrent le décor renversé et filent avec la vitesse. Essuie-glaces qui suivent la courbe du verre et effacent vraiment l'eau. Gouttes qui tombent éclairées par les phares, impacts au sol, route plus réfléchissante, adhérence réduite. Temps : sec, nuageux, brouillard, pluie, orage.

**Montre.** Datejust 41 à cadran chocolat : lunette cannelée, bracelet Jubilé à cinq rangs, date sous loupe, heure réelle. L'ancienne montre était enfoncée dans le poignet. La nouvelle suit la section mesurée du bras et reste fixée à lui.

**Habitacle SVJ.** Coutures à la bonne échelle et à la couleur choisie, pare-soleil sans grosse couture, lumière neutre au lieu de bleue, nuit plus sombre, garniture de toit accordée aux montants.

## Ce qui trahit encore l'image de synthèse

Par ordre d'effet sur l'image :

1. **Végétation et collines** : feuillages en masses, versants lisses, peu de vent visible.
2. **Lumière indirecte** : pas de vraie lumière globale. Les pieds de murs et le dessous des balcons restent trop uniformes.
3. **Bras et mains** : peau trop lisse, manche sans vrais plis, pas de geste pour les commodos et la console.
4. **Habitacle SVJ** : facettes visibles au coussin d'airbag et à la garniture de toit, compteurs à affiner.
5. **Rues vides** : pas de piétons. Une première version existe, retirée après le blocage de l'application.
6. **Entrée et sortie de voiture** : pas d'animation de porte, d'installation au volant ni de geste sur les rétroviseurs.
7. **Diffuseur de la SVJ** : lames un peu beiges sous les lampes du garage.
8. **Caméra** : inertie, flou et exposition existent. Il manque le grain, le souffle et les défauts d'une vraie optique embarquée.

## Non vérifié

- Le son a été comparé par mesure de spectre, pas à l'oreille.
- Aucune cote de l'habitacle, des essuie-glaces ni de la montre n'a été relevée sur l'objet réel.
- La fluidité a été vue avec un rendu logiciel seulement. La version précédente a bloqué un PC sans que la cause soit trouvée : cette étape s'essaie sur le canal « Essai » avant toute mise en ligne.
