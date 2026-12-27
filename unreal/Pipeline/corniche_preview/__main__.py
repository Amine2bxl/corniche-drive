"""python -m corniche_preview <folder> --core <folder> "day at=3000 side=1.6" "rain at=3000 rain=8" "night at=3000 when=10,26,23" "car car=RS6 orbit=35,8,6.5 fov=35" [--width 1280 --samples 24]

--core is where Tests/Core has been built: its programs sky_scene and effects_scene say what the simulation makes of the hour, of the weather and of the driving.
Each view is a name, then what differs from VIEW. `at` is a distance along the road in metres; the camera stands `side` metres to the right of the centre line and looks along the road.
With a car, it stands there instead, and the camera goes around it (orbit = degrees from its nose, degrees above the ground, metres; aim = height of what it looks at) or sits in it (orbit=seat, then yaw and pitch).
The light is that of `when` (month, day, hour in Monaco), with `cloud` (share of the sky), `rain` (mm/h) and `wind` (m/s) after so many seconds (`since`). `sun` puts the sun elsewhere, `wet` and `puddles` water the road without rain.
What the car leaves behind: effects=burnout, slide, wet, dust or sparks.
By night the lamps are those of the game: the nearest ones are traced with their shadows, as the lights of the engine, and Lamps.hlsl adds all the others. truth=1 traces every one of them instead, to compare.
"""
import argparse
import concurrent.futures
import json
import pathlib
import subprocess
import sys
import tempfile
import time

import numpy as np
import slangpy as spy
from PIL import Image
from scipy import ndimage

from corniche_world import frame, glb, layout

from . import sky

sys.path.insert(0, str(frame.UNREAL / "Content/Python"))
from corniche import shaders  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
WORLD, CARS = frame.IMPORT / "world", frame.IMPORT / "cars"
POINT = np.dtype([("p", "<f4", 3), ("n", "<f4", 3), ("u", "<f4", 4), ("c", "<u4")])


VIEW = {"at": 2000.0, "side": 1.2, "up": 1.25, "back": 0.0, "yaw": 0.0, "pitch": -2.0, "fov": 70.0, "when": (9.0, 12.0, 14.0), "sun": (), "cloud": 0.15, "rain": 0.0, "wind": 2.0, "since": 0.0,
        "wet": 0.0, "puddles": 0.0, "time": 3.0, "exposure": 0.0, "radius": 900.0,
        "car": "", "orbit": (35.0, 8.0, 6.5), "aim": (0.0, 0.62, 0.0), "steer": 0.0, "speed": 0.0, "rpm": 900.0, "gear": 0.0, "pedals": (0.0, 0.0), "lamps": (0.0, 0.0), "heat": 20.0, "hit": 0.0, "effects": "", "truth": 0.0}
MAPS = 512
SEEN = {"woods": 2500.0, "scrub": 160.0, "grass": 75.0, "meadow": 40.0, "boats": 5000.0, "quay": 700.0}   # metres up to which plants are shown
KINDS = {"coat": 1, "glass": 2, "leaf": 3, "puff": 4, "rain": 4, "glow": 5, "stain": 6}                      # as in tracer.slang
SUN_LUX, SUN_SIZE = 128000.0, 0.00467                                                                       # as in Sky.h; half the angle of the sun
HANGS = 0xFFFFFFFF
WORDS = ("car", "effects")
REAL, NEAREST = 70.0, 16                                                                                    # metres and number of the lamps that are lights of the engine: UltraRealtime in CornicheGraphics.cpp
DENTS = [((1.95, 0.55, -0.70), (-0.9, -0.1, 0.42), 0.16, 0.55), ((0.35, 0.55, -0.98), (0.0, -0.1, 1.0), 0.09, 0.45)]        # place, way, depth, radius: a front corner and a door


def options():
    ask = argparse.ArgumentParser(prog="corniche_preview")
    ask.add_argument("folder", type=pathlib.Path)
    ask.add_argument("views", nargs="+")
    for name, value in (("width", 960), ("height", 0), ("samples", 12), ("bounces", 3)):
        ask.add_argument(f"--{name}", type=int, default=value)
    ask.add_argument("--raw", action="store_true", help="keep the noise")
    ask.add_argument("--core", type=pathlib.Path, required=True, help="where Tests/Core has been built")
    out = ask.parse_args()
    out.height = out.height or out.width * 9 // 16
    return out


def view_of(words):
    """("name", settings) of one view of the command line."""
    name, *changes = words.split()
    out = dict(VIEW)
    for key, value in (change.split("=") for change in changes):
        if key not in VIEW:
            raise SystemExit(f"{name}: no setting is called {key}")
        out[key] = value if key in WORDS or value == "seat" else tuple(float(v) for v in value.split(",")) if isinstance(VIEW[key], tuple) else float(value)
    return name, out


class Scene:
    """Meshes and placements around a point, packed for the tracer."""

    def __init__(self, centre):
        self.centre = np.asarray(centre, float)
        self.points, self.indices, self.faces, self.meshes, self.placed, self.records = [], [], [], [], [], []
        self.counts = [0, 0]
        self.names = shaders.names()
        self.slots = {slot: self.names.index(name) for slot, name in shaders.table()["slots"].items()}

    def mesh(self, one):
        """Adds a mesh once; gives its number."""
        points = np.zeros(len(one.positions), POINT)
        points["p"], points["n"] = one.positions, one.normals
        points["u"][:, :2] = one.uvs[0]
        if len(one.uvs) > 1:
            points["u"][:, 2:] = one.uvs[1]
        points["c"] = 0xFFFFFFFF if one.colours is None else np.ascontiguousarray(one.colours).view("<u4")[:, 0]
        faces = np.concatenate(list(one.parts.values()))
        self.points.append(points)
        self.indices.append(faces.astype(np.uint32).ravel())
        self.faces.append(np.concatenate([np.full(len(part), self.slots[slot], np.uint32) for slot, part in one.parts.items()]))
        self.meshes.append((self.counts[0], len(points), self.counts[1], len(faces)))
        self.counts[0] += len(points)
        self.counts[1] += len(faces)
        return len(self.meshes) - 1

    def place(self, mesh, matrices, tints, photo=0, signals=(0.0,) * 8, group=1):
        for matrix, tint in zip(matrices, tints):
            first_point, _, first_face, _ = self.meshes[mesh]
            self.placed.append((mesh, matrix, group))
            self.records.append((3 * first_face, first_point, first_face, photo, *tint, *signals))

    def add(self, path, photo=0):
        for one in glb.read(path):
            if one.name.startswith("SM_"):
                matrix = np.eye(3, 4)
                matrix[:, 3] = np.asarray(one.place) - self.centre
                self.place(self.mesh(one), [matrix], [(1.0, 1.0, 1.0, 0.5)], photo)

    def lights(self, eye, pixel, wind, moved):
        """The lamps as points of light, turned to the eye by their own shader, and what the sea mirrors of them."""
        for name, master in (("SM_Lights", "M_Halo"), ("SM_Glitter", "M_Glitter")):
            one = glb.read(WORLD / f"lamps/{name}.glb")[0]
            still = one.positions
            one.positions = moved(one, master, [(pixel, 0.0, 0.0, 0.0)] + [(0.0,) * 4] * 3, np.array(one.place), eye, wind)
            one.normals = still                                             # the tracer reads there where the points were
            matrix = np.eye(3, 4)
            matrix[:, 3] = np.asarray(one.place) - self.centre
            self.place(self.mesh(one), [matrix], [(1.0, 1.0, 1.0, 0.5)], signals=(pixel,) + (0.0,) * 7, group=4)

    def scatter(self, path, reach):
        rows = np.fromfile(path, np.float32).reshape(-1, 14).astype(float)
        rows = rows[np.hypot(rows[:, 0] - self.centre[0], rows[:, 2] - self.centre[2]) < reach]
        if not len(rows):
            return
        x, y, z, w = rows[:, 3:7].T
        turn = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], 1).reshape(-1, 3, 3)
        matrices = np.concatenate([turn * rows[:, None, 7:10], (rows[:, :3] - self.centre)[:, :, None]], 2)
        self.place(self.piece(path.stem.split("_", 1)[1]), matrices, rows[:, 10:14])

    def car(self, facts, turn, where, view, night):
        """All the meshes of a car, as the game puts them together. Turn: its axes in the world, one in each column."""
        front, rear, damaged = *view["lamps"], 1.0 if view["hit"] else 0.0
        body = (front, 0.0, 0.0, max(front, 0.0) if night else front, rear, 0.0, 0.0, damaged)
        panel = (view["speed"], view["rpm"], view["gear"], 4.0 * front, *view["pedals"], 0.3, damaged)
        for one in facts["meshes"]:
            role, mesh = one["role"], glb.read(CARS / f"{one['mesh']}.glb")[0]
            if view["hit"] and role in ("shell", "glass", "cabin"):
                mesh.positions = dented(mesh.positions)
            number = self.mesh(mesh)
            for own, place in placements(facts, one, view["steer"]):
                matrix = np.concatenate([turn @ own, (where + turn @ place - self.centre)[:, None]], 1)
                signals = body if role in ("shell", "glass") else panel if role in ("cabin", "steering") else (view["heat"],) + (0.0,) * 7
                self.place(number, [matrix], [(1.0, 1.0, 1.0, 0.5)], signals=signals, group=2 if role == "glass" else 1)

    def sprites(self, rows, turn, where, ground):
        """What the simulation has left in the air and on the road: rows of 18 numbers in the axes of the car. It has driven on a plane; `ground` says how high the road really is."""
        world = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) @ turn.T
        centre, along, across = world(rows[:, 1:4]) + where, world(rows[:, 4:7]), world(rows[:, 7:10])
        level = lambda p: ground(p) - (where[1] - ((p[:, 0] - where[0]) * turn[0, 1] + (p[:, 2] - where[2]) * turn[2, 1]) / turn[1, 1])
        for ends in (along, across):
            ends[:, 1] += np.where(rows[:, 0] == 1, 0.5 * (level(centre + ends) - level(centre - ends)), 0.0)
        centre[:, 1] += level(centre)
        centre -= self.centre
        up = np.cross(across, along)
        up /= np.maximum(np.linalg.norm(up, axis=1, keepdims=True), 1e-9)
        for shape, name in enumerate(("Puff", "Mark", "Glow")):
            mine = np.flatnonzero(rows[:, 0] == shape)
            if len(mine):
                number = self.mesh(glb.read(WORLD / f"effects/SM_{name}.glb")[0])
                lift = 0.02 * up[mine] if name == "Mark" else 0.0                          # the road is not quite as smooth as `ground` says
                for matrix, row in zip(np.stack([along[mine], up[mine], across[mine], centre[mine] + lift], 2), rows[mine]):
                    self.place(number, [matrix], [row[10:14]], HANGS, (*row[14:18], 0.0, 0.0, 0.0, 0.0), group=4)
        return [(*place, row[10], 1.0, 0.62, 0.28, 0.0) for row, place in zip(rows, centre) if row[0] == 3]                          # their light on what stands around

    def piece(self, name):
        self.pieces = getattr(self, "pieces", {})
        if name not in self.pieces:
            self.pieces[name] = self.mesh(glb.read(next(path for folder in ("modules", "plants", "boats") if (path := WORLD / f"{folder}/SM_{name}.glb").exists()))[0])
        return self.pieces[name]


def about(axis, angle):
    """The turn around an axis."""
    x, y, z = axis
    skew = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * skew + (1 - np.cos(angle)) * skew @ skew


def placements(facts, one, steer):
    """Where a mesh of a car goes: [(turn, place)]. Steer: angle of the front wheels in degrees, to the right."""
    role, place, upright = one["role"], np.array(one["place"], float), np.array([0.0, 1.0, 0.0])
    if role.startswith(("wheel", "caliper")):
        numbers = [int(role[-1])] if role[-1].isdigit() else [0, 1] if role == "wheelfront" else [2, 3]
        out = []
        for number in numbers:
            turn = about(upright, np.radians(-steer)) if number < 2 else np.eye(3)
            if role.startswith("wheel") and number % 2:                     # the wheels of the right side are those of the left, turned around
                turn = turn @ about(upright, np.pi)
            out.append((turn, np.array(facts["wheels"][number]["place"])))
        return out
    if role == "steering" or role.startswith("paddle") and facts["steering"]["paddles"] == "wheel":
        turn, centre = about(facts["steering"]["axis"], np.radians(-14.0 * steer)), np.array(facts["steering"]["centre"])
        return [(turn, centre + turn @ (place - centre))]
    return [(np.eye(3), place)]


def dented(points):
    """Points of a body after the impacts of DENTS: DamageModel::displacement."""
    total = np.zeros_like(points, float)
    for place, way, depth, radius in DENTS:
        rest = np.clip(1.0 - ((points - np.array(place)) ** 2).sum(1) / radius ** 2, 0.0, 1.0)
        total += np.array(way) / np.linalg.norm(way) * depth * (rest ** 2)[:, None]
    size = np.linalg.norm(total, axis=1, keepdims=True)
    return (points + total * np.minimum(1.0, 0.40 / np.maximum(size, 1e-6))).astype(np.float32)


def dents(hit):
    """What the materials read of the same impacts, in the axes of Unreal: twelve places with their radius, twelve pushes."""
    out = np.zeros((24, 4))
    for k, (place, way, depth, radius) in enumerate(DENTS if hit else []):
        way = np.array(way) / np.linalg.norm(way) * depth
        out[k], out[12 + k] = (place[0], place[2], place[1], radius), (way[0], way[2], way[1], 0.0)
    return [spy.float4(*(float(v) for v in row)) for row in out]


def gather(road, eye, radius, photo_of):
    """What can be seen from a place of the road."""
    scene = Scene(np.round(eye))
    near = lambda x, z, reach: np.hypot(x - eye[0], z - eye[2]) < reach
    for number in range(road.pieces):
        middle = number * layout.PIECE + layout.PIECE // 2
        if near(road.x[middle], road.z[middle], radius):
            scene.add(WORLD / f"road/SM_Road_{number:03d}.glb")
    for path in (WORLD / "road").glob("SM_Portal_*.glb"):
        scene.add(path)
    for folder in ("sea", "far"):
        for path in sorted((WORLD / folder).glob("SM_*.glb")):
            scene.add(path)
    for path in sorted((WORLD / "harbour").glob("SM_*.glb")):
        scene.add(path)
    for folder, prefix in (("terrain", "SM_Terrain"), ("city", "SM_City")):
        for path in sorted((WORLD / folder).glob(f"{prefix}_*.glb")):
            i, j = (int(v) for v in path.stem.split("_")[2:])
            if near(frame.X0 + (i + 0.5) * frame.TILE, frame.Z0 + (j + 0.5) * frame.TILE, radius * (1.6 if folder == "terrain" else 1.2)):
                scene.add(path, photo_of(f"T_Terrain_{i:02d}_{j:02d}") if folder == "terrain" else 0)
    for path in sorted((WORLD / "instances").glob("*.bin")):
        group, kind = path.stem.split("_", 1)
        if group not in ("touch", "posts", "poles"):                        # what only wheels feel
            scene.scatter(path, SEEN.get(group, 120.0 if kind == "bars" else 350.0))
    return scene


def materials():
    """The code of all materials in one function, and the pictures that they need, in order."""
    table, pictures = shaders.table(), {}
    extra = "".join(shaders.text(name) for name in sorted({name for master in table["masters"] for name in shaders.extras(master)}))
    source = "struct FCorniche\n{\n" + shaders.text("Common.hlsl") + extra + "};\n"
    source += "struct In { " + " ".join(f"{shaders.WIDTH[n]} {name};" for name, n in shaders.pins(table["inputs"])) + " };\n"
    source += "struct Out { float3 Base; " + " ".join(f"{shaders.WIDTH[n]} {name};" for name, n in table["outputs"].items()) + " bool world; uint kind; };\n"
    source += f"SamplerState taps;\nTexture2D<float4> maps[{MAPS}];\n"
    for master, one in table["masters"].items():
        takes = [f"Texture2D {name}, SamplerState {name}Sampler" if n is None else f"{shaders.WIDTH[n]} {name}" for name, n in shaders.parameters(master)]
        source += f"float3 {master}({', '.join(takes + [f'inout {shaders.WIDTH[table['outputs'][name]]} {name}' for name in one['outputs']])})\n{{\nFCorniche C;\n{shaders.gathered(one['inputs'])}{shaders.text(one['code'])}}}\n"
    source += "".join(f"static const uint {title} = {shaders.names().index(name)};\n" for title, name in (("SKY", "M_Sky"), ("SHADE", "M_Shade"), ("LAMPS", "M_Lamps"), ("LIGHT", "M_Light"), ("HALO", "M_Halo"), ("GLITTER", "M_Glitter")))
    source += "void Dent(inout In I)\n{\n" + "".join(f"\tI.{pin} = view.dents[{k}];\n" for k, (pin, _) in enumerate(shaders.pins(["Places", "Pushes"]))) + "}\n"
    source += "void Shade(uint material, uint photo, In I, inout Out O)\n{\n\tswitch (material)\n\t{\n"
    for number, name in enumerate(shaders.names()):
        one = shaders.resolved(name)
        master = table["masters"][one["parent"]]
        # The tracer turns normals towards the ray; two-sided materials expect those of the front and the side they are seen from.
        gives = ["I.VertexNormal * I.Facing" if pin == "VertexNormal" and master.get("two_sided") else f"I.{pin}" for pin, _ in shaders.pins(master["inputs"])]
        gives += [f"{v:.6f}" for v in one["scalars"].values()] + ["float3({:.5f}, {:.5f}, {:.5f})".format(*v[:3]) for v in one["vectors"].values()]
        for role, texture in one["textures"].items():
            gives.append("maps[photo], taps" if role == "Photo" else f"maps[{pictures.setdefault(texture, len(pictures))}], taps")
        gives += [f"O.{o}" for o in master["outputs"]]
        source += f"\t\tcase {number}: O.Base = {one['parent']}({', '.join(gives)}); O.world = {'true' if master.get('world_normal') else 'false'}; O.kind = {KINDS.get(master.get('kind'), 0)}; break;\n"
    source += f"\t}}\n}}\nstatic const uint LISTS = {pictures['T_Lamps']};\n"
    return source, list(pictures)


MOVERS = ("M_Rain", "M_Halo", "M_Glitter")


def movers():
    """The code that moves the points of these materials, as one function."""
    source, cases = "", ""
    for number, name in enumerate(MOVERS):
        code, inputs = shaders.offset(name)
        pins = shaders.pins(inputs)
        source += f"float3 Moved{number}({', '.join(f'{shaders.WIDTH[n]} {pin}' for pin, n in pins)})\n{{\n{code}}}\n"
        cases += f"\tif (which == {number}) return Moved{number}({', '.join(f'I.{pin}' for pin, _ in pins)});\n"
    return f"{source}float3 Move(uint which, In I)\n{{\n{cases}\treturn 0.0;\n}}\n"


def load(name):
    """A picture and its smaller versions."""
    path = next(p for folder in ("world/photo", "textures", "world/sea", "world/far", "world/sky", "world/lamps") for ending in ("jpg", "png") if (p := frame.IMPORT / f"{folder}/{name}.{ending}").exists())
    first = Image.open(path).convert("RGBA")
    if name.startswith("T_Lamp"):                                           # numbers, as they are
        return [np.array(first)]
    size = tuple(1 << round(np.log2(side)) for side in first.size)          # as Unreal does on import
    levels = [first if size == first.size else first.resize(size)]
    while min(levels[-1].size) > 1:
        levels.append(levels[-1].reduce(2))
    return [np.array(level) for level in levels]


def upload(device, name, levels):
    colour = name.endswith("_colour") or name.startswith("T_Terrain")
    height, width = levels[0].shape[:2]
    texture = device.create_texture(format=spy.Format.rgba8_unorm_srgb if colour else spy.Format.rgba8_unorm, width=width, height=height, mip_count=len(levels),
                                    usage=spy.TextureUsage.shader_resource | spy.TextureUsage.copy_destination)
    for number, level in enumerate(levels):
        texture.copy_from_numpy(level, mip=number)
    return texture


def accelerate(device, scene, buffers):
    """The boxes in boxes that let rays skip most of the world."""
    encoder, keep, bottom = device.create_command_encoder(), [], []
    scratch_usage = spy.BufferUsage.unordered_access

    def build(inputs):
        desc = spy.AccelerationStructureBuildDesc({"inputs": inputs, "flags": spy.AccelerationStructureBuildFlags.prefer_fast_trace})
        sizes = device.get_acceleration_structure_sizes(desc)
        scratch = device.create_buffer(size=sizes.scratch_size, usage=scratch_usage)
        structure = device.create_acceleration_structure(size=sizes.acceleration_structure_size)
        encoder.build_acceleration_structure(desc=desc, dst=structure, src=None, scratch_buffer=scratch)
        keep.append(scratch)
        return structure

    for first_point, count, first_face, faces in scene.meshes:
        bottom.append(build([spy.AccelerationStructureBuildInputTriangles({
            "vertex_buffers": [{"buffer": buffers["points"], "offset": first_point * POINT.itemsize}], "vertex_format": spy.Format.rgb32_float, "vertex_count": count, "vertex_stride": POINT.itemsize,
            "index_buffer": {"buffer": buffers["indices"], "offset": first_face * 12}, "index_format": spy.IndexFormat.uint32, "index_count": 3 * faces, "flags": spy.AccelerationStructureGeometryFlags.opaque})]))
    device.submit_command_buffer(encoder.finish())
    device.wait_for_idle()
    encoder = device.create_command_encoder()
    instances = device.create_acceleration_structure_instance_list(len(scene.placed))
    instances.write(0, [{"transform": spy.float3x4(matrix.astype(np.float32)), "instance_id": k, "instance_mask": group, "instance_contribution_to_hit_group_index": 0, "flags": spy.AccelerationStructureInstanceFlags.none,
                         "acceleration_structure": bottom[mesh].handle} for k, (mesh, matrix, group) in enumerate(scene.placed)])
    top = build([instances.build_input_instances()])
    device.submit_command_buffer(encoder.finish())
    device.wait_for_idle()
    return top, (bottom, instances, keep)


def eased(logs, middle, high, low):
    """Local exposure, as the engine describes it: how far around each point the picture is from its middle tone (powers of two), brought back by `high` where it is brighter and by `low` where it is darker. Small detail stays as it is.
    Around means the points that are near and look alike, and for six tenths all points that are near."""
    cell = logs.shape[1] / 30.0
    where = [axis / cell for axis in np.indices(logs.shape)] + [(logs - logs.min()) * 31.0 / max(np.ptp(logs), 1e-3)]
    grid = np.zeros((2, *(int(np.ceil(axis.max())) + 2 for axis in where)))
    spot = tuple(np.round(axis).astype(int) for axis in where)
    np.add.at(grid[0], spot, logs)
    np.add.at(grid[1], spot, 1.0)
    grid = ndimage.gaussian_filter(grid, (0, 1, 1, 1))
    alike = np.divide(*(ndimage.map_coordinates(layer, where, order=1, mode="nearest") for layer in grid))
    around = 0.4 * alike + 0.6 * ndimage.gaussian_filter(logs, 0.08 * logs.shape[1]) - middle
    return 2.0 ** (around * (np.where(around > 0.0, high, low) - 1.0))


def shown(light, exposure, night):
    """What a camera makes of it: exposure as in CornicheSky.cpp, from what is brighter than 55 % of the picture and darker than 8 % of it, then the film curve of ACES (fit of S. Hill), close to that of the engine."""
    all_of_it = light @ np.array([0.2126, 0.7152, 0.0722])
    luminance = np.sort(all_of_it.ravel())
    key = np.clip(np.exp(np.mean(np.log(np.maximum(luminance[int(0.55 * len(luminance)):int(0.92 * len(luminance))], 1e-3)))), 0.125 * 2.0 ** 2.0, 0.125 * 2.0 ** 15.5)
    value = light * (0.18 / key) * 2.0 ** exposure
    value = value * eased(np.log2(np.maximum(all_of_it, 1e-4)), np.log2(key) - exposure, 0.85 - 0.15 * night, 0.85 - 0.20 * night)[..., None]
    a = value @ np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]]).T
    a = (a * (a + 0.0245786) - 0.000090537) / (a * (0.983729 * a + 0.4329510) + 0.238081)
    a = np.clip(a @ np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]]).T, 0, 1)
    return np.where(a < 0.0031308, 12.92 * a, 1.055 * a ** (1 / 2.4) - 0.055), key


def denoised(light, albedo, facing):
    """Open Image Denoise, helped by the colours and the directions of the surfaces."""
    try:
        import pyoidn as oidn
    except ImportError:
        print("pyoidn is not installed: the pictures keep their noise")
        return light
    height, width = light.shape[:2]
    device = oidn.Device()
    device.commit()
    task = oidn.Filter(device, "RT")
    # The filter only keeps addresses: the arrays must stay alive until it has run.
    images = {"color": np.array(light, np.float32, order="C"), "albedo": np.array(albedo, np.float32, order="C"), "normal": np.array(facing, np.float32, order="C"), "output": np.zeros((height, width, 3), np.float32)}
    for name, data in images.items():
        task.set_image(name, data, oidn.OIDN_FORMAT_FLOAT3, width, height)
    task.set_bool("hdr", True)
    task.commit()
    task.execute()
    return images["output"]


class Studio:
    """The device, the compiled materials and what the views share."""

    def __init__(self, ask):
        self.ask, self.road = ask, layout.get()
        self.device = spy.Device(type=spy.DeviceType.vulkan, enable_debug_layers=False)
        source, self.names = materials()
        module = self.device.load_module_from_source("tracer", source + movers() + (HERE / "tracer.slang").read_text(encoding="utf-8"))
        self.kernel, self.shift, self.dome = (self.device.create_compute_kernel(self.device.link_program([module], [module.entry_point(name)])) for name in ("Trace", "Shift", "Dome"))
        self.maps, self.place, self.scene = [], None, None
        self.taps, self.edge = self.device.create_sampler(max_anisotropy=8), self.device.create_sampler(address_v=spy.TextureAddressingMode.clamp_to_edge)

    def photo(self, name):
        if name not in self.names:
            self.names.append(name)
        return self.names.index(name)

    def stand(self, view):
        """Loads what surrounds a view, unless the last one stood at the same place."""
        eye, _, _, _ = self.camera(view)
        own = ("car", "steer", "speed", "rpm", "gear", "pedals", "lamps", "heat", "hit", "effects")
        dark = self.sky(view)["Weather"][3] > 0.25
        place = (*np.round(eye / 40.0), view["radius"], *((*eye, view["fov"], view["wind"]) if dark else ()), *((view["at"], view["side"], *(view[key] for key in own)) if view["car"] else ()), *((view["rain"], *eye) if view["rain"] else ()), *(eye if view["effects"] else ()))
        if place == self.place:
            return
        start = time.time()
        scene, self.lamps = gather(self.road, eye, view["radius"], self.photo), []
        self.place, self.centre = place, scene.centre
        if view["car"]:
            facts, turn, where = self.car(view)
            scene.car(facts, turn, where, view, self.sky(view)["Weather"][3] > 0.5)
            if view["effects"]:
                self.lamps += scene.sprites(self.effects(view["effects"], turn.T @ (eye - where)), turn, where, lambda points: self.ground(view, points))
        if view["rain"]:
            self.rain(scene, view, eye)
        if dark:
            scene.lights(eye, 2.0 * np.tan(np.radians(view["fov"]) / 2) / self.ask.width, view["wind"], self.moved)
        arrays = {"points": np.concatenate(scene.points), "indices": np.concatenate(scene.indices), "faces": np.concatenate(scene.faces),
                  "records": np.array(scene.records, np.dtype([(name, kind) for name, kind in zip("ipfhrgbcstuvwxyz", ["<u4"] * 4 + ["<f4"] * 12)])),
                  "lamps": np.array(self.lamps or [(0,) * 8], "<f4")}
        usage = spy.BufferUsage.shader_resource | spy.BufferUsage.acceleration_structure_build_input
        self.buffers = {name: self.device.create_buffer(struct_size={"points": POINT.itemsize, "records": 64, "lamps": 32}.get(name, 4), usage=usage, data=data.view(np.uint8).reshape(-1)) for name, data in arrays.items()}
        self.scene, self.keep = accelerate(self.device, scene, self.buffers)
        with concurrent.futures.ThreadPoolExecutor() as pool:
            wanted = self.names[len(self.maps):]
            self.maps += [upload(self.device, name, levels) for name, levels in zip(wanted, pool.map(load, wanted))]
        print(f"{len(scene.meshes)} meshes, {sum(m[3] for m in scene.meshes) / 1e6:.2f} million triangles, {len(scene.placed)} placed, {len(self.maps)} textures: {time.time() - start:.1f} s", flush=True)

    def program(self, name, *words):
        """What a program of Tests/Core has to say."""
        path = next((p for p in (self.ask.core / name, self.ask.core / f"{name}.exe", self.ask.core / f"Release/{name}.exe") if p.exists()), None)
        if path is None:
            raise SystemExit(f"{self.ask.core} holds no {name}: cmake -S unreal/Tests/Core -B {self.ask.core} && cmake --build {self.ask.core}")
        return subprocess.run([path.resolve(), *(str(word) for word in words)], check=True, capture_output=True, text=True).stdout

    def sky(self, view):
        """What the game sends to its materials at that hour under that weather: {name: four numbers}."""
        month, day, hour = view["when"]
        lines = self.program("sky_scene", int(month), int(day), hour, view["cloud"], view["rain"], view["wind"], view["since"], *view["sun"]).splitlines()
        out = {name: np.array([float(v) for v in values]) for name, *values in (line.split() for line in lines)}
        out["Weather"][:2] = np.maximum(out["Weather"][:2], (view["wet"], view["puddles"]))
        return out

    def effects(self, name, eye):
        """A few seconds of the simulation, seen from a place in the axes of the car."""
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "scene.bin"
            print(self.program("effects_scene", path, name, f"{eye[0]:.4f}", f"{-eye[2]:.4f}", f"{eye[1]:.4f}").strip(), flush=True)
            return np.fromfile(path, "<f4").reshape(-1, 18).astype(float)

    def ground(self, view, points):
        """Height of the road under some places not far from the one of the view."""
        road, middle = self.road, int(round(view["at"] / self.road.step))
        near = (middle + np.arange(-240, 241)) % road.count
        far = np.hypot(points[:, 0, None] - road.x[near], points[:, 2, None] - road.z[near])
        station = near[far.argmin(1)]
        return road.surface(station, (points[:, 0] - road.x[station]) * road.rx[station] + (points[:, 2] - road.z[station]) * road.rz[station])

    def moved(self, mesh, name, signals, place, eye, wind=0.0):
        """The points of a mesh where the shader of its material puts them. Place: that of the mesh, on the map like the eye."""
        points = np.zeros(len(mesh.positions), POINT)
        points["p"], points["n"], points["u"] = mesh.positions, mesh.normals, np.concatenate(mesh.uvs, 1)
        usage = spy.BufferUsage.shader_resource | spy.BufferUsage.unordered_access
        still = self.device.create_buffer(struct_size=POINT.itemsize, usage=usage, data=points.view(np.uint8).reshape(-1))
        shifts = self.device.create_buffer(struct_size=12, element_count=len(points), usage=usage | spy.BufferUsage.copy_source)
        self.shift.dispatch(thread_count=[len(points), 1, 1], vars={"points": still, "shifts": shifts, "mover": {
            "count": len(points), "which": MOVERS.index(name), "place": spy.float3(*(float(v) for v in place)), "eye": spy.float3(*(float(v) for v in eye)), "wind": spy.float4(0.7 * wind, -0.7 * wind, 0.0, 0.0), "signals": [spy.float4(*(float(v) for v in row)) for row in signals]}})
        self.device.wait_for_idle()
        return mesh.positions + shifts.to_numpy().view("<f4").reshape(-1, 3)

    def rain(self, scene, view, eye):
        """Drops around the eye, moved by the shader that the game uses: Signals to Signals4 of Rain.hlsl."""
        mesh = glb.read(WORLD / "effects/SM_Rain.glb")[0]
        ahead = np.zeros(3)
        car = (0.0, 0.0, -1000.0, 0.0)
        if view["car"]:
            _, turn, where = self.car(view)
            ahead = turn[:, 0] * view["speed"] / 3.6
            middle = where + 0.70 * turn[:, 1] - eye
            car = (middle[0], middle[2], middle[1], np.arctan2(turn[2, 0], turn[0, 0]))
        way = np.array([0.7 * view["wind"], -0.7 * view["wind"], -8.2]) - ahead[[0, 2, 1]]
        signals = [(*np.modf(way * view["time"] / 15.0)[0], min(1.0, 0.25 + view["rain"] / 25.0)), (*way, 1.0 / 60.0), car, (0.0, 0.0, 0.0, 1.0)]
        mesh.positions = self.moved(mesh, "M_Rain", signals, np.zeros(3), eye)
        # Only the drops that show, and only their points: the Vulkan driver without a graphics card fails when most points of a mesh belong to no triangle.
        shown = np.linalg.norm(mesh.positions[0::4] - mesh.positions[2::4], axis=1) > 1e-6
        four = lambda values: values.reshape(-1, 4, values.shape[1])[shown].reshape(-1, values.shape[1])
        mesh.positions, mesh.normals, mesh.uvs = four(mesh.positions), four(mesh.normals), [four(uv) for uv in mesh.uvs]
        mesh.colours = None if mesh.colours is None else four(mesh.colours)
        mesh.parts = {"Rain": (mesh.parts["Rain"][:2][None] + 4 * np.arange(shown.sum())[:, None, None]).reshape(-1, 3)}
        matrix = np.eye(3, 4)
        matrix[:, 3] = eye - scene.centre
        scene.place(scene.mesh(mesh), [matrix], [(1.0, 1.0, 1.0, 0.5)], HANGS, group=4)

    def car(self, view):
        """A car on the road: what is known about it, its axes in the world (forwards, up, right), its origin."""
        road, station = self.road, int(round(view["at"] / self.road.step)) % self.road.count
        facts = json.loads((CARS / f"{view['car']}.json").read_text(encoding="utf-8"))
        spot = lambda ahead, side: np.array([*(lambda x, z: (x, road.surface((station + ahead) % road.count, side), z))(*road.place((station + ahead) % road.count, side))], float)
        ahead, across = spot(3, view["side"]) - spot(-3, view["side"]), spot(0, view["side"] + 0.8) - spot(0, view["side"] - 0.8)
        ahead /= np.linalg.norm(ahead)
        up = np.cross(across, ahead)
        up /= np.linalg.norm(up)
        return facts, np.stack([ahead, up, np.cross(ahead, up)], 1), spot(0, view["side"])

    def camera(self, view):
        road = self.road
        station = int(round(view["at"] / road.step)) % road.count
        if view["car"]:
            facts, turn, where = self.car(view)
            if view["orbit"] == "seat":
                eye, target = np.array(facts["eye"]), np.array(facts["gaze"])
                ahead = about([0.0, 1.0, 0.0], np.radians(-view["yaw"])) @ (target - eye)
                ahead /= np.linalg.norm(ahead)
                tip = np.radians(view["pitch"] - VIEW["pitch"])
                ahead = ahead * np.cos(tip) + np.array([0.0, np.sin(tip), 0.0])
            else:
                angle, height, far = view["orbit"]
                angle, height = np.radians(angle), np.radians(height)
                target = np.array(view["aim"])
                eye = target + far * np.array([np.cos(height) * np.cos(angle), np.sin(height), np.cos(height) * np.sin(angle)])
                ahead = target - eye
            ahead = turn @ (ahead / np.linalg.norm(ahead))
            right = np.cross(ahead, turn[:, 1])
            right /= np.linalg.norm(right)
            return where + turn @ eye, ahead, right, np.cross(right, ahead)
        behind = (station - int(round(view["back"] / road.step))) % road.count
        x, z = road.place(behind, view["side"])
        eye = np.array([x, road.surface(behind, view["side"]) + view["up"], z], float)
        ahead = np.array([road.tx[station], 0.0, road.tz[station]], float)
        turn, tip = np.radians(view["yaw"]), np.radians(view["pitch"])
        ahead = (ahead * np.cos(turn) + np.array([-ahead[2], 0.0, ahead[0]]) * np.sin(turn)) * np.cos(tip) + np.array([0.0, np.sin(tip), 0.0])
        right = np.array([-ahead[2], 0.0, ahead[0]]) / np.hypot(ahead[0], ahead[2])
        return eye, ahead, right, np.cross(right, ahead)

    def shoot(self, name, view):
        self.stand(view)
        ask, start = self.ask, time.time()
        eye, ahead, right, up = self.camera(view)
        given = self.sky(view)
        # Unreal's axes are x east, y south, z up; those of the meshes x east, y up, z south.
        closed, open_air, moon = given["Share"][:3]
        lights = [(given["SunWay"][[0, 2, 1]], SUN_LUX * given["SunWay"][3], np.ones(3))]
        if given["MoonUp"][3] > 0.0:
            lights.append((given["MoonWay"][[0, 2, 1]], moon * given["SunWay"][3], np.array([0.80, 0.90, 1.05])))
        above = [(sky.Sky(way, given["Spring"][3]), lux / sky.SUN * tint) for way, lux, tint in lights]
        air = sum(one.picture() * gain for one, gain in above)
        half = air[:len(air) // 2]
        across = 1.0 - 2.0 * (np.arange(len(half)) + 0.5) / len(air)
        weight = np.cos(across ** 2 * np.pi / 2) * across
        around = (half.mean(1) * weight[:, None]).sum(0) / weight.sum() / 2.0                      # mean of the whole sphere, black below: SkyAtmosphereDistantLightScatteredLuminance
        veils = [(*one.veil(eye[1]), gain) for one, gain in above]
        added, through = sum(a * gain for a, _, gain in veils), veils[0][1]
        night = given["Weather"][3]
        lamps = np.fromfile(WORLD / "lamps/lamps.bin", "<f4").reshape(-1, 11)
        away = np.sort(np.linalg.norm(lamps[lamps[:, 10] >= 2.0, :3] - eye, axis=1))
        lit = np.clip((night - 0.30) / 0.25, 0.0, 1.0)
        street = (min(REAL, away[NEAREST]), lit * lit * (3.0 - 2.0 * lit), given["Grey"][3] / 1000.0, 1.44 / given["Cover"][2])
        key, gain = above[0] if given["SunWay"][2] > -0.014 or len(above) == 1 else above[1]
        blank = lambda: self.device.create_texture(format=spy.Format.rgba32_float, width=ask.width, height=ask.height, usage=spy.TextureUsage.unordered_access | spy.TextureUsage.shader_resource, data=np.zeros((ask.height, ask.width, 4), np.float32))
        light, albedo, facing = blank(), blank(), blank()
        picture = lambda rows: self.device.create_texture(format=spy.Format.rgba32_float, width=rows.shape[1], height=rows.shape[0], usage=spy.TextureUsage.shader_resource, data=np.array(np.concatenate([rows, np.ones_like(rows[..., :1])], -1), np.float32, order="C"))
        dome = self.device.create_texture(format=spy.Format.rgba32_float, width=1024, height=512, usage=spy.TextureUsage.unordered_access | spy.TextureUsage.shader_resource)
        f3, f4 = lambda v: spy.float3(*(float(c) for c in v)), lambda v: spy.float4(*(float(c) for c in v))
        there = {"airMap": picture(air), "skyTaps": self.edge, "taps": self.taps, "maps": self.maps + [self.maps[0]] * (MAPS - len(self.maps)),
                 "view": {"eye": f3(eye - self.centre), "right": f3(right), "up": f3(up), "ahead": f3(ahead), "sun": f3(key.sun), "sunLight": f3(key.light * gain), "sunDisk": f3(above[0][0].light * above[0][1] / (np.pi * SUN_SIZE ** 2)),
                          "around": f3(around), "grey": f3(given["Grey"][:3] * closed + around * (1.0 - closed)), "fog": given["Grey"][3] / 1000.0, "ceiling": given["Cover"][2] / 1.44, "open": open_air, "size": spy.float2(ask.width, ask.height),
                          "tangent": float(np.tan(np.radians(view["fov"]) / 2)), "sunSize": SUN_SIZE, "bounces": ask.bounces, "lampCount": len(self.lamps), "truth": int(view["truth"]), "street": f4(street),
                          "weather": f4(given["Weather"]), "time": view["time"], "wind": f4((0.7 * view["wind"], -0.7 * view["wind"], 0.0, 0.0)), "centre": f3(self.centre), "frame": 0, "dents": dents(view["hit"]),
                          "heavens": [f4(given[name]) for name in ("SunWay", "MoonWay", "MoonUp", "Pole", "Spring", "SunHigh", "SunLow", "Drift", "Cover")]}}
        self.dome.dispatch(thread_count=[1024, 512, 1], vars={**there, "dome": dome})
        self.device.wait_for_idle()
        variables = {**there, "world": self.scene, "light": light, "albedo": albedo, "facing": facing, "domeMap": dome, "veilAdded": picture(added), "veilThrough": picture(through), **self.buffers}
        for number in range(ask.samples):
            variables["view"]["frame"] = number
            self.kernel.dispatch(thread_count=[ask.width, ask.height, 1], vars=variables)
            self.device.wait_for_idle()
        seen, colour, normal = (t.to_numpy()[..., :3] / np.maximum(t.to_numpy()[..., 3:], 1.0) for t in (light, albedo, facing))
        out, key = shown(seen if ask.raw else denoised(seen, colour, normal), view["exposure"] + 1.4 - 1.3 * night, night)
        path = ask.folder / f"{name}.png"
        Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(path)
        print(f"{path}: middle tone {key:.3g} cd/m2, {time.time() - start:.1f} s", flush=True)


def main():
    ask = options()
    ask.folder.mkdir(parents=True, exist_ok=True)
    studio = Studio(ask)
    for words in ask.views:
        studio.shoot(*view_of(words))


if __name__ == "__main__":
    main()
