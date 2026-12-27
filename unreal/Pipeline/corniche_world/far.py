"""The land beyond the map, out to 65 km: Nice, the cape of Antibes and the Esterel to the west, Menton and the Italian coast to the east, the Alps behind.

Heights: Copernicus DEM GLO-30, free for any use with this notice: (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
Colours: EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0.

Two square rings around the map: one with a point every 32 m at most, one with a point every 128 m. The Earth is round here: from the Grande Corniche the horizon lies 80 km away and 0.7 degrees down.
"""
import concurrent.futures
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib

import numpy as np
from PIL import Image
from scipy import ndimage

from . import canopy, frame, glb, ign, relief, terrain
from .sweep import unit

HEIGHTS = "https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif"
PICTURES = "https://tiles.maps.eox.at/wms"
CELLS = 1024                                    # steps along each side of a ring
NEAR, WIDE = 32.0, 128.0                        # metres of a step
FLAT, EARTH = 5000.0, 6360000.0                 # metres around the origin where the sea is level, and the radius of the planet, the same as in Unreal's Sky Atmosphere
BED = 25.0                                      # the land goes on that far below the sea
PIXELS = 4096                                   # of each picture
LIT = 1.0 / 9.0                                 # share of the pixels of a town that hold a light
MATERIALS = {"Near": "FarNear", "Wide": "FarWide"}
DEEP = np.array([0.0016, 0.0105, 0.0270], np.float32)       # light that comes back out of clear water without a bed: the Mediterranean, one kilometre from the coast
BED_SEEN = np.array([0.10, 0.40, 0.55], np.float32)         # what the satellite makes brighter near the shore, against what the aerial photographs of the same water say


def drop(x, z):
    """How far the surface of the Earth has fallen away from the plane of the map."""
    return np.maximum(np.hypot(x, z) - FLAT, 0.0) ** 2 / (2.0 * EARTH)


def _ask(url, start=None, size=None):
    problem = None
    for attempt in range(5):
        try:
            headers = {"User-Agent": "terrain-pipeline/1.0"} | ({} if start is None else {"Range": f"bytes={start}-{start + size - 1}"})
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=120) as answer:
                return answer.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            problem = error
        time.sleep(2.0 ** attempt)
    raise RuntimeError(f"{url}: {problem}")


def _degree(north, east, level, box=None):
    """Heights of a square degree, row 0 to the north, every second of arc or, at higher levels, every 2 or 4. Box: only what lies in rows box[0] to box[1] and columns box[2] to box[3], the rest is 0."""
    url = HEIGHTS.format(f"Copernicus_DSM_COG_10_N{north:02d}_00_E{east:03d}_00_DEM")
    head = _ask(url, 0, 16384)
    at = struct.unpack("<I", head[4:8])[0]
    for _ in range(level):
        at = struct.unpack("<I", head[(end := at + 2 + 12 * struct.unpack("<H", head[at:at + 2])[0]):end + 4])[0]
    tags = {}
    for k in range(struct.unpack("<H", head[at:at + 2])[0]):
        tag, kind, count, value = struct.unpack("<HHI4s", head[at + 2 + 12 * k:at + 14 + 12 * k])
        if kind in (3, 4) and tag in (256, 257, 259, 317, 322, 323, 324, 325):
            form, wide = ("H", 2) if kind == 3 else ("I", 4)
            place = value if wide * count <= 4 else head[(start := struct.unpack("<I", value)[0]):start + wide * count]
            tags[tag] = struct.unpack(f"<{count}{form}", place[:wide * count])
    columns, rows, side = tags[256][0], tags[257][0], tags[322][0]
    if (tags[259][0], tags[317][0], tags[323][0]) != (8, 3, side):
        raise RuntimeError(f"{url}: not packed as we know it")
    across = -(-columns // side)
    out = np.zeros((-(-rows // side) * side, across * side), np.float32)
    box = box or (0, rows, 0, columns)
    wanted = [k for k in range(len(tags[324])) if k // across * side < box[1] and (k // across + 1) * side > box[0] and k % across * side < box[3] and (k % across + 1) * side > box[2]]

    def one(k):
        # Differences between neighbouring bytes, the highest bytes of a row first.
        raw = np.frombuffer(zlib.decompress(_ask(url, tags[324][k], tags[325][k])), np.uint8).reshape(side, 4 * side)
        return k, np.cumsum(raw, 1, np.uint8).reshape(side, 4, side).transpose(0, 2, 1).copy().view(">f4")[..., 0]

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for k, piece in pool.map(one, wanted):
            out[k // across * side:(k // across + 1) * side, k % across * side:(k % across + 1) * side] = piece
    return out[:rows, :columns]


def _survey(step):
    """Copernicus heights at the points of a ring, metres above the sea; 0 is the sea."""
    line = (np.arange(CELLS + 1) - CELLS / 2) * step
    longitude, latitude = frame.degrees(line, line)
    level = 0 if step < 60.0 else 2
    every = 3600 // 2 ** level
    out = np.zeros((CELLS + 1, CELLS + 1), np.float32)
    for north in range(int(np.floor(latitude.min())), int(np.floor(latitude.max())) + 1):
        for east in range(int(np.floor(longitude.min())), int(np.floor(longitude.max())) + 1):
            rows, columns = (north + 1 - latitude) * every - 0.5 + 0.5 / 2 ** level, (longitude - east) * every - 0.5 + 0.5 / 2 ** level          # centres of pixels
            j, i = np.where((rows > -0.5) & (rows < every - 0.5))[0], np.where((columns > -0.5) & (columns < every - 0.5))[0]
            if len(j) and len(i):
                grid = _degree(north, east, level, (rows[j].min(), rows[j].max() + 2, columns[i].min(), columns[i].max() + 2))
                out[np.ix_(j, i)] = ndimage.map_coordinates(grid, np.meshgrid(rows[j], columns[i], indexing="ij"), order=1, mode="nearest")
    return out


def survey(step):
    return frame.kept(f"far{step:.0f}", lambda: _survey(step))


def _beyond(x, z):
    """Distance to the map, and the nearest point of its border or inside."""
    px, pz = np.clip(x, frame.X0, frame.X1), np.clip(z, frame.Z0, frame.Z1)
    return np.hypot(x - px, z - pz), px, pz


def heights(step):
    """What is drawn: joined to the border of the map, bent with the Earth, below the sea where there is sea."""
    line = (np.arange(CELLS + 1) - CELLS / 2) * step
    z, x = np.meshgrid(line, line, indexing="ij")
    measured = np.array(survey(step))
    away, px, pz = _beyond(x, z)
    close = away < 900.0
    ground, _ = terrain.shaped()
    edge = relief.at(ground, px[close], pz[close]) - ndimage.map_coordinates(measured, [pz[close] / step + CELLS / 2, px[close] / step + CELLS / 2], order=1)
    t = np.clip(away[close] / 900.0, 0.0, 1.0)
    sea = measured <= 0.0
    measured[close] += edge * (1.0 - t * t * (3.0 - 2.0 * t))
    measured[sea & (away > 0.0)] = -BED
    return measured - drop(x, z), x, z


def triangles(height, allowed, forced):
    """Right-angled triangles cut in two wherever the middle of their long side would be wrong by more than `allowed` metres, or is `forced`: rows of three (row, column) points.

    Each error holds the largest of those below it, so that a cut never leaves a hole beside it (Evans, Kirkpatrick and Townsend, "Right-triangulated irregular networks", 2001).
    """
    n = height.shape[0] - 1
    worst = np.where(forced, 9.0, 0.0).astype(np.float32)
    own = lambda middle, a, b: np.maximum(worst[middle], np.abs(height[middle] - 0.5 * (height[a] + height[b])) / allowed[middle])
    s = 1
    while s < n:
        odd, even, before, after = slice(s, n, 2 * s), slice(0, n + 1, 2 * s), slice(0, n, 2 * s), slice(2 * s, n + 1, 2 * s)
        for middle, a, b in (((even, odd), (even, before), (even, after)), ((odd, even), (before, even), (after, even))):
            worst[middle] = own(middle, a, b)
            if s > 1:
                # The centres of the cells half as large that touch this point.
                half, around = s // 2, np.zeros_like(worst[middle])
                j, i = np.meshgrid(*(np.arange(n + 1)[part] for part in middle), indexing="ij")
                for dj in (-half, half):
                    for di in (-half, half):
                        inside = (j + dj >= 0) & (j + dj <= n) & (i + di >= 0) & (i + di <= n)
                        around = np.maximum(around, np.where(inside, worst[np.clip(j + dj, 0, n), np.clip(i + di, 0, n)], 0.0))
                worst[middle] = np.maximum(worst[middle], around)
        centre = (odd, odd)
        rising = np.add.outer(np.arange(n // (2 * s)), np.arange(n // (2 * s))) % 2 == 0
        value = np.where(rising, own(centre, (before, before), (after, after)), own(centre, (before, after), (after, before)))
        for side in ((before, odd), (after, odd), (odd, before), (odd, after)):
            value = np.maximum(value, worst[side])
        worst[centre] = value
        s *= 2
    done, now = [], np.array([[[0, 0], [n, n], [0, n]], [[n, n], [0, 0], [n, 0]]])
    while len(now):
        a, b, c = now[:, 0], now[:, 1], now[:, 2]
        middle = (a + b) // 2
        cut = (worst[middle[:, 0], middle[:, 1]] > 1.0) & (np.abs(a - c).sum(1) > 1)
        done.append(now[~cut])
        a, b, c, middle = a[cut], b[cut], c[cut], middle[cut]
        now = np.concatenate([np.stack([c, a, middle], 1), np.stack([b, c, middle], 1)])
    return np.concatenate(done)


def ring(name, step, hole):
    """One of the two rings. Hole: half its width and depth, metres, on lines of the grid."""
    height, x, z = heights(step)
    away = _beyond(x, z)[0]
    allowed = np.maximum(0.0016 * (away + 700.0), 0.6)
    under = (height < -0.5 * BED) & (ndimage.maximum_filter(height + drop(x, z), 5) < 0.0)
    allowed = np.where(under, 1e6, allowed)                                                         # nobody sees the bed of the sea
    rim = ((np.abs(np.abs(x) - hole[0]) < 0.1) & (np.abs(z) <= hole[1] + 0.1)) | ((np.abs(np.abs(z) - hole[1]) < 0.1) & (np.abs(x) <= hole[0] + 0.1))
    faces = triangles(height, allowed, rim)
    middle = faces.mean(1)
    mx, mz = (middle[:, 1] - CELLS / 2) * step, (middle[:, 0] - CELLS / 2) * step
    dry = ~under[faces[..., 0], faces[..., 1]].all(1)
    faces = faces[((np.abs(mx) > hole[0]) | (np.abs(mz) > hole[1])) & dry]
    points = faces[..., 0] * (CELLS + 1) + faces[..., 1]
    used, points = np.unique(points, return_inverse=True)
    points = points.reshape(-1, 3)
    j, i = np.divmod(used, CELLS + 1)
    positions = np.stack([x[j, i], height[j, i], z[j, i]], 1)
    slope = np.gradient(height, step)
    normals = unit(np.stack([-slope[1][j, i], np.ones(len(used)), -slope[0][j, i]], 1))
    turned = np.cross(positions[points[:, 1]] - positions[points[:, 0]], positions[points[:, 2]] - positions[points[:, 0]])[:, 1] < 0
    points[turned] = points[turned][:, ::-1]
    # An apron under each open border: beyond it lies ground of another grid.
    edges = np.concatenate([points[:, [0, 1]], points[:, [1, 2]], points[:, [2, 0]]])
    key = edges.min(1) * len(used) + edges.max(1)
    _, first, count = np.unique(key, return_index=True, return_counts=True)
    rim = edges[first[count == 1]]
    outer = CELLS / 2 * step
    ends = positions[rim]
    border = ((np.abs(np.abs(ends[..., 0]) - outer) < 1.0).all(1) | (np.abs(np.abs(ends[..., 2]) - outer) < 1.0).all(1) | ((np.abs(ends[..., 0]) <= hole[0] + 1.0) & (np.abs(ends[..., 2]) <= hole[1] + 1.0)).all(1))
    rim = rim[border]
    low = len(positions) + np.arange(2 * len(rim)).reshape(-1, 2)
    below = positions[rim].reshape(-1, 3) - [0.0, 60.0, 0.0]
    positions, normals = np.concatenate([positions, below]), np.concatenate([normals, normals[rim].reshape(-1, 3)])
    strip = np.concatenate([np.stack([rim[:, 0], low[:, 0], rim[:, 1]], 1), np.stack([rim[:, 1], low[:, 0], low[:, 1]], 1)])
    points = np.concatenate([points, strip, strip[:, ::-1]])                                        # seen from both sides
    uv = positions[:, [0, 2]] / (2.0 * outer) + 0.5
    return glb.Mesh(f"SM_Far_{name}", positions.astype(np.float32), normals.astype(np.float32), [uv.astype(np.float32)], {MATERIALS[name]: points}, None, (0.0, 0.0, 0.0))


def _satellite(step):
    """Sentinel-2 over a ring, as bytes [PIXELS, PIXELS, 3], row 0 to the north."""
    half, count = CELLS / 2 * step, PIXELS // 1024
    size = 2.0 * half / count
    out = np.zeros((PIXELS, PIXELS, 3), np.uint8)

    def one(k):
        j, i = divmod(k, count)
        west, north = frame.degrees(-half + i * size, -half + j * size)
        east, south = frame.degrees(-half + (i + 1) * size, -half + (j + 1) * size)
        path = frame.CACHE / f"eox/{step:.0f}_{j}_{i}.jpg"
        if not path.exists():
            body = _ask(PICTURES + "?" + urllib.parse.urlencode({"SERVICE": "WMS", "VERSION": "1.1.1", "REQUEST": "GetMap", "LAYERS": "s2cloudless", "STYLES": "", "SRS": "EPSG:4326",
                                                                 "BBOX": f"{west:.8f},{south:.8f},{east:.8f},{north:.8f}", "WIDTH": 1024, "HEIGHT": 1024, "FORMAT": "image/jpeg"}))
            if body[:2] != b"\xff\xd8":
                raise RuntimeError(f"{PICTURES}: no picture but {body[:200]}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.with_suffix(".part").write_bytes(body)
            path.with_suffix(".part").replace(path)
        return j, i, np.asarray(Image.open(path).convert("RGB"))

    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        for j, i, piece in pool.map(one, range(count * count)):
            out[1024 * j:1024 * (j + 1), 1024 * i:1024 * (i + 1)] = piece
    return out


def _matched():
    """For each colour a curve from the bytes of the satellite to the light that the ground of the map sends back, so that no border shows: the same land, seen by both."""
    # The map as M_Ground draws it (Shaders/Ground.hlsl), every 8 m.
    photo = np.asarray(relief.mosaic(ign.PHOTO))[:-1, :-1]
    few = lambda grid: grid.reshape(grid.shape[0] // 8, 8, grid.shape[1] // 8, 8, *grid.shape[2:]).mean((1, 3))
    seen = few((photo / 255.0).astype(np.float32) ** 2.2) * 0.55 * np.array([1.06, 0.98, 0.94], np.float32)
    grey = np.array([0.2126, 0.7152, 0.0722], np.float32)
    seen *= (1.0 + 1.7 * np.exp(-(seen @ grey) / 0.035))[..., None]
    light = seen @ grey
    woods = few((np.asarray(canopy.beyond())[:-1, :-1] > 0.5).astype(np.float32) + (np.asarray(canopy.heights())[:-1, :-1] > 2.0))[..., None].clip(0.0, 1.0)
    crowns = 0.9 * np.array([0.046, 0.064, 0.022], np.float32) * np.clip((light / 0.030) ** 0.6, 0.5, 2.2)[..., None]
    target = seen * (1.0 - woods) + crowns * woods
    dry = ndimage.binary_erosion(few((~np.asarray(relief.water())[:-1, :-1]).astype(np.float32)) > 0.99, iterations=3)
    satellite = _satellite(NEAR)
    x, z = np.meshgrid(frame.X0 + 8.0 * (np.arange(dry.shape[1]) + 0.5), frame.Z0 + 8.0 * (np.arange(dry.shape[0]) + 0.5))
    pixel = 2.0 * CELLS / 2 * NEAR / PIXELS
    there = satellite[((z + CELLS / 2 * NEAR) / pixel).astype(int), ((x + CELLS / 2 * NEAR) / pixel).astype(int)]
    share = np.linspace(0.5, 99.5, 60)
    curves = []
    for c in range(3):
        source, wanted = np.percentile(there[dry][:, c], share), np.percentile(target[dry][:, c], share)
        source += np.arange(60) * 1e-4                                                              # bytes repeat, np.interp wants them to rise
        curves.append(np.interp(np.arange(256), source, wanted, left=wanted[0] * 0.8, right=wanted[-1]))
    return np.stack(curves, 1)


def _on_pixels(grid, order=1):
    """The points of a ring brought to the pixels of its pictures."""
    k = (np.arange(PIXELS) + 0.5) * CELLS / PIXELS
    return ndimage.map_coordinates(grid.astype(np.float32), np.meshgrid(k, k, indexing="ij"), order=order)


def coast(satellite, step):
    """The colour of the water as M_Sea reads it: deep blue, and what the satellite sees of the bed near the shore."""
    light = (satellite / 255.0).astype(np.float32) ** 2.2
    wet = _on_pixels(np.array(survey(step)) <= 0.0, 0) > 0.5
    deep = np.median(light[ndimage.binary_erosion(wet, iterations=60)][::7], 0)
    return wet, DEEP + BED_SEEN * np.maximum(light - 1.1 * deep, 0.0)


def lights(satellite, step):
    """Lamps and windows of the towns at night, as single bright pixels. Towns are the grey and reddish spots on gentle ground near the sea or in the valleys."""
    colour = ndimage.uniform_filter(satellite.astype(np.float32), (3, 3, 0))
    light, leafy = colour.mean(-1), colour[..., 1] - 0.5 * (colour[..., 0] + colour[..., 2])
    height = np.array(survey(step))
    low, flat = _on_pixels(height), _on_pixels(np.hypot(*np.gradient(ndimage.gaussian_filter(height, 1.5), step)))
    built = ((light > 62) & (light < 215) & (leafy < 7.0) & (low > 0.5) & (low < 520.0) & (flat < 0.34)).astype(np.float32)
    dense = np.clip((ndimage.gaussian_filter(built, 260.0 * PIXELS / (CELLS * step)) - 0.22) * 2.2, 0.0, 1.0) * np.clip(ndimage.gaussian_filter(built, 1.0) * 1.3 + 0.25, 0.0, 1.0)
    chance = np.random.default_rng(int(step))
    return np.where(chance.random(dense.shape) < dense * LIT, 0.25 + 0.75 * chance.random(dense.shape) ** 2, 0.0)


def run(out=frame.IMPORT / "world/far"):
    out.mkdir(parents=True, exist_ok=True)
    made, curves, total = [], _matched(), 0
    for name, step, hole in (("Near", NEAR, (frame.X1, frame.Z1)), ("Wide", WIDE, (CELLS / 2 * NEAR, CELLS / 2 * NEAR))):
        mesh = ring(name, step, hole)
        total += mesh.triangles
        made.append(glb.write(out / f"SM_Far_{name}.glb", [mesh]))
        satellite = _satellite(step)
        wet, water = coast(satellite, step)
        colour = np.where(wet[..., None], water, np.stack([curves[satellite[..., c], c] for c in range(3)], -1))
        made.append(out / f"T_Far{name}_colour.jpg")
        Image.fromarray(np.round(np.clip(colour, 0.0, 1.0) ** (1 / 2.2) * 255.0).astype(np.uint8)).save(made[-1], quality=94, subsampling=0)
        made.append(out / f"T_Far{name}_lights.png")
        Image.fromarray(np.round(lights(satellite, step) * 255.0).astype(np.uint8)).save(made[-1])
    print(f"far: {total / 1e3:.0f} thousand triangles, {sum(p.stat().st_size for p in made) / 1e6:.0f} MB")
    return made
