"""Builds the world: python -m corniche_world [step ...]. Without a step, all of them in order. Results go to unreal/Import, which is not kept in the repository."""
import sys
import time

from . import city, layout, modules, noise, photo, relief, road, route, street, terrain, textures

STEPS = {
    "relief": relief.run,        # laser survey of IGN, the sea cut out
    "route": route.run,          # the road as measured: Data/route.bin
    "layout": layout.run,        # what stands on each side of it
    "terrain": terrain.run,      # meshes of the hills
    "road": road.run,            # meshes of the road
    "modules": modules.run,      # windows, shutters, balconies, lamps: drawn once
    "city": city.run,            # 11,000 buildings, open walls where a driver sees them
    "street": street.run,        # guard rails, balustrades, lamps
    "photo": photo.run,          # aerial photographs
    "textures": textures.run,    # surfaces of Poly Haven
    "noise": noise.run,          # stains and wear of all materials
}


def main(names):
    unknown = [name for name in names if name not in STEPS]
    if unknown:
        sys.exit(f"unknown step: {', '.join(unknown)}. Steps: {', '.join(STEPS)}")
    for name in names or STEPS:
        start = time.perf_counter()
        STEPS[name]()
        print(f"{name}: {time.perf_counter() - start:.0f} s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
