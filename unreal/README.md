# Corniche Drive sous Unreal Engine 5

Production Unreal du jeu, menée en parallèle de la version web. Tout tient dans ce dossier : la version web (`js/`, `assets/`, `tests/`…) n'est jamais modifiée d'ici, seulement lue.

## Noyau de simulation

`Source/CornicheCore` est un module C++20 sans aucune dépendance au moteur. Il se construit et se teste donc partout, sans Unreal :

```bash
cmake -S unreal/Tests/Core -B build/core -DCMAKE_BUILD_TYPE=Release && cmake --build build/core -j && ctest --test-dir build/core -j4 --output-on-failure
```
