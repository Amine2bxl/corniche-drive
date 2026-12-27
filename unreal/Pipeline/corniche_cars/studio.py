"""All that goes through Blender: opening the models of the web version, texts as solids, light that corners receive, reference pictures.

Works in Blender itself and with its library (`pip install bpy`). Meshes made here have y up like glTF; Blender has z up.
"""
import ctypes
import math
import pathlib

import bpy
import numpy as np

from . import table
from .shape import Shape, cleaned, joined, unit


def empty():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    return scene


def _decoder():
    """The library of Blender for other programmes comes without the small file that opens compressed meshes, but with the decoder behind it."""
    from io_scene_gltf2.io.imp import gltf2_io_binary_meshopt as meshopt
    bridge = meshopt.dll_path("bf_intern_meshopt_bridge", "MeshOptimizer")
    if bridge and bridge.exists():
        return
    found = [path for path in bridge.parent.glob("*meshoptimizer*") if path.suffix in (".so", ".dll", ".dylib")]
    if not found:
        raise SystemExit(f"This Blender cannot open meshes compressed with meshopt: neither {bridge.name} nor meshoptimizer in {bridge.parent}")
    sizes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t]

    def load(gltf):
        if hasattr(gltf, "meshopt_decoder"):
            return
        library = ctypes.CDLL(str(found[0]))
        for name, result, takes in [(f"decode{kind}", ctypes.c_int, sizes + [ctypes.POINTER(ctypes.c_ubyte), ctypes.c_size_t]) for kind in ("VertexBuffer", "IndexBuffer", "IndexSequence")] + [(f"decodeFilter{kind}", None, sizes) for kind in ("Oct", "Quat", "Exp")]:
            function = library[f"meshopt_{name}"]
            function.restype, function.argtypes = result, takes
            setattr(library, name, function)
        gltf.meshopt_decoder = library

    meshopt.MeshoptDecoder.load_library = staticmethod(load)


def opened(file):
    """The parts of a model of the web version: {(group, material): [Shape, ...]}, in its own axes (x left, y up, z forward), and the picture behind the coordinates of each."""
    empty()
    _decoder()
    bpy.ops.import_scene.gltf(filepath=str(table.MODELS / f"{file}.glb"), import_shading="NORMALS", merge_vertices=False)
    out = {}
    for thing in sorted(bpy.data.objects, key=lambda one: one.name):
        if thing.type != "MESH":
            continue
        group, _, material = thing.name.partition("|")
        mesh, matrix = thing.data, np.array(thing.matrix_world)
        points, corners, normals = np.empty(3 * len(mesh.vertices), np.float32), np.empty(len(mesh.loops), np.int32), np.empty(3 * len(mesh.loops), np.float32)
        mesh.vertices.foreach_get("co", points)
        mesh.loops.foreach_get("vertex_index", corners)
        mesh.corner_normals.foreach_get("vector", normals)
        # Each point of a glTF file has one normal and one coordinate: those of any of its corners.
        any_corner = np.zeros(len(mesh.vertices), np.int64)
        any_corner[corners] = np.arange(len(corners))
        points = points.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
        normals = unit(normals.reshape(-1, 3)[any_corner] @ np.linalg.inv(matrix[:3, :3]))
        uv = None
        if mesh.uv_layers:
            uv = np.empty(2 * len(corners), np.float32)
            mesh.uv_layers[0].data.foreach_get("uv", uv)
            uv = uv.reshape(-1, 2)[any_corner] * [1, -1] + [0, 1]                                 # Blender counts from the bottom of a picture, glTF and Unreal from its top
        source = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1).astype(float)
        faces = corners.reshape(-1, 3)
        if np.linalg.det(matrix[:3, :3]) < 0:
            faces = faces[:, ::-1]
        out.setdefault((group, material.split(".")[0]), []).append(cleaned(Shape(source(points), source(normals), faces, uv)))
    return out


def built(name, shape, colours=False):
    """An object of Blender from arrays."""
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(shape.points))
    mesh.vertices.foreach_set("co", np.stack([shape.points[:, 0], -shape.points[:, 2], shape.points[:, 1]], 1).astype(np.float32).ravel())
    mesh.loops.add(3 * len(shape.faces))
    mesh.loops.foreach_set("vertex_index", shape.faces.astype(np.int32).ravel())
    mesh.polygons.add(len(shape.faces))
    mesh.polygons.foreach_set("loop_start", np.arange(0, 3 * len(shape.faces), 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.normals_split_custom_set_from_vertices(np.stack([shape.normals[:, 0], -shape.normals[:, 2], shape.normals[:, 1]], 1).astype(np.float32))
    if colours:
        mesh.color_attributes.active_color = mesh.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    thing = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(thing)
    return thing


def _card(scene):
    """Lets the graphics card trace the rays if Cycles knows it; otherwise all processors do."""
    settings = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            settings.compute_device_type = kind
        except TypeError:                                                                          # not in this build
            continue
        settings.get_devices()
        cards = [device for device in settings.devices if device.type == kind]
        for device in settings.devices:
            device.use = device in cards
        if cards:
            scene.cycles.device = "GPU"
            return kind
    return "CPU"


def sheltered(shapes, around=(), reach=0.35, samples=48):
    """How much of the sky each point sees when only what is nearer than `reach` metres hides it: 0 to 1, one array for each shape. `around` also hides, and gets nothing.

    Cycles does it, with its own rays; the engine works out the light of larger spaces by itself.
    """
    scene = empty()
    _card(scene)
    scene.world = bpy.data.worlds.new("sky")
    scene.world.light_settings.distance = reach
    scene.cycles.samples, scene.cycles.use_denoising = samples, False
    # One object for all: Cycles prepares the whole scene again for each object that it bakes.
    thing = built("parts", joined([Shape(shape.points, shape.normals, shape.faces) for shape in shapes]), True)
    if around:
        built("around", joined([Shape(shape.points, shape.normals, shape.faces) for shape in around]))
    thing.data.materials.append(bpy.data.materials.new("any"))
    thing.select_set(True)
    bpy.context.view_layer.objects.active = thing
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    values = np.empty(4 * len(thing.data.vertices), np.float32)
    thing.data.color_attributes["light"].data.foreach_get("color", values)
    return np.split(values.reshape(-1, 4)[:, 0], np.cumsum([len(shape.points) for shape in shapes])[:-1])


FONTS = table.UNREAL.parent / "css/fonts"


def lettering(text, height, thick, font="barlow-semi-condensed-latin-700-normal.woff2", spacing=1.0):
    """A text as a flat solid: x to the right, y up, z towards the reader; its middle at the origin, its back at z = 0. Points and triangles."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.font, curve.space_character = text, bpy.data.fonts.load(str(FONTS / font), check_existing=True), spacing
    curve.align_x, curve.align_y, curve.resolution_u = "CENTER", "CENTER", 4
    curve.extrude = 0.5
    thing = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(thing)
    mesh = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.calc_loop_triangles()
    points, faces = np.empty(3 * len(mesh.vertices)), np.empty(3 * len(mesh.loop_triangles), np.int32)
    mesh.vertices.foreach_get("co", points)
    mesh.loop_triangles.foreach_get("vertices", faces)
    bpy.data.objects.remove(thing)
    points = points.reshape(-1, 3)
    points[:, :2] = (points[:, :2] - (points[:, :2].min(0) + points[:, :2].max(0)) / 2) * height / np.ptp(points[:, 1])
    points[:, 2] = (points[:, 2] + 0.5) * thick
    return points, faces.reshape(-1, 3)
