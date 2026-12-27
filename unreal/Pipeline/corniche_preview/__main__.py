"""python -m corniche_preview <folder> "day at=3000 side=1.6" "rain at=3000 rain=0.4 wet=1 puddles=0.6" "night at=3000 sun=-20,300" [--width 1280 --samples 24]

Each view is a name, then what differs from VIEW. `at` is a distance along the road in metres; the camera stands `side` metres to the right of the centre line and looks along the road.
"""
import argparse
import concurrent.futures
import pathlib
import sys
import time

import numpy as np
import slangpy as spy
from PIL import Image

from corniche_world import frame, glb, layout

from . import sky

sys.path.insert(0, str(frame.UNREAL / "Content/Python"))
from corniche import shaders  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
WORLD = frame.IMPORT / "world"
POINT = np.dtype([("p", "<f4", 3), ("n", "<f4", 3), ("u", "<f4", 4), ("c", "<u4")])


VIEW = {"at": 2000.0, "side": 1.2, "up": 1.25, "back": 0.0, "yaw": 0.0, "pitch": -2.0, "fov": 70.0, "sun": (40.0, 230.0), "haze": 1.0,
        "rain": 0.0, "wet": 0.0, "puddles": 0.0, "time": 3.0, "exposure": 0.0, "radius": 900.0}
MAPS = 512


def options():
    ask = argparse.ArgumentParser(prog="corniche_preview")
    ask.add_argument("folder", type=pathlib.Path)
    ask.add_argument("views", nargs="+")
    for name, value in (("width", 960), ("height", 0), ("samples", 12), ("bounces", 3)):
        ask.add_argument(f"--{name}", type=int, default=value)
    ask.add_argument("--raw", action="store_true", help="keep the noise")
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
        out[key] = tuple(float(v) for v in value.split(",")) if key == "sun" else float(value)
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

    def place(self, mesh, matrices, tints, photo=0):
        for matrix, tint in zip(matrices, tints):
            first_point, _, first_face, _ = self.meshes[mesh]
            self.placed.append((mesh, matrix))
            self.records.append((3 * first_face, first_point, first_face, photo, *tint))

    def add(self, path, photo=0):
        for one in glb.read(path):
            if one.name.startswith("SM_"):
                matrix = np.eye(3, 4)
                matrix[:, 3] = np.asarray(one.place) - self.centre
                self.place(self.mesh(one), [matrix], [(1.0, 1.0, 1.0, 0.5)], photo)

    def scatter(self, path, reach):
        rows = np.fromfile(path, np.float32).reshape(-1, 14).astype(float)
        rows = rows[np.hypot(rows[:, 0] - self.centre[0], rows[:, 2] - self.centre[2]) < reach]
        if not len(rows):
            return rows
        x, y, z, w = rows[:, 3:7].T
        turn = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], 1).reshape(-1, 3, 3)
        matrices = np.concatenate([turn * rows[:, None, 7:10], (rows[:, :3] - self.centre)[:, :, None]], 2)
        self.place(self.piece(path.stem.split("_", 1)[1]), matrices, rows[:, 10:14])
        return rows

    def piece(self, name):
        self.pieces = getattr(self, "pieces", {})
        if name not in self.pieces:
            self.pieces[name] = self.mesh(glb.read(WORLD / f"modules/SM_{name}.glb")[0])
        return self.pieces[name]


def gather(road, eye, radius, photo_of):
    """What can be seen from a place of the road, and the lamps near it."""
    scene, lamps = Scene(np.round(eye)), []
    near = lambda x, z, reach: np.hypot(x - eye[0], z - eye[2]) < reach
    for number in range(road.pieces):
        middle = number * layout.PIECE + layout.PIECE // 2
        if near(road.x[middle], road.z[middle], radius):
            scene.add(WORLD / f"road/SM_Road_{number:03d}.glb")
    for path in (WORLD / "road").glob("SM_Portal_*.glb"):
        scene.add(path)
    for folder, prefix in (("terrain", "SM_Terrain"), ("city", "SM_City")):
        for path in sorted((WORLD / folder).glob(f"{prefix}_*.glb")):
            i, j = (int(v) for v in path.stem.split("_")[2:])
            if near(frame.X0 + (i + 0.5) * frame.TILE, frame.Z0 + (j + 0.5) * frame.TILE, radius * (1.6 if folder == "terrain" else 1.2)):
                scene.add(path, photo_of(f"T_Terrain_{i:02d}_{j:02d}") if folder == "terrain" else 0)
    for path in sorted((WORLD / "instances").glob("*.bin")):
        rows = scene.scatter(path, 120.0 if path.stem.endswith("bars") else 350.0)
        kind = path.stem.split("_", 1)[1]
        for row in rows if kind in ("lamp", "lantern", "tunnel_light") else ():
            height, power, colour, spread = {"lamp": (8.0, 1500.0, (1.0, 0.83, 0.61), 0.25), "lantern": (3.6, 220.0, (1.0, 0.75, 0.5), 0.0), "tunnel_light": (-0.15, 900.0, (1.0, 0.9, 0.75), 0.05)}[kind]
            y = 2.0 * (row[3] * row[5] + row[4] * row[6]), 1.0 - 2.0 * (row[3] ** 2 + row[4] ** 2)          # where the front of the piece looks
            ahead = 1.7 if kind == "lamp" else 0.0
            lamps.append((*(row[:3] + [ahead * y[0], height, ahead * y[1]] - scene.centre), power, *colour, spread, kind == "tunnel_light"))
    return scene, lamps


def materials():
    """The code of all materials in one function, and the pictures that they need, in order."""
    table, pictures = shaders.table(), {}
    source = "struct FCorniche\n{\n" + shaders.text("Common.hlsl") + "};\n"
    source += "struct In { " + " ".join(f"{shaders.WIDTH[n]} {name};" for name, n in table["inputs"].items()) + " };\n"
    source += "struct Out { float3 Base; " + " ".join(f"{shaders.WIDTH[n]} {name};" for name, n in table["outputs"].items()) + " bool world; };\n"
    source += f"SamplerState taps;\nTexture2D<float4> maps[{MAPS}];\n"
    for master, one in table["masters"].items():
        takes = [f"Texture2D {name}, SamplerState {name}Sampler" if n is None else f"{shaders.WIDTH[n]} {name}" for name, n in shaders.parameters(master)]
        source += f"float3 {master}({', '.join(takes + [f'inout {shaders.WIDTH[table['outputs'][name]]} {name}' for name in one['outputs']])})\n{{\nFCorniche C;\n{shaders.text(one['code'])}}}\n"
    source += "void Shade(uint material, uint photo, In I, inout Out O)\n{\n\tswitch (material)\n\t{\n"
    for number, name in enumerate(shaders.names()):
        one = shaders.resolved(name)
        master = table["masters"][one["parent"]]
        gives = [f"I.{i}" for i in master["inputs"]] + [f"{v:.6f}" for v in one["scalars"].values()] + ["float3({:.5f}, {:.5f}, {:.5f})".format(*v[:3]) for v in one["vectors"].values()]
        for role, texture in one["textures"].items():
            gives.append("maps[photo], taps" if role == "Photo" else f"maps[{pictures.setdefault(texture, len(pictures))}], taps")
        gives += [f"O.{o}" for o in master["outputs"]]
        source += f"\t\tcase {number}: O.Base = {one['parent']}({', '.join(gives)}); O.world = {'true' if master.get('world_normal') else 'false'}; break;\n"
    source += "\t}\n}\n"
    return source, list(pictures)


def load(name):
    """A picture and its smaller versions."""
    path = next(p for p in (WORLD / f"photo/{name}.jpg", frame.IMPORT / f"textures/{name}.jpg", frame.IMPORT / f"textures/{name}.png") if p.exists())
    levels = [Image.open(path).convert("RGBA")]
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
    instances.write(0, [{"transform": spy.float3x4(matrix.astype(np.float32)), "instance_id": k, "instance_mask": 0xFF, "instance_contribution_to_hit_group_index": 0, "flags": spy.AccelerationStructureInstanceFlags.none,
                         "acceleration_structure": bottom[mesh].handle} for k, (mesh, matrix) in enumerate(scene.placed)])
    top = build([instances.build_input_instances()])
    device.submit_command_buffer(encoder.finish())
    device.wait_for_idle()
    return top, (bottom, instances, keep)


def shown(light, exposure):
    """What a camera makes of it: exposure from the middle tones, then the film curve of ACES (fit of S. Hill), close to that of the engine."""
    luminance = light @ np.array([0.2126, 0.7152, 0.0722])
    key = np.exp(np.mean(np.log(np.maximum(luminance[light.shape[0] // 4:], 1e-3))))
    value = light * (0.20 / key) * 2.0 ** exposure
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
        module = self.device.load_module_from_source("tracer", source + (HERE / "tracer.slang").read_text(encoding="utf-8"))
        self.kernel = self.device.create_compute_kernel(self.device.link_program([module], [module.entry_point("Trace")]))
        self.maps, self.place, self.scene = [], None, None
        self.taps, self.edge = self.device.create_sampler(max_anisotropy=8), self.device.create_sampler(address_v=spy.TextureAddressingMode.clamp_to_edge)

    def photo(self, name):
        if name not in self.names:
            self.names.append(name)
        return self.names.index(name)

    def stand(self, view):
        """Loads what surrounds a view, unless the last one stood at the same place."""
        eye, _, _, _ = self.camera(view)
        place = (*np.round(eye / 40.0), view["radius"])
        if place == self.place:
            return
        start = time.time()
        scene, self.lamps = gather(self.road, eye, view["radius"], self.photo)
        self.place, self.centre = place, scene.centre
        arrays = {"points": np.concatenate(scene.points), "indices": np.concatenate(scene.indices), "faces": np.concatenate(scene.faces),
                  "records": np.array(scene.records, np.dtype([(name, kind) for name, kind in zip("ipfhrgbc", ["<u4"] * 4 + ["<f4"] * 4)])),
                  "lamps": np.array([lamp[:8] for lamp in sorted(self.lamps, key=lambda lamp: not lamp[8])] or [(0,) * 8], "<f4")}
        usage = spy.BufferUsage.shader_resource | spy.BufferUsage.acceleration_structure_build_input
        self.buffers = {name: self.device.create_buffer(struct_size={"points": POINT.itemsize, "records": 32, "lamps": 32}.get(name, 4), usage=usage, data=data.view(np.uint8).reshape(-1)) for name, data in arrays.items()}
        self.scene, self.keep = accelerate(self.device, scene, self.buffers)
        with concurrent.futures.ThreadPoolExecutor() as pool:
            wanted = self.names[len(self.maps):]
            self.maps += [upload(self.device, name, levels) for name, levels in zip(wanted, pool.map(load, wanted))]
        print(f"{len(scene.meshes)} meshes, {sum(m[3] for m in scene.meshes) / 1e6:.2f} million triangles, {len(scene.placed)} placed, {len(self.maps)} textures, {len(self.lamps)} lamps: {time.time() - start:.1f} s", flush=True)

    def camera(self, view):
        road = self.road
        station = int(round(view["at"] / road.step)) % road.count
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
        elevation, azimuth = view["sun"]
        above = sky.Sky(sky.sun_direction(elevation, azimuth), view["haze"])
        night = 1.0 - np.clip((elevation + 5.7) / 6.9, 0.0, 1.0)
        dome = above.picture() + 0.002                                                            # the glow of a clear night
        blank = lambda: self.device.create_texture(format=spy.Format.rgba32_float, width=ask.width, height=ask.height, usage=spy.TextureUsage.unordered_access | spy.TextureUsage.shader_resource, data=np.zeros((ask.height, ask.width, 4), np.float32))
        light, albedo, facing = blank(), blank(), blank()
        heavens = self.device.create_texture(format=spy.Format.rgba32_float, width=dome.shape[1], height=dome.shape[0], usage=spy.TextureUsage.shader_resource, data=np.array(np.concatenate([dome, np.ones_like(dome[..., :1])], -1), np.float32, order="C"))
        f3 = lambda v: spy.float3(*(float(c) for c in v))
        variables = {"world": self.scene, "light": light, "albedo": albedo, "facing": facing, "skyMap": heavens, "skyTaps": self.edge, "taps": self.taps, "maps": self.maps + [self.maps[0]] * (MAPS - len(self.maps)), **self.buffers,
                     "view": {"eye": f3(eye - self.centre), "right": f3(right), "up": f3(up), "ahead": f3(ahead), "sun": f3(above.sun), "sunLight": f3(above.light if elevation > -0.8 else np.zeros(3)), "size": spy.float2(ask.width, ask.height),
                              "tangent": float(np.tan(np.radians(view["fov"]) / 2)), "sunSize": 0.0047, "skyGain": 1.0, "bounces": ask.bounces, "lampCount": len(self.lamps) if night > 0.4 else sum(lamp[8] for lamp in self.lamps),
                              "weather": spy.float4(view["wet"], view["puddles"], view["rain"], float(night)), "time": view["time"], "seaLevel": float(-self.centre[1]), "frame": 0}}
        for number in range(ask.samples):
            variables["view"]["frame"] = number
            self.kernel.dispatch(thread_count=[ask.width, ask.height, 1], vars=variables)
            self.device.wait_for_idle()
        seen, colour, normal = (t.to_numpy()[..., :3] / ask.samples for t in (light, albedo, facing))
        out, key = shown(seen if ask.raw else denoised(seen, colour, normal), view["exposure"])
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
