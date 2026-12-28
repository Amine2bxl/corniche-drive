"""Builds the world: python -m corniche_world [step ...] [--force]. Results go to unreal/Import, which is not kept in the repository.

Without a step, all those that something has changed for. A step that is named always runs, and so does every step with --force.
"""
import pathlib
import sys
import time

from . import boats, city, effects, far, harbour, heaven, lamps, layout, modules, noise, photo, plants, record, relief, road, route, sea, sources, street, terrain, textures, traffic, woods

HERE = pathlib.Path(__file__).parent

STEPS = {
    "relief": relief.run,        # laser survey of IGN, the sea cut out
    "route": route.run,          # the road as measured: Data/route.bin
    "layout": layout.run,        # what stands on each side of it
    "terrain": terrain.run,      # meshes of the hills
    "far": far.run,              # Nice, Menton, Italy and the Alps on the horizon
    "sea": sea.run,              # out to the horizon, with the shallows near the shore
    "road": road.run,            # meshes of the road
    "modules": modules.run,      # windows, shutters, balconies, lamps: drawn once
    "city": city.run,            # 11,000 buildings, open walls where a driver sees them
    "street": street.run,        # guard rails, balustrades, lamps
    "boats": boats.run,          # eleven kinds of boats: drawn once
    "harbour": harbour.run,      # quays, pontoons, and the boats that the photograph shows
    "lamps": lamps.run,          # street lamps of the towns, and where every light of the night reaches
    "plants": plants.run,        # trees, shrubs and grasses: drawn once
    "woods": woods.run,          # the trees that the laser has seen, scrub, grass beside the road
    "effects": effects.run,      # rectangles for smoke, spray, sparks and rubber, drops of rain
    "traffic": traffic.run,      # the other cars
    "heaven": heaven.run,        # stars, moon, clouds, and the dome that shows them
    "photo": photo.run,          # aerial photographs, without the trees that stand there now
    "textures": textures.run,    # surfaces of Poly Haven
    "noise": noise.run,          # stains and wear of all materials
}
KEPT = ("route",)                # its result is in the repository: only made again on request


def mark(name):
    """Fingerprint of all that decides what a step makes: the modules it leans on, the web files, the route."""
    family = record.family(name, HERE)
    code = [path for module in sorted(family) for path in (HERE / f"{module}.py", HERE / f"{module}.json") if path.exists()]
    data = [sources.WORLD / file for file in sources.FILES] if "sources" in family else []
    if "route" in family and name != "route":
        data.append(route.PATH)
    if name == "traffic":
        data.append(traffic.SOURCE)
    return record.fingerprint(code, data)


def main(words):
    names = [word for word in words if not word.startswith("--")]
    unknown = [name for name in names if name not in STEPS] + [word for word in words if word.startswith("--") and word != "--force"]
    if unknown:
        sys.exit(f"unknown: {', '.join(unknown)}. Steps: {', '.join(STEPS)}; option: --force")
    for name in names or [name for name in STEPS if name not in KEPT]:
        if not names and "--force" not in words and record.fresh(name, mark(name)):
            print(f"{name}: up to date", flush=True)
            continue
        start = time.perf_counter()
        made = STEPS[name]()
        record.keep(name, made, mark(name))
        print(f"{name}: {time.perf_counter() - start:.0f} s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
