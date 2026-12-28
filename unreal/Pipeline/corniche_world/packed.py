"""Reads meshes that the web version has packed: EXT_meshopt_compression for the bytes, KHR_mesh_quantization for the numbers. Only what its files use: version 0 of each codec, no filter.

The formats: https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression
"""
import json
import struct

import numpy as np

from . import glb

TYPES = {5120: np.dtype("i1"), 5121: np.dtype("u1"), 5122: np.dtype("<i2"), 5123: np.dtype("<u2"), 5125: np.dtype("<u4"), 5126: np.dtype("<f4")}
GROUP, BLOCK = 16, 8192                         # bytes that share a width; bytes of a vertex block at most
NEXT = (0, 1, 2, 0, 1)


def _streams(data, at, count):
    """`count` small numbers, in groups of 16 that each have a width of their own."""
    groups = (count + GROUP - 1) // GROUP
    head = data[at:at + (groups + 3) // 4]
    at += len(head)
    out = np.zeros(groups * GROUP, np.uint8)
    for group in range(groups):
        width = head[group // 4] >> (2 * (group % 4)) & 3
        if width == 0:
            continue
        where = slice(group * GROUP, (group + 1) * GROUP)
        if width == 3:
            out[where] = np.frombuffer(data, np.uint8, GROUP, at)
            at += GROUP
            continue
        bits, escape = 2 * width, (1 << 2 * width) - 1
        packed = np.unpackbits(np.frombuffer(data, np.uint8, GROUP * bits // 8, at)).reshape(GROUP, bits)
        values = packed @ (1 << np.arange(bits)[::-1])
        at += GROUP * bits // 8
        large = np.flatnonzero(values == escape)
        values[large] = np.frombuffer(data, np.uint8, len(large), at)
        at += len(large)
        out[where] = values
    return out[:count], at


def attributes(data, count, stride):
    """[count, stride] bytes: each byte of a point is stored as its step from the point before."""
    if data[0] != 0xA0:
        raise ValueError(f"packed points of version {data[0] & 15}, header {data[0]:#x}: not known here")
    out, last, at = np.empty((count, stride), np.uint8), np.frombuffer(data[-stride:], np.uint8), 1
    most = min(BLOCK // stride & ~(GROUP - 1), 256)
    for start in range(0, count, most):
        size = min(most, count - start)
        for byte in range(stride):
            steps, at = _streams(data, at, size)
            steps = (steps >> 1) ^ (0 - (steps & 1)).astype(np.uint8)
            out[start:start + size, byte] = np.cumsum(steps, dtype=np.uint8) + last[byte]
        last = out[start + size - 1].copy()
    if at + max(stride, 32) != len(data):
        raise ValueError("packed points: bytes left over")
    return out


def triangles(data, count):
    """[count] indices of triangles, which are stored by the edges that they share with those before."""
    if data[0] >> 4 != 0xE or data[0] & 15 > 1:
        raise ValueError(f"packed triangles with header {data[0]:#x}: not known here")
    late = 13 if data[0] & 15 >= 1 else 15
    codes, at, table = data[1:1 + count // 3], 1 + count // 3, data[-16:]
    edges, points = [(-1, -1)] * 16, [-1] * 16
    edge = point = fresh = last = 0
    out = np.empty((count // 3, 3), np.int64)

    def read():
        nonlocal at, last
        value = shift = 0
        while True:
            byte = data[at]
            at += 1
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                break
        last += (value >> 1) ^ -(value & 1)
        return last

    def seen(*some):
        nonlocal point
        for one in some:
            points[point] = one
            point = point + 1 & 15

    def shared(*some):
        nonlocal edge
        for one in some:
            edges[edge] = one
            edge = edge + 1 & 15

    for index, code in enumerate(codes):
        if code < 0xF0:
            a, b = edges[edge - 1 - (code >> 4) & 15]
            low = code & 15
            if low < late:
                c = fresh if low == 0 else points[point - 1 - low & 15]
                if low == 0:
                    fresh += 1
                    seen(c)
            else:
                if low == 15:
                    c = read()
                else:
                    c = last = last + (low - (low ^ 3))
                seen(c)
            shared((c, b), (a, c))
        else:
            extra = table[code & 15] if code < 0xFE else data[at]
            if code >= 0xFE:
                at += 1
                if extra == 0:
                    fresh = 0
            first = 0 if code < 0xFF else 15
            # As the encoder numbers them: new points first, in the order of the corners.
            if first == 0:
                a = fresh
                fresh += 1
            two, three = extra >> 4, extra & 15
            b = c = None
            if two == 0:
                b = fresh
                fresh += 1
            elif two != 15:
                b = points[point - two & 15]
            if three == 0:
                c = fresh
                fresh += 1
            elif three != 15:
                c = points[point - three & 15]
            if first == 15:
                a = read()
            if two == 15:
                b = read()
            if three == 15:
                c = read()
            seen(a)
            if two in (0, 15):
                seen(b)
            if three in (0, 15):
                seen(c)
            shared((b, a), (c, b), (a, c))
        out[index] = a, b, c
    if at != len(data) - 16:
        raise ValueError("packed triangles: bytes left over")
    return out


def read(path, names):
    """The meshes of some nodes as glb.Mesh, moved to where their node puts them. Everything is one part, "Mesh"."""
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    data, body = json.loads(raw[20:20 + size]), 28 + size
    opened = {}

    def view(index):
        if index not in opened:
            one = data["bufferViews"][index]["extensions"]["EXT_meshopt_compression"]
            if one.get("filter", "NONE") != "NONE":
                raise ValueError(f"{path.name}: packed with the filter {one['filter']}")
            start = body + one.get("byteOffset", 0)
            packed = raw[start:start + one["byteLength"]]
            opened[index] = triangles(packed, one["count"]).reshape(-1) if one["mode"] == "TRIANGLES" else attributes(packed, one["count"], one["byteStride"])
        return opened[index]

    def array(index):
        one = data["accessors"][index]
        dtype, width, start = TYPES[one["componentType"]], glb.WIDTH[one["type"]], one.get("byteOffset", 0)
        if one["type"] == "SCALAR":
            return view(one["bufferView"])[start // dtype.itemsize:][:one["count"]]
        rows = view(one["bufferView"])[:one["count"], start:start + width * dtype.itemsize]
        values = np.ascontiguousarray(rows).view(dtype).astype(float)
        return np.maximum(values / np.iinfo(dtype).max, -1.0) if one.get("normalized") else values

    out = []
    for name in names:
        node = next(node for node in data["nodes"] if node.get("name") == name)
        primitives = data["meshes"][node["mesh"]]["primitives"]
        if len(primitives) != 1 or "rotation" in node or "matrix" in node:
            raise ValueError(f"{path.name}: {name} is not the simple mesh that this reader knows")
        has = primitives[0]["attributes"]
        normals = array(has["NORMAL"])
        scale = np.array(node.get("scale", (1.0, 1.0, 1.0)))
        normals = normals / scale
        out.append(glb.Mesh(name, array(has["POSITION"]) * scale + node.get("translation", (0.0, 0.0, 0.0)), normals / np.linalg.norm(normals, axis=1, keepdims=True), [array(has["TEXCOORD_0"])],
                            {"Mesh": array(primitives[0]["indices"]).reshape(-1, 3)}, np.round(array(has["COLOR_0"]) * 255.0).astype(np.uint8)))
    return out
