"""Meshes of the pipelines, and the level that holds those of the world."""
import json
import math
import struct

import unreal

from . import assets, materials

MESHES = f"{assets.ROOT}/World"
MAP = f"{assets.ROOT}/Maps/Corniche"            # CornicheSky and the game look for a level whose name ends like this
CELL, REACH, PIECES = 512.0, 1400.0, 256.0      # metres: squares of World Partition, how far they are loaded, squares of one actor of small pieces

# How each folder of Import/world is built: [options, files at a time]. The share is what stays in the simple version, for hardware rays and distance fields.
GROUPS = {
    "terrain": [{"fallback_share": 0.05, "distance_field_scale": 0.35}, 24],
    "road": [{"fallback_share": 0.15, "distance_field_scale": 0.6, "precise_coordinates": True}, 32],
    "city": [{"fallback_share": 0.5, "distance_field_scale": 1.0}, 48],
    "sea": [{"nanite": False, "fine": True}, 24],                                   # a few flat triangles, whose normals carry the curve of the Earth
    "far": [{"fallback_share": 0.3}, 1],
    "harbour": [{"fallback_share": 0.5, "distance_field_scale": 0.5}, 40],
}
BACKDROPS = {"sea", "far"}                      # seen, but without shadow and without part in the light of the rest

# Small pieces: metres at which they are no longer drawn, whether they throw a shadow, whether Lumen's distance fields know them. Behind a window that has gone the wall shows a dark panel.
MODULES = {
    "window": (900, False, False), "window_shut": (900, False, False), "french": (900, False, False), "french_shut": (900, False, False), "sliding": (900, False, False), "door": (700, False, False), "shop": (700, False, False),
    "balcony": (1400, True, True), "bars": (280, True, False), "chimney": (1400, True, False), "cooler": (350, True, False), "stairhead": (0, True, True),
    "post": (500, True, False), "lamp": (1600, True, False), "lantern": (800, True, False), "tunnel_light": (900, False, False),
    "bollard": (260, True, False), "cleat": (90, False, False), "pedestal": (420, True, False), "pile": (700, True, False),
}
THIN = {"bars", "post", "lamp", "rope"}               # keep the surface that they cover when they become smaller than a pixel

# Plants are opaque leaves that keep the surface they cover from afar. Grass is too low to matter to Lumen, a crown is not.
LEAVES = {"preserve_area": True, "leaves": True}
GRASS, SHRUB, TREE = {**LEAVES, "fallback_share": 0.10}, {**LEAVES, "fallback_share": 0.06, "distance_field_scale": 0.4}, {**LEAVES, "fallback_share": 0.03, "distance_field_scale": 0.5}
KINDS = {**dict.fromkeys(("tuft", "dry", "mixed", "green"), GRASS), **dict.fromkeys(("lentisk", "rosemary", "cistus", "broom", "spurge", "oleander", "bougainvillea", "agave", "pear"), SHRUB)}

# Files of placements by the first word of their name: metres up to which they are drawn (0 for any distance, None for that of the module), shadow, metres up to which the wind moves them, square of one actor, always loaded.
# Woods stay at any distance, because the ground below them shows litter and no crowns. Grass goes in two steps, and nobody sees either.
SCATTERED = {
    "woods": (0.0, True, 70.0, 1024.0, True), "scrub": (260.0, True, 45.0, PIECES, False), "grass": (75.0, False, 45.0, PIECES, False), "meadow": (40.0, False, 40.0, PIECES, False),
    "boats": (0.0, True, 120.0, 1024.0, True),
}
TRAFFIC = {"fallback_share": 0.3, "distance_field_scale": 0.5, "fine": True}                                     # placed by the game
AFLOAT = {"fallback_share": 0.3, "distance_field_scale": 0.5, "preserve_area": True}                            # rails, ropes and aerials keep the surface that they cover


# Parts of the cars by the last word of their file. A body has 780,000 triangles: three files at a time. Lacquer shows every step in a surface.
BODY = {"fallback_share": 0.06, "distance_field_scale": 1.0, "fine": True}
PARTS = {"Shell": BODY, "Glass": {"nanite": False, "fine": True}}
OTHERS = {"fallback_share": 0.08, "distance_field_scale": 0.0, "fine": True}


def names_in(path):
    """Names of the meshes of a GLB file, without reading its triangles."""
    with open(path, "rb") as file:
        size = struct.unpack("<4sIII4s", file.read(20))[3]
        return [node["name"] for node in json.loads(file.read(size))["nodes"] if "mesh" in node]


def folder(group):
    return f"{assets.ROOT}/Cars" if group == "cars" else f"{MESHES}/{group.capitalize()}"


def package(module):
    """The mesh that a file of placements names: a plant, what stops a car, a boat, or one of the pieces of houses and streets."""
    for group, name in (("plants", f"SM_{module}"), ("plants", f"COL_{module}"), ("boats", f"SM_{module}")):
        if (assets.IMPORT / f"world/{group}/{name}.glb").exists():
            return f"{folder(group)}/{name}"
    return f"{folder('modules')}/SM_{module}"


def options(**changes):
    return assets.filled(unreal.CornicheMeshOptions, **{"nanite": True, "preserve_area": False, "leaves": False, "fallback_share": 0.3, "distance_field_scale": 0.0, "precise_coordinates": False, "fine": False, **changes})


def work():
    """(group, file, options, files at a time) of everything there is to build."""
    for group, (settings, size) in GROUPS.items():
        for path in sorted((assets.IMPORT / "world" / group).glob("*.glb")):
            yield group, path, settings, size
    for path in sorted((assets.IMPORT / "world/modules").glob("SM_*.glb")):
        name = path.stem[3:]
        _, _, solid = MODULES.get(name, (900, True, False))
        yield "modules", path, {"fallback_share": 1.0 if solid else 0.5, "distance_field_scale": 1.0 if solid else 0.0, "preserve_area": name in THIN}, 32
    for path in sorted((assets.IMPORT / "world/plants").glob("*.glb")):
        yield "plants", path, KINDS.get(path.stem[3:].rsplit("_", 1)[0], TREE), 8
    for path in sorted((assets.IMPORT / "world/boats").glob("SM_*.glb")):
        yield "boats", path, AFLOAT, 14
    for path in sorted((assets.IMPORT / "world/traffic").glob("SM_*.glb")):
        yield "traffic", path, TRAFFIC, 3
    for group in ("effects", "sky", "lamps"):                                       # put in their places by the game
        for path in sorted((assets.IMPORT / "world" / group).glob("SM_*.glb")):
            yield group, path, {"nanite": False}, 8
    for path in sorted((assets.IMPORT / "cars").glob("SM_*.glb")):
        yield "cars", path, PARTS.get(path.stem.rsplit("_", 1)[1], OTHERS), 3


def build_meshes(memory, report):
    slots, waiting, fresh = None, {}, 0
    for group, path, settings, size in work():
        mark = assets.Memory.mark(path, settings)
        if memory.result(f"{group}/{path.stem}", mark) is None:
            waiting.setdefault((group, size, json.dumps(settings, sort_keys=True)), []).append((path, mark))
    for (group, size, settings), files in waiting.items():
        slots = slots or materials.by_slot()
        for batch in assets.batches(files, size):
            made = {str(one.get_editor_property("package")): one for one in unreal.CornicheImportLibrary.import_meshes([str(path) for path, _ in batch], folder(group), slots, options(**json.loads(settings)))}
            for path, mark in batch:
                packages = [f"{folder(group)}/{name}" for name in names_in(path)]
                missing = [package for package in packages if package not in made]
                if missing:
                    raise RuntimeError(f"{path.name}: {', '.join(missing)} did not come out of the import; the log says why")
                places = [made[package].get_editor_property("location") for package in packages]
                memory.keep(f"{group}/{path.stem}", mark, packages, [[package, [at.x, at.y, at.z], made[package].get_editor_property("triangles")] for package, at in zip(packages, places)])
                fresh += len(packages)
            memory.write()
            assets.tidy()
    everything = [mesh for group, path, _, _ in work() for mesh in memory.known[f"{group}/{path.stem}"]["made"]]
    report["meshes"] = {"all": len(everything), "built": fresh, "triangles": sum(mesh[2] for mesh in everything)}


def open_map():
    editor = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not (editor.load_level(MAP) if assets.store().does_asset_exist(MAP) else editor.new_level(MAP, True)):
        raise RuntimeError(f"{MAP} does not open")
    return editor


def start():
    """Where the road begins, and which way it goes. Rows of 8 numbers: x east, y north, z up, in metres, first."""
    rows = struct.unpack("<16f", (assets.PROJECT / "Data/route.bin").read_bytes()[:64])
    here, there = rows[:3], rows[8:11]
    return unreal.Vector(100.0 * here[0], -100.0 * here[1], 100.0 * here[2] + 120.0), math.degrees(math.atan2(-(there[1] - here[1]), there[0] - here[0]))


def build_level(memory, report):
    """Everything in its place. What the scripts have put there before goes first, what a person has added stays."""
    library, counts = unreal.CornicheImportLibrary, {}
    editor = open_map()
    if not library.set_streaming(CELL, REACH):
        raise RuntimeError("the level has no World Partition")
    if not library.import_route(str(assets.PROJECT / "Data/route.bin"), f"{MESHES}/Route"):
        raise RuntimeError("the centre line of the road could not be imported")
    if not library.import_lamps(str(assets.IMPORT / "world/lamps/lamps.bin"), f"{MESHES}/StreetLamps"):
        raise RuntimeError("the lamps of the streets could not be imported")
    for group in GROUPS:
        meshes = [mesh for g, path, _, _ in work() if g == group for mesh in memory.known[f"{group}/{path.stem}"]["made"]]
        for touched, title in ((False, "World"), (True, "Touch")):
            place = f"{title}/{group.capitalize()}"
            library.clear_folder(place)
            some = [assets.filled(unreal.CornicheMesh, package=package, location=unreal.Vector(*at), triangles=count) for package, at, count in meshes if ("/COL_" in package) == touched]
            # The eye sees far over the bay: the hills, the road and the walls of the towns are always there, and Nanite only keeps what shows. What wheels touch follows the player.
            counts[place] = library.place_meshes(some, place, not touched, group in BACKDROPS)
            if counts[place] != len(some):
                raise RuntimeError(f"{place}: {counts[place]} of {len(some)} placed; the log says why")
    pieces, wanted = {}, {}
    for path in sorted((assets.IMPORT / "world/instances").glob("*.bin")):
        group, module = path.stem.split("_", 1)
        reach, shadow, _ = MODULES.get(module, (900, True, False))
        far, shade, sway, cell, always = SCATTERED.get(group, (None, shadow, 0.0, PIECES, False))
        pieces.setdefault((group, cell, always), []).append(assets.filled(unreal.CornicheScatter, file=str(path), package=package(module), range=float(reach if far is None else far), shadow=shade, sway=sway))
        wanted[group] = wanted.get(group, 0) + path.stat().st_size // 56
    for (group, cell, always), what in pieces.items():
        place = f"Pieces/{group.capitalize()}"
        library.clear_folder(place)
        counts[place] = library.place_instances(what, place, cell, always)
        if counts[place] != wanted[group]:
            raise RuntimeError(f"{place}: {counts[place]} of {wanted[group]} placed; the log says why")

    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    there = actors.get_all_level_actors()
    at, yaw = start()
    for kind, label, where in ((unreal.CornicheSky, "Sky", unreal.Vector(0.0, 0.0, 0.0)), (unreal.CornicheLamps, "Lamps", unreal.Vector(0.0, 0.0, 0.0)), (unreal.PlayerStart, "Start", at)):
        if any(isinstance(actor, kind) for actor in there):
            continue
        actor = actors.spawn_actor_from_class(kind, where, unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw if label == "Start" else 0.0))
        actor.set_actor_label(label)
        actor.set_editor_property("is_spatially_loaded", False)
    if not editor.save_current_level() or not unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True):
        raise RuntimeError("the level could not be saved")
    report["level"] = counts
