"""Makes the content of the game from what the pipelines have written to Import.

UnrealEditor.exe Corniche.uproject -ExecutePythonScript="<project>/Content/Python/build_world.py [step ...] [--force]", or `py build_world.py` in the console of the editor.
"""
import importlib
import sys

import corniche
from corniche import assets, build, cars, materials, shaders, textures, world

for module in (corniche, shaders, assets, textures, materials, world, cars, build):          # an editor that stays open keeps old versions
    importlib.reload(module)

build.main(sys.argv[1:])
