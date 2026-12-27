"""Builds the world: python -m corniche_world [step ...]. Without a step, all of them in order. Results go to unreal/Import, which is not kept in the repository."""
import sys
import time

from . import layout, photo, relief, road, route, terrain

STEPS = {
    "relief": relief.run,        # laser survey of IGN, the sea cut out
    "route": route.run,          # the road as measured: Data/route.bin
    "layout": layout.run,        # what stands on each side of it
    "terrain": terrain.run,      # meshes of the hills
    "road": road.run,            # meshes of the road
    "photo": photo.run,          # aerial photographs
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
