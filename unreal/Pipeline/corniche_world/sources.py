"""Files of the web version, read only. They belong to another line of work: every change of format is caught here instead of giving a broken world."""
import json

import numpy as np

from . import frame

WORLD = frame.REPOSITORY / "assets/world"
FILES = ("world.json", "terrain.bin", "road.bin", "bld.bin", "bldv.bin", "trees.bin", "quay.bin", "quayn.bin")


def _read(name, dtype):
    return np.fromfile(WORLD / name, dtype)


def meta():
    data = json.loads((WORLD / "world.json").read_text(encoding="utf-8"))
    half = (0.053 * frame.METRES_PER_DEGREE_EAST, 0.023 * frame.METRES_PER_DEGREE_NORTH)
    if not np.allclose(data["bounds"], [-half[0], -half[1], half[0], half[1]], atol=0.01):
        raise ValueError("world.json: the map no longer covers the same piece of land")
    return data


def road():
    """[M, 8]: x, y, z, width, rise to the left per metre, unused, 1 in a tunnel, curvature. One sample every two metres on a closed loop."""
    samples = _read("road.bin", "<f4").reshape(-1, 8).astype(np.float64)
    step = np.hypot(*(np.roll(samples, -1, 0) - samples)[:, [0, 2]].T)
    if len(samples) != meta()["road"] or abs(step - 2.0).max() > 0.05 or not (6.0 < samples[:, 3].min() <= samples[:, 3].max() < 14.0):
        raise ValueError("road.bin: not the format this pipeline knows")
    return samples


def buildings():
    """List of dictionaries: outline [n, 2] in x, z, turned so that walls face outwards, base and top heights, kind (0 villa, 1 old town, 2 modern), roof colour, pitched roof or not."""
    records, corners = _read("bld.bin", "<f4").reshape(-1, 16), _read("bldv.bin", "<i2").reshape(-1, 2) / 50.0
    counts = records[:, 8].astype(int)
    if counts.sum() != len(corners) or not np.all((records[:, 4] >= 0) & (records[:, 4] <= 2)):
        raise ValueError("bld.bin: not the format this pipeline knows")
    out, start = [], 0
    for index, (record, count) in enumerate(zip(records, counts)):
        outline = corners[start:start + count] + record[:2]
        start += count
        out.append({"id": index, "outline": outline, "base": float(record[2]), "top": float(record[3]), "kind": int(record[4]), "roof": record[5:8].astype(float), "pitched": bool(record[9]),
                    "size": (float(record[11]), float(record[12])), "angle": float(record[13]), "centre": (float(record[14]), float(record[15]))})
    return out


def trees():
    """Structured array: x, z, y in metres, kind, scale."""
    raw = _read("trees.bin", np.dtype([("x", "<i2"), ("z", "<i2"), ("y", "<u2"), ("kind", "u1"), ("scale", "u1")]))
    out = np.empty(len(raw), np.dtype([("x", "f8"), ("z", "f8"), ("y", "f8"), ("kind", "u1"), ("scale", "f8")]))
    out["x"], out["z"], out["y"], out["kind"], out["scale"] = raw["x"] / 7.0, raw["z"] / 10.0, raw["y"] / 70.0, raw["kind"], raw["scale"] / 100.0
    return out


def quays():
    """Edge of the water in Monaco: lines of points x, z, from the cape in the west to the beach in the east."""
    points, counts = _read("quay.bin", "<f4").reshape(-1, 2).astype(np.float64), _read("quayn.bin", "<u2").astype(int)
    if counts.sum() != len(points):
        raise ValueError("quay.bin: not the format this pipeline knows")
    return np.split(points, np.cumsum(counts)[:-1])


def boats():
    """Moored boats, as the web version places them."""
    return _read("boats.bin", "<f4")
