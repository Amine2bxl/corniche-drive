"""Builds the world: python -m corniche_world [step ...] [--force]. Results go to unreal/Import, which is not kept in the repository.

Without a step, all those that something has changed for. A step that is named always runs, and so does every step with --force.
"""
import sys
import time

from . import city, layout, modules, noise, photo, record, relief, road, route, street, terrain, textures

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
KEPT = ("route",)                # its result is in the repository: only made again on request


def main(words):
    names = [word for word in words if not word.startswith("--")]
    unknown = [name for name in names if name not in STEPS] + [word for word in words if word.startswith("--") and word != "--force"]
    if unknown:
        sys.exit(f"unknown: {', '.join(unknown)}. Steps: {', '.join(STEPS)}; option: --force")
    for name in names or [name for name in STEPS if name not in KEPT]:
        if not names and "--force" not in words and record.fresh(name):
            print(f"{name}: up to date", flush=True)
            continue
        start = time.perf_counter()
        made = STEPS[name]()
        record.keep(name, made)
        print(f"{name}: {time.perf_counter() - start:.0f} s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
