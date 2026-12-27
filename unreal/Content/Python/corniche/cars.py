"""The cars: one asset for each, which says what its parts are and where its lamps and its steering column stand. CornicheCarAsset.h explains its fields."""
import json

import unreal

from . import assets, world

NEEDED = {"shell", "cabin", "glass", "steering", "wheelfront", "wheelrear"}


def place(at):
    """From the axes of glTF (x forward, y up, z to the right, metres) to those of a car in the engine, centimetres."""
    x, y, z = at
    return unreal.Vector(100.0 * x, 100.0 * z, 100.0 * y)


def direction(way):
    x, y, z = way
    return unreal.Vector(x, z, y)


def made(facts):
    """Fields of the asset of a car, from the file that the pipeline wrote beside its meshes."""
    lamps, steering = facts["lamps"], facts["steering"]
    parts = [assets.filled(unreal.CornicheCarPart, role=one["role"], mesh=assets.load(f"{world.folder('cars')}/{one['mesh']}"), place=place(one["place"])) for one in facts["meshes"]]
    missing = NEEDED - {one["role"] for one in facts["meshes"]}
    if missing:
        raise RuntimeError(f"{facts['name']} has no {', '.join(sorted(missing))}")
    return {"parts": parts, "front_lamps": [place(at) for at in lamps["front"]], "day_lamps": [place(at) for at in lamps["fog"]], "rear_lamps": [place(at) for at in lamps["rear"]],
            "brake_lamps": [place(at) for at in lamps["brake"]], "reverse_lamps": [place(at) for at in lamps["reverse"]], "exhausts": [place(at) for at in facts["exhausts"]],
            "steering_axis": direction(steering["axis"]), "steering_up": direction(steering["up"]), "paddles_on_wheel": steering["paddles"] == "wheel"}


def build(memory, report):
    fresh, files = [], sorted((assets.IMPORT / "cars").glob("*.json"))
    for path in files:
        where, mark = f"{world.folder('cars')}/{path.stem}", assets.Memory.mark(path, assets.Memory.mark(__file__))
        if memory.result(f"car {path.stem}", mark) is not None:
            continue
        factory = unreal.DataAssetFactory()
        factory.set_editor_property("data_asset_class", unreal.CornicheCarAsset)
        asset = assets.make(where, unreal.CornicheCarAsset, factory)
        asset.set_editor_properties(made(json.loads(path.read_text(encoding="utf-8"))))
        assets.save(asset)
        memory.keep(f"car {path.stem}", mark, [where])
        fresh.append(path.stem)
    report["cars"] = {"all": [path.stem for path in files], "built": fresh}
