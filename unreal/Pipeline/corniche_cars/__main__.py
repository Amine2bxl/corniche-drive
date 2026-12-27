"""Makes the cars: meshes for Unreal from the models of the web version.

With Blender 5 or later:   blender --background --factory-startup --python-exit-code 1 --python Pipeline/corniche_cars/__main__.py -- [RS6] [SVJ] [--force]
With its library (bpy):    python -m corniche_cars [RS6] [SVJ] [--force]

Results go to unreal/Import/cars, which is not kept in the repository. A car that is up to date is left alone, unless it is named or with --force.
"""
import json
import pathlib
import sys
import time

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))             # Blender starts this file by its path, not as a module

from corniche_cars import car as assembly, studio, table  # noqa: E402
from corniche_cars.shape import joined  # noqa: E402
from corniche_world import glb, record  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
OUT = table.UNREAL / "Import/cars"


def mark(one):
    """Fingerprint of all that decides what a car looks like."""
    code = sorted(path for path in HERE.glob("*.py") if path.name != "pictures.py") + [HERE.parent / "corniche_world/glb.py", table.PATH]
    return record.fingerprint(code, [table.MODELS / f"{file}.glb" for file in (*one.files, "rims")] + sorted(studio.FONTS.glob("*.woff2")))


def _still(values, faces, grain=0.09):
    """Takes the grain of the light out: every point moves towards its neighbours on the same smooth surface, but no further than chance explains with so few rays."""
    count = sum(np.bincount(faces[:, k], minlength=len(values)) for k in range(3)) * 2
    out = values.astype(float)
    for _ in range(3):
        total = sum(np.bincount(faces[:, a], out[faces[:, b]], len(values)) for a, b in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)))
        out = np.clip(0.4 * out + 0.6 * np.where(count > 0, total / np.maximum(count, 1), out), values - grain, values + grain)
    return out


def lit(parts, facts):
    """How open each point of the car is, with its wheels in place: {mesh: [values of each shape]}. What turns or steers only hides itself: the engine knows what stands around it."""
    around, out = [], {}
    for k, wheel in enumerate(facts["wheels"]):
        half_turn = np.array([1.0, 1.0, 1.0] if wheel["place"][2] < 0 else [-1.0, 1.0, -1.0])
        caliper = ("CaliperFrontLeft", "CaliperFrontRight", "CaliperRearLeft", "CaliperRearRight")[k]
        around += [shape.placed(shape.points * half_turn + wheel["place"], shape.normals * half_turn) for shape in parts["WheelFront" if k < 2 else "WheelRear"][0]]
        around += [shape.placed(shape.points + wheel["place"]) for shape in parts[caliper][0]]
    alone = [name for name in parts if name.startswith(("Wheel", "Caliper"))]
    names = [name for name in parts if name != "Glass" and name not in alone]
    values = iter(studio.sheltered([shape.placed(shape.points + parts[name][2]) for name in names for shape in parts[name][0]], around))
    for name in names:
        out[name] = [_still(next(values), shape.faces) for shape in parts[name][0]]
    for name in alone:
        out[name] = [_still(value, shape.faces) for value, shape in zip(studio.sheltered(parts[name][0], reach=0.2 if name.startswith("Wheel") else 0.1), parts[name][0])]
    out["Glass"] = [np.ones(len(shape.points)) for shape in parts["Glass"][0]]
    return out


def _plain(value):
    if isinstance(value, dict):
        return {key: _plain(one) for key, one in value.items()}
    if isinstance(value, (list, tuple, np.ndarray)):
        return [_plain(one) for one in value]
    return round(float(value), 5) if isinstance(value, (float, np.floating)) else value


def made(one):
    """Files of a car."""
    parts, facts = assembly.made(one)
    light = lit(parts, facts)
    files, meshes = [], []
    for name, (shapes, role, place) in parts.items():
        whole, title = joined(shapes), f"SM_{one.name}_{name}"
        starts = np.cumsum([0] + [len(shape.points) for shape in shapes])
        colours, second, faces = np.zeros((len(whole.points), 4), np.uint8), np.zeros((len(whole.points), 2), np.float32), {}
        colours[:, 3] = np.rint(np.clip(np.concatenate(light[name]), 0, 1) * 255)
        for shape, start in zip(shapes, starts):
            material, colour, *kind = table.dress(one.name, shape.slot)
            colours[start:start + len(shape.points), :3], second[start:start + len(shape.points)] = colour, kind
            faces.setdefault(material, []).append(shape.faces + start)
        faces = {material: np.concatenate(some) for material, some in sorted(faces.items())}
        first = np.zeros((len(whole.points), 2), np.float32) if whole.uv is None else whole.uv.astype(np.float32)
        mesh = glb.Mesh(title, whole.points.astype(np.float32), whole.normals.astype(np.float32), [first, second], faces, colours)
        files.append(glb.write(OUT / f"{title}.glb", [mesh]))
        meshes.append({"mesh": title, "role": role, "place": place, "triangles": mesh.triangles, "slots": list(faces)})
    path = OUT / f"{one.name}.json"
    path.write_text(json.dumps(_plain({"name": one.name, "meshes": meshes, **facts}), indent=1), encoding="utf-8")
    return files + [path]


def main(words):
    cars = table.cars()
    names = [word for word in words if not word.startswith("--")]
    unknown = [name for name in names if name not in cars] + [word for word in words if word.startswith("--") and word != "--force"]
    if unknown:
        sys.exit(f"unknown: {', '.join(unknown)}. Cars: {', '.join(cars)}; option: --force")
    for name in names or cars:
        if not names and "--force" not in words and record.fresh(f"car {name}", mark(cars[name])):
            print(f"{name}: up to date", flush=True)
            continue
        start = time.perf_counter()
        record.keep(f"car {name}", made(cars[name]), mark(cars[name]))
        print(f"{name}: {time.perf_counter() - start:.0f} s", flush=True)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
