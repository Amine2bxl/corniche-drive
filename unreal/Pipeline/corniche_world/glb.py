"""Writes and reads binary glTF (.glb), the format in which meshes go to Unreal: any viewer and Blender open it, and Source/CornicheEditor imports it."""
import dataclasses
import json
import struct

import numpy as np

FLOAT, UBYTE, UINT, USHORT = 5126, 5121, 5125, 5123
TYPES = {FLOAT: np.dtype("<f4"), UBYTE: np.dtype("u1"), UINT: np.dtype("<u4"), USHORT: np.dtype("<u2")}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


@dataclasses.dataclass
class Mesh:
    """Triangles of one object. Faces turn counter-clockwise seen from outside. `parts` gives the triangles of each material."""
    name: str
    positions: np.ndarray                      # [n, 3] metres
    normals: np.ndarray                        # [n, 3]
    uvs: list                                  # up to four arrays [n, 2]
    parts: dict                                # material name: [m, 3] indices
    colours: np.ndarray | None = None          # [n, 4] bytes
    place: tuple = (0.0, 0.0, 0.0)             # where its origin stands in the world

    @property
    def triangles(self):
        return sum(len(p) for p in self.parts.values())


def write(path, meshes):
    chunks, views, accessors, offset = [], [], [], 0

    def add(array, component, kind, target, bounds=False, normalized=False):
        nonlocal offset
        data = np.ascontiguousarray(array, TYPES[component]).tobytes()
        data += b"\0" * (-len(data) % 4)
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data), "target": target})
        offset += len(data)
        chunks.append(data)
        accessor = {"bufferView": len(views) - 1, "componentType": component, "count": len(array), "type": kind}
        if bounds:
            accessor["min"], accessor["max"] = [float(v) for v in np.min(array, 0)], [float(v) for v in np.max(array, 0)]
        if normalized:
            accessor["normalized"] = True
        accessors.append(accessor)
        return len(accessors) - 1

    materials = sorted({name for mesh in meshes for name in mesh.parts})
    nodes, shapes = [], []
    for mesh in meshes:
        attributes = {"POSITION": add(np.asarray(mesh.positions, np.float32), FLOAT, "VEC3", 34962, bounds=True), "NORMAL": add(mesh.normals, FLOAT, "VEC3", 34962)}
        for i, uv in enumerate(mesh.uvs):
            attributes[f"TEXCOORD_{i}"] = add(uv, FLOAT, "VEC2", 34962)
        if mesh.colours is not None:
            attributes["COLOR_0"] = add(mesh.colours, UBYTE, "VEC4", 34962, normalized=True)
        primitives = [{"attributes": attributes, "indices": add(np.asarray(faces).reshape(-1), UINT, "SCALAR", 34963), "material": materials.index(name)} for name, faces in sorted(mesh.parts.items()) if len(faces)]
        shapes.append({"name": mesh.name, "primitives": primitives})
        nodes.append({"name": mesh.name, "mesh": len(shapes) - 1, "translation": [float(v) for v in mesh.place]})
    head = json.dumps({
        "asset": {"version": "2.0", "generator": "corniche_world"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": shapes,
        "materials": [{"name": name} for name in materials], "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": offset}]}, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as out:
        out.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + offset))
        out.write(struct.pack("<I4s", len(head), b"JSON") + head)
        out.write(struct.pack("<I4s", offset, b"BIN\0"))
        for data in chunks:
            out.write(data)
    return path


def read(path):
    raw = path.read_bytes()
    magic, version, size = struct.unpack_from("<4sII", raw)
    if magic != b"glTF" or version != 2 or size != len(raw):
        raise ValueError(f"{path}: not a complete binary glTF file")
    head_size = struct.unpack_from("<I", raw, 12)[0]
    data, body = json.loads(raw[20:20 + head_size]), 28 + head_size

    def array(index):
        accessor = data["accessors"][index]
        view, dtype, width = data["bufferViews"][accessor["bufferView"]], TYPES[accessor["componentType"]], WIDTH[accessor["type"]]
        values = np.frombuffer(raw, dtype, accessor["count"] * width, body + view.get("byteOffset", 0) + accessor.get("byteOffset", 0))
        return values.reshape(-1, width) if width > 1 else values

    out = []
    for node in data["nodes"]:
        if "mesh" not in node:
            continue
        primitives = data["meshes"][node["mesh"]]["primitives"]
        attributes = primitives[0]["attributes"]
        if any(p["attributes"] != attributes for p in primitives):
            raise ValueError(f"{path}: this reader expects the parts of a mesh to share their points")
        out.append(Mesh(node["name"], array(attributes["POSITION"]), array(attributes["NORMAL"]), [array(attributes[f"TEXCOORD_{i}"]) for i in range(4) if f"TEXCOORD_{i}" in attributes],
                        {data["materials"][p["material"]]["name"]: array(p["indices"]).reshape(-1, 3) for p in primitives},
                        array(attributes["COLOR_0"]) if "COLOR_0" in attributes else None, tuple(node.get("translation", (0.0, 0.0, 0.0)))))
    return out
