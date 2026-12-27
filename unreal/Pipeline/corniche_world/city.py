"""Buildings: real outlines, heights from the laser survey, and walls with real openings wherever a driver can see them.

Three kinds, as on the Riviera: villas, town houses of the Belle Époque, and concrete blocks with long balconies. Walls seen from the road within NEAR metres are cut open and receive
windows, doors and shop fronts as instances of a few modules (modules.py); all the others stay flat and their openings are painted by the material, from UV1 = (bay, storey).

Vertex colours are the paint of the wall or the tile (sRGB); alpha is a number drawn once for each building.
"""
import concurrent.futures
import dataclasses
import multiprocessing

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

from . import frame, glb, layout, relief, sources, terrain
from .sweep import Builder, cross, unit

NEAR = 90.0
VILLA, TOWN, BLOCK = 0, 1, 2
RECESS = 0.24                # depth of the openings
SLOPE = 0.32                 # canal tiles do not hold on anything steeper
EAVES = 0.45

PAINT = {VILLA: ((0.93, 0.86, 0.72), (0.90, 0.75, 0.56), (0.94, 0.92, 0.86), (0.88, 0.70, 0.55), (0.92, 0.82, 0.62), (0.95, 0.93, 0.90), (0.86, 0.66, 0.50)),
         TOWN: ((0.93, 0.80, 0.58), (0.90, 0.68, 0.52), (0.94, 0.88, 0.74), (0.85, 0.60, 0.46), (0.95, 0.91, 0.82), (0.92, 0.74, 0.48), (0.88, 0.80, 0.70)),
         BLOCK: ((0.93, 0.92, 0.89), (0.90, 0.87, 0.80), (0.95, 0.95, 0.94), (0.86, 0.83, 0.77), (0.91, 0.85, 0.75))}
SHUTTERS = ((0.30, 0.42, 0.36), (0.42, 0.52, 0.50), (0.33, 0.44, 0.54), (0.62, 0.66, 0.64), (0.46, 0.35, 0.26), (0.72, 0.70, 0.64), (0.25, 0.36, 0.30))


@dataclasses.dataclass
class House:
    index: int
    outline: np.ndarray      # [n, 2] x, z; walls face outwards when it is followed
    kind: int
    base: float              # lowest ground at its foot
    eave: float              # top of the walls
    pitched: bool
    roof: np.ndarray         # colour of the roof seen from the air
    ground: float            # height of the ground floor
    storey: float            # height of the others
    storeys: int
    bay: float               # distance between two rows of windows
    paint: np.ndarray
    shutter: np.ndarray
    chance: np.random.Generator


def _area(outline):
    x, z = outline.T
    return 0.5 * float(np.dot(x, np.roll(z, -1)) - np.dot(z, np.roll(x, -1)))


def _clean(outline):
    """Without double points and corners that are none; turned so that the outside is on the left when it is followed from above (x east, z south)."""
    points = [outline[0]]
    for p in outline[1:]:
        if np.hypot(*(p - points[-1])) > 0.25:
            points.append(p)
    if len(points) > 1 and np.hypot(*(points[0] - points[-1])) < 0.25:
        points.pop()
    kept = []
    for k, p in enumerate(points):
        a, b = p - points[k - 1], points[(k + 1) % len(points)] - p
        if abs(a[0] * b[1] - a[1] * b[0]) > 0.02 * np.hypot(*a) * np.hypot(*b) or a @ b < 0:
            kept.append(p)
    kept = np.array(kept if len(kept) >= 3 else points)
    return kept if len(kept) < 3 or _area(kept) > 0 else kept[::-1]


def houses():
    """All buildings, with what the survey says of their heights."""
    surface, ground = relief.surface(), relief.ground()
    out = []
    for building in sources.buildings():
        outline = _clean(building["outline"])
        if len(outline) < 3 or _area(outline) < 12.0:
            continue
        chance = np.random.default_rng(building["id"])
        low = np.floor(outline.min(0)).astype(int)
        size = np.ceil(outline.max(0)).astype(int) + 1 - low
        mask = Image.new("1", (int(size[0]) * 2, int(size[1]) * 2))
        ImageDraw.Draw(mask).polygon([tuple(float(v) for v in (p - low) * 2) for p in outline], fill=1)
        j, i = np.where(np.array(mask)[1::2, 1::2])
        x, z = low[0] + i + 0.5, low[1] + j + 0.5
        along = np.concatenate([outline, 0.5 * (outline + np.roll(outline, -1, 0))])
        foot = relief.at(ground, along[:, 0], along[:, 1])
        base = float(foot.min())
        pitched, eave = building["pitched"], building["top"]
        if len(i) >= 6:
            seen = relief.at(surface, x, z, 1.0)
            middle = float(np.median(seen))
            if middle - base > 2.4:
                edge = _inside_distance(outline, np.stack([x, z], 1))
                inner = edge > 1.0
                if inner.sum() >= 6 and building["kind"] != BLOCK and np.ptp(np.minimum(edge[inner], 6.0)) > 0.5:
                    # A tiled roof climbs from the eaves to the ridge; a terrace does not.
                    rise, start = np.polyfit(np.minimum(edge[inner], 6.0), seen[inner], 1)
                    tiled = building["roof"][0] > 1.18 * building["roof"][2]
                    pitched = 0.12 < rise < 0.7 and (tiled or building["pitched"]) or (building["pitched"] and tiled and middle - base < 13.0)
                    middle = float(np.clip(start, middle - 2.5, middle)) if pitched else middle
                eave = middle if abs(middle - building["top"]) < 9.0 else building["top"]
        height = eave - base
        if height < 2.2:
            continue
        kind = building["kind"]
        if kind == VILLA and (height > 14.0 or (_area(outline) > 420.0 and height > 8.5)):
            kind = BLOCK
        if kind == BLOCK:
            pitched = False
        first, other, bay = {VILLA: (2.9, 2.9, 3.6), TOWN: (3.9, 3.4, 2.9), BLOCK: (3.4, 2.95, 3.9)}[kind]
        storeys = max(1, 1 + int(round((height - first - 0.3) / other)))
        scale = height / (first + (storeys - 1) * other + 0.35)
        paints = PAINT[kind]
        paint = np.array(paints[chance.integers(len(paints))]) * chance.uniform(0.94, 1.03) + chance.normal(0, 0.008, 3)
        out.append(House(building["id"], outline, kind, base, eave, pitched, np.clip(building["roof"], 0.05, 1.0), first * scale, other * scale, storeys, bay * chance.uniform(0.92, 1.12),
                         np.clip(paint, 0, 1), np.array(SHUTTERS[chance.integers(len(SHUTTERS))]), chance))
    return out


def _inside_distance(outline, points):
    """Distance from points to the outline."""
    a, b = outline, np.roll(outline, -1, 0)
    d = b - a
    t = np.clip(((points[:, None] - a) * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-9), 0, 1)
    return np.linalg.norm(points[:, None] - (a + t[..., None] * d), axis=-1).min(1)


def _tops(all_houses):
    """Height of the top of the building at each metre of the map, -1000 where there is none."""
    picture = Image.new("I", (int(frame.X1 - frame.X0) + 1, int(frame.Z1 - frame.Z0) + 1), 0)
    draw = ImageDraw.Draw(picture)
    for k, house in enumerate(all_houses):
        draw.polygon([(float(x - frame.X0), float(z - frame.Z0)) for x, z in house.outline], fill=k + 1)
    number = np.array(picture)
    return np.concatenate([[-1000.0], [house.eave for house in all_houses]]).astype(np.float32)[number]


class Eyes:
    """Whether somebody on the road can see a wall."""

    def __init__(self, tops):
        road = layout.get()
        self.tops = tops
        every = np.arange(0, road.count, 8)
        every = every[~road.tunnel[every]]
        self.points = np.stack([road.x[every], road.z[every]], 1)
        self.height = road.y[every] + 1.3
        self.tree = cKDTree(self.points)

    def distance(self, point):
        return float(self.tree.query(point)[0])

    def see(self, middle, normal, top):
        near = np.array(self.tree.query_ball_point(middle, NEAR + 60.0), int)
        if not len(near):
            return False
        near = near[((self.points[near] - middle) @ normal) > 1.0]
        if not len(near):
            return False
        near = near[np.linspace(0, len(near) - 1, min(14, len(near))).astype(int)]
        t = np.linspace(0.02, 0.98, 40)
        x = middle[0] + (self.points[near, 0] - middle[0])[:, None] * t
        z = middle[1] + (self.points[near, 1] - middle[1])[:, None] * t
        sight = top + (self.height[near] - top)[:, None] * t
        blocked = self.tops[(z - frame.Z0 + 0.5).astype(int), (x - frame.X0 + 0.5).astype(int)] > sight
        return bool((~blocked.any(1)).any())


def triangulate(outline):
    """Triangles of a simple polygon given in positive order (ear clipping)."""
    points, left, out = [tuple(p) for p in outline], list(range(len(outline))), []
    turn = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    guard = 0
    while len(left) > 3 and guard < 4000:
        for k in range(len(left)):
            guard += 1
            i, j, l = left[k - 1], left[k], left[(k + 1) % len(left)]
            a, b, c = points[i], points[j], points[l]
            if turn(a, b, c) <= 1e-9:
                continue
            if any(turn(a, b, points[m]) >= -1e-9 and turn(b, c, points[m]) >= -1e-9 and turn(c, a, points[m]) >= -1e-9 for m in left if m not in (i, j, l)):
                continue
            out.append((i, j, l))
            left.pop(k)
            break
        else:
            break
    if len(left) == 3:
        out.append(tuple(left))
    return np.array(out, int).reshape(-1, 3)


class Instances:
    """Placements of modules: position, rotation about the vertical, colour and a random number."""

    def __init__(self):
        self.rows = {}

    def add(self, module, position, normal, colour, chance, scale=(1.0, 1.0, 1.0)):
        half = 0.5 * np.arctan2(normal[0], normal[1])                                             # turns the front of the module, +z, towards the normal
        self.rows.setdefault(module, []).append((*position, 0.0, np.sin(half), 0.0, np.cos(half), *scale, *colour, chance.random()))

    def write(self, folder, group):
        """One file for each module: rows of 14 numbers, position, rotation, scale, colour and the random number."""
        folder.mkdir(parents=True, exist_ok=True)
        paths = [folder / f"{group}_{module}.bin" for module in self.rows]
        for path, rows in zip(paths, self.rows.values()):
            np.array(rows, "<f4").tofile(path)
        return paths

    def count(self):
        return sum(len(rows) for rows in self.rows.values())


def _openings(house, storey, street, chance):
    """What stands in each bay of a storey: module, width, height, height of the sill."""
    if house.kind == BLOCK:
        if storey == 0:
            return ("shop", 3.0, 2.75, 0.10) if street else ("sliding", 2.4, 2.2, 0.12)
        return "sliding", 2.4, 2.2, 0.08
    if house.kind == TOWN:
        if storey == 0:
            return ("shop", 2.35, 2.85, 0.10) if street else ("french", 1.15, 2.3, 0.12)
        return ("french", 1.15, 2.3, 0.10) if storey < house.storeys - 1 or house.storeys < 4 else ("window", 1.05, 1.45, 0.85)
    if storey == 0:
        return "french", 1.15, 2.1, 0.12
    return "window", 1.05, 1.35, 0.90


def _wall(builder, pieces, house, a, b, normal, detailed, covered, street, tops, ground, foot=-0.6):
    """One wall between two corners of the outline, from `foot` over its base to the eaves."""
    length = float(np.hypot(*(b - a)))
    along = (b - a) / length
    chance, top, base = house.chance, house.eave, house.base
    colour = np.append(house.paint, (house.index * 0.6180339) % 1.0)
    margin = 0.55
    bays = int((length - 2 * margin) / house.bay) if not covered else 0
    if length > 2.6 and bays == 0 and not covered:
        bays = 1
    at = lambda u, v, out=0.0: np.array([a[0] + along[0] * u + normal[0] * out, base + v, a[1] + along[1] * u + normal[1] * out])
    n3 = np.array([normal[0], 0.0, normal[1]])
    height = top - base
    floors = [0.0] + [house.ground + k * house.storey for k in range(house.storeys - 1)]

    if not detailed or bays == 0:
        storey_of = lambda v: 0.0 + (v / house.ground if v < house.ground else 1.0 + (v - house.ground) / house.storey)
        levels = [foot, *[f for f in floors[1:2] if f > foot + 0.01], height]
        for low, high in zip(levels, levels[1:]):
            corners = np.array([at(0, low), at(length, low), at(length, high), at(0, high)])
            uv1 = [[u, storey_of(v - (1e-6 if v == high else 0))] for u, v in ((0, low), (bays, low), (bays, high), (0, high))]
            builder.add("Facade", corners, np.repeat(n3[None], 4, 0), [np.array([[0, low], [length, low], [length, high], [0, high]]), np.array(uv1)], [[0, 1, 2], [0, 2, 3]], np.append(house.paint, 0.25 * house.kind + 0.2 * colour[3]))
        return

    pitch = (length - 2 * margin) / bays
    centre = margin + pitch * (np.arange(bays) + 0.5)
    spec = [_openings(house, k, street, chance) for k in range(house.storeys)]
    wide = np.array([min(s[1], pitch - 0.35) for s in spec])
    # Ground and neighbours in front of each bay: no window behind earth or against a wall.
    earth = np.max([relief.at(ground, a[0] + along[0] * (centre + d) + normal[0] * 0.4, a[1] + along[1] * (centre + d) + normal[1] * 0.4) for d in (-0.6, 0.0, 0.6)], 0) - base
    front = np.round(np.stack([a[0] + along[0] * centre + normal[0] * 1.6 - frame.X0, a[1] + along[1] * centre + normal[1] * 1.6 - frame.Z0])).astype(int)
    wall_ahead = tops[front[1], front[0]] - base
    door = int(chance.integers(bays)) if house.kind != BLOCK else -1

    verticals = np.unique(np.concatenate([[foot, height], *[(f + s[3], f + s[3] + s[2]) for f, s in zip(floors, spec)]]))
    for k, (floor, (module, _, tall, sill)) in enumerate(zip(floors, spec)):
        tall = min(tall, (floors[k + 1] if k + 1 < len(floors) else height) - floor - sill - 0.25)
        low, high = floor + sill, floor + sill + tall
        band = (foot if k == 0 else floor, floors[k + 1] if k + 1 < len(floors) else height)
        opening = (earth < low + 0.15) & (wall_ahead < low + 0.5) & (tall > 0.8)
        # One wall panel under, beside and over each opening; the whole height of the storey where there is none.
        edges = [0.0]
        for m in range(bays):
            left, right = centre[m] - 0.5 * wide[k], centre[m] + 0.5 * wide[k]
            if not opening[m]:
                continue
            kind = module
            leaf = wide[k]
            if k == 0 and m == door and not street:
                kind = "door"
            _panel(builder, at, n3, edges[-1], left, band[0], band[1], colour)
            _panel(builder, at, n3, left, right, band[0], low, colour)
            _panel(builder, at, n3, left, right, high, band[1], colour)
            _reveal(builder, at, along, n3, left, right, low, high, colour)
            # From far away, where the windows are not drawn any more, the openings must not show the inside of an empty shell.
            builder.quad("Opening", [at(left, low, -RECESS - 0.02), at(right, low, -RECESS - 0.02), at(right, high, -RECESS - 0.02), at(left, high, -RECESS - 0.02)])
            edges.append(right)
            scale = (leaf / _WIDTH[kind], tall / _HEIGHT[kind], 1.0)
            tint = house.shutter if kind in ("window", "french", "door") else np.array([0.82, 0.82, 0.80])
            variant = kind if kind not in ("window", "french") or chance.random() > 0.22 else kind + "_shut"
            pieces.add(variant, at(centre[m], low, -RECESS), normal, tint, chance, scale)
            if house.kind == TOWN and module == "french" and k > 0:
                pieces.add("balcony", at(centre[m], floor + sill - 0.02), normal, (0.16, 0.17, 0.18), chance)
        _panel(builder, at, n3, edges[-1], length, band[0], band[1], colour)
        if house.kind == BLOCK and k > 0 and opening.any() and length > 5.0:
            _terrace(builder, pieces, at, along, normal, length, floor, colour, chance)


_WIDTH = {"window": 1.05, "french": 1.15, "sliding": 2.4, "shop": 3.0, "door": 1.15}
_HEIGHT = {"window": 1.35, "french": 2.1, "sliding": 2.2, "shop": 2.75, "door": 2.1}


def _panel(builder, at, normal, u0, u1, v0, v1, colour):
    if u1 - u0 < 1e-4 or v1 - v0 < 1e-4:
        return
    builder.add("Plaster", np.array([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]), np.repeat(normal[None], 4, 0), [np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])], [[0, 1, 2], [0, 2, 3]], colour)


def _reveal(builder, at, along, normal, left, right, low, high, colour):
    """The four sides of an opening."""
    side = np.array([along[0], 0.0, along[1]])
    for corners, facing, material in ((((left, low, 0), (left, high, 0), (left, high, -RECESS), (left, low, -RECESS)), side, "Plaster"), (((right, low, -RECESS), (right, high, -RECESS), (right, high, 0), (right, low, 0)), -side, "Plaster"),
                                      (((left, high, 0), (right, high, 0), (right, high, -RECESS), (left, high, -RECESS)), np.array([0, -1.0, 0]), "Plaster"),
                                      (((left, low, -RECESS), (right, low, -RECESS), (right, low, 0.04), (left, low, 0.04)), np.array([0, 1.0, 0]), "Trim")):
        points = np.array([at(*c) for c in corners])
        faces = np.array([[0, 1, 2], [0, 2, 3]])
        if cross(points[1] - points[0], points[2] - points[0]) @ facing < 0:
            faces = faces[:, ::-1]
        builder.add(material, points, np.repeat(np.asarray(facing, float)[None], 4, 0), [np.array([[c[2], c[1]] if abs(facing[1]) < 0.5 else [c[0], c[2]] for c in corners])], faces, colour if material == "Plaster" else np.array([0.80, 0.77, 0.70, colour[3]]))


def _beam(builder, material, at, u0, u1, v0, v1, d0, d1, colour, ends=True):
    """Box along a wall: from u0 to u1, v0 to v1 in height, d0 to d1 outwards."""
    p = {(i, j, k): at((u0, u1)[i], (v0, v1)[j], (d0, d1)[k]) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    faces = [((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)), ((0, 1, 1), (1, 1, 1), (1, 1, 0), (0, 1, 0)), ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1))]
    if ends:
        faces += [((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)), ((1, 0, 1), (1, 0, 0), (1, 1, 0), (1, 1, 1))]
    for f in faces:
        corners = np.array([p[c] for c in f])
        w, h = np.linalg.norm(corners[1] - corners[0]), np.linalg.norm(corners[3] - corners[0])
        builder.quad(material, corners, [[0, 0], [w, 0], [w, h], [0, h]], np.broadcast_to(colour, (4, 4)))


def _terrace(builder, pieces, at, along, normal, length, floor, colour, chance):
    """Balcony along the whole wall, as concrete blocks have them."""
    depth = 1.45
    white = np.array([0.90, 0.89, 0.86, colour[3]])
    _beam(builder, "Trim", at, 0.05, length - 0.05, floor - 0.18, floor + 0.02, -0.05, depth, white)
    for low, high, d in ((0.98, 1.03, depth - 0.07), (0.10, 0.14, depth - 0.06)):
        _beam(builder, "Railing", at, 0.08, length - 0.08, floor + low, floor + high, d, d + 0.05, np.array([0.78, 0.78, 0.76, colour[3]]))
    count = max(1, int(round((length - 0.16) / 1.0)))
    for k in range(count):
        pieces.add("bars", at(0.08 + (k + 0.5) * (length - 0.16) / count, floor + 0.12, depth - 0.045), normal, (0.78, 0.78, 0.76), chance, ((length - 0.16) / count, 1.0, 1.0))


def _spans(length):
    """First and last line of all the intervals between at most 15 lines."""
    lines = np.unique(np.linspace(0, length, min(length, 14) + 1).astype(int))
    first, last = np.triu_indices(len(lines), 1)
    return lines[first], lines[last]


def _rectangles(outline):
    """Covers an outline with a few rectangles along its main direction: [(centre, axis, length, width)], for roofs with ridges."""
    edges = np.roll(outline, -1, 0) - outline
    longest = edges[np.argmax(np.hypot(*edges.T))]
    axis = longest / np.hypot(*longest)
    turn = np.array([[axis[0], axis[1]], [-axis[1], axis[0]]])
    local = outline @ turn.T
    low, size = local.min(0), np.ptp(local, axis=0)
    cell = max(0.5, float(size.max()) / 60.0)
    shape = np.maximum(np.round(size / cell).astype(int), 1)
    picture = Image.new("1", (int(shape[0]) * 2, int(shape[1]) * 2))
    ImageDraw.Draw(picture).polygon([tuple(float(v) for v in (p - low) / size * shape * 2) for p in local], fill=1)
    inside = np.array(picture)[1::2, 1::2]
    total, out = inside.sum(), []
    free = inside.copy()
    (row0, row1), (column0, column1) = _spans(inside.shape[0]), _spans(inside.shape[1])

    def count(cells):
        """How many cells each rectangle holds: all pairs of rows with all pairs of columns."""
        table = np.pad(np.cumsum(np.cumsum(cells, 0), 1), ((1, 0), (1, 0)))
        return table[np.ix_(row1, column1)] - table[np.ix_(row0, column1)] - table[np.ix_(row1, column0)] + table[np.ix_(row0, column0)]

    full = count(inside) >= 0.93 * np.outer(row1 - row0, column1 - column0)
    while free.sum() > 0.08 * total and len(out) < 4:
        # The rectangle of the outline that covers the most of what is left.
        gain = np.where(full, count(free), 0)
        row, column = divmod(int(np.argmax(gain)), len(column0))
        if gain[row, column] < 0.06 * total or gain[row, column] == 0:
            break
        r0, r1, c0, c1 = row0[row], row1[row], column0[column], column1[column]
        free[r0:r1, c0:c1] = False
        lo, hi = low + np.array([c0, r0]) / shape * size, low + np.array([c1, r1]) / shape * size
        out.append((0.5 * (lo + hi) @ turn, axis, float(hi[0] - lo[0]), float(hi[1] - lo[1])))
    return out, free.sum() / max(total, 1)


def _overhang(corners, level, line, road):
    """How far the eaves of a rectangle [centre, axis, side, half length, half width] reach out: less, or not even to the wall, where they would hang over the cars."""
    centre, axis, side, long, wide = corners
    share = np.linspace(-1.0, 1.0, 25)
    for reach in (EAVES, 0.25, 0.05, -0.2, -0.5):
        l, w = long + reach, wide + reach
        rim = np.concatenate([centre + np.outer(share * l, axis) + end * w * side for end in (-1, 1)] + [centre + np.outer(share * w, side) + end * l * axis for end in (-1, 1)])
        away, station = line.query(rim)
        if not ((away < road.half[station] + 0.15) & (level < road.y[station] + 4.5) & (level > road.y[station] - 0.5)).any():
            break
    return reach


def _roof(builder, pieces, house, near, line, road):
    outline, top = house.outline, house.eave
    tag = (house.index * 0.6180339) % 1.0
    faces = triangulate(outline)
    flat = lambda level: np.stack([outline[:, 0], np.full(len(outline), level), outline[:, 1]], 1)
    up = np.repeat([[0.0, 1.0, 0.0]], len(outline), 0)
    if house.pitched:
        rectangles, missing = _rectangles(outline)
        tile = np.clip(np.array([0.72, 0.44, 0.31]) * 0.5 + house.roof * 0.5, 0, 1)
        colour = np.append(tile, tag)
        if missing > 0.02 or not rectangles:
            builder.add("RoofFlat", flat(top - 0.02), up, [outline * 0.5], faces[:, ::-1], np.append(house.roof, tag))
        for centre, axis, long, wide in rectangles:
            if wide > long:
                axis, long, wide = np.array([-axis[1], axis[0]]), wide, long
            side = np.array([-axis[1], axis[0]])
            overhang = _overhang((centre, axis, side, 0.5 * long, 0.5 * wide), top, line, road) if near else EAVES
            l, w = 0.5 * long + overhang, 0.5 * wide + overhang
            low, rise = top - 0.10, SLOPE * w
            hip = min(w, 0.8 * l)
            p = lambda u, v, h: np.array([centre[0] + axis[0] * u + side[0] * v, h, centre[1] + axis[1] * u + side[1] * v])
            eaves = [p(-l, -w, low), p(l, -w, low), p(l, w, low), p(-l, w, low)]
            ridge = [p(-l + hip, 0, low + rise), p(l - hip, 0, low + rise)]
            for corners in ([eaves[0], eaves[1], ridge[1], ridge[0]], [eaves[2], eaves[3], ridge[0], ridge[1]], [eaves[1], eaves[2], ridge[1]], [eaves[3], eaves[0], ridge[0]]):
                corners = np.array(corners)
                normal = cross(corners[1] - corners[0], corners[2] - corners[0])
                order = np.arange(len(corners)) if normal[1] > 0 else np.arange(len(corners))[::-1]
                corners = corners[order]
                normal = unit(cross(corners[1] - corners[0], corners[2] - corners[0]))
                flow = unit(np.array([normal[0], 0.0, normal[2]]))                                 # tiles run down the slope
                across = np.array([-flow[2], 0.0, flow[0]])
                uv = np.stack([corners @ across, -(corners - corners[0]) @ unit(cross(across, normal))], 1)
                builder.add("RoofTile", corners, np.repeat(normal[None], len(corners), 0), [uv], [[0, k, k + 1] for k in range(1, len(corners) - 1)], np.broadcast_to(colour, (len(corners), 4)))
            # Underside of the eaves and their edge.
            under = np.array([e - [0, 0.14, 0] for e in eaves])
            for k in range(4):
                a, b, c, d = eaves[k], eaves[(k + 1) % 4], under[(k + 1) % 4], under[k]
                quad = np.array([d, c, b, a])
                middle = 0.5 * (a + b) - np.array([centre[0], low, centre[1]])
                if cross(quad[1] - quad[0], quad[2] - quad[0]) @ middle < 0:
                    quad = quad[::-1]
                builder.quad("Trim", quad, None, np.array([0.80, 0.70, 0.60, tag]))
            quad = under if cross(under[1] - under[0], under[2] - under[0])[1] < 0 else under[::-1]
            builder.quad("Trim", quad, None, np.array([0.85, 0.80, 0.72, tag]))
        if near and house.chance.random() < 0.7:
            centre, axis, long, wide = rectangles[0] if rectangles else (outline.mean(0), np.array([1.0, 0.0]), 4.0, 4.0)
            spot = centre + axis * (house.chance.uniform(-0.25, 0.25) * long)
            pieces.add("chimney", (spot[0], top + 0.25 * SLOPE * min(long, wide), spot[1]), axis, tuple(house.paint), house.chance)
        return
    # Terrace behind a low wall.
    rim = 0.55 if near else 0.0
    builder.add("RoofFlat", flat(top - rim), up, [outline * 0.5], faces[:, ::-1], np.append(0.55 * house.roof + 0.45 * np.array([0.72, 0.70, 0.66]), tag))
    if not near:
        return
    centre = outline.mean(0)
    for a, b in zip(outline, np.roll(outline, -1, 0)):
        length = np.hypot(*(b - a))
        along = (b - a) / length
        normal = np.array([along[1], -along[0]])
        at = lambda u, v, d: np.array([a[0] + along[0] * u + normal[0] * d, top + v, a[1] + along[1] * u + normal[1] * d])
        cap = np.array([0.86, 0.83, 0.77, tag])
        out = 0.10 if house.kind != TOWN else 0.32
        _beam(builder, "Trim", at, -out, length + out, -0.10 if house.kind != TOWN else -0.34, 0.03, -0.22, out, cap)
        inner = np.array([at(length, -rim, -0.22), at(0, -rim, -0.22), at(0, 0.0, -0.22), at(length, 0.0, -0.22)])
        builder.quad("Plaster", inner, None, np.broadcast_to(np.append(house.paint, tag), (4, 4)))
    area = _area(outline)
    for _ in range(int(min(5, area / 90.0))):
        weights = house.chance.dirichlet(np.ones(len(outline)))
        spot = 0.55 * centre + 0.45 * (weights @ outline)
        turn = house.chance.uniform(0, 2 * np.pi)
        pieces.add("cooler", (spot[0], top - rim, spot[1]), (np.sin(turn), np.cos(turn)), (0.86, 0.86, 0.84), house.chance)
    if area > 160.0:
        pieces.add("stairhead", (centre[0], top - rim, centre[1]), unit(outline[1] - outline[0]), tuple(house.paint), house.chance)


def _lifted(house, a, b, line, road):
    """Cuts a wall where it passes over a tunnel, whose vault carries it there: [(start, end, height of its foot over the base or None)]."""
    count = int(np.hypot(*(b - a)) / 0.5) + 2
    share = np.linspace(0.0, 1.0, count)
    away, station = line.query(a + np.outer(share, b - a))
    vault = road.y[station] + layout.TUBE + 0.62 - house.base
    over = road.tunnel[station] & (away < road.sides[0].edge[station] + 0.7) & (vault > 0.0)
    if not over.any():
        return [(0.0, 1.0, None)]
    cuts = np.concatenate([[0], np.where(over[1:] != over[:-1])[0] + 1, [count]])
    ends = np.append(share, 1.0)
    return [(ends[i], ends[j], float(vault[i:j].max()) if over[i] else None) for i, j in zip(cuts, cuts[1:]) if ends[j] - ends[i] > 1e-6]


def _name(tile):
    return f"SM_City_{tile[0]:02d}_{tile[1]:02d}"


def _block(work):
    """Builds some tiles: {tile: its houses}. Runs in a process of its own."""
    tiles, folder = work
    tops, ground, road = np.load(frame.CACHE / "tops.npy", mmap_mode="r"), relief.ground(), layout.get()
    eyes, line = Eyes(tops), cKDTree(np.stack([road.x, road.z], 1))
    pieces, triangles, cut = Instances(), 0, 0
    for tile, inhabitants in tiles.items():
        x0, z0 = terrain.corner(tile)
        builder, touch = Builder((x0, 0.0, z0), uvs=2), Builder((x0, 0.0, z0), uvs=1)
        for house in inhabitants:
            near = eyes.distance(house.outline.mean(0)) < NEAR + 25.0
            for p, q in zip(house.outline, np.roll(house.outline, -1, 0)):
                length = np.hypot(*(q - p))
                along = (q - p) / length
                normal = np.array([along[1], -along[0]])
                middle = 0.5 * (p + q)
                ahead = middle + 0.9 * normal
                covered = tops[int(round(ahead[1] - frame.Z0)), int(round(ahead[0] - frame.X0))] > house.eave - 0.8
                away, station = line.query(middle)
                detailed = near and not covered and length > 1.2 and away < NEAR and eyes.see(middle + 0.7 * normal, normal, house.eave)
                street = detailed and away < road.half[station] + 9.0 and road.town[station] > 0.6 and house.kind != VILLA
                cut += detailed
                # Seen from outside, the wall runs from its right-hand corner to the left one: it is drawn the other way.
                for u0, u1, lift in _lifted(house, q, p, line, road):
                    _wall(builder, pieces, house, q + (p - q) * u0, q + (p - q) * u1, normal, detailed and lift is None, covered, street, tops, ground, **({} if lift is None else {"foot": lift}))
                if away < 45.0:
                    touch.quad("Concrete", [(q[0], house.base - 1.0, q[1]), (p[0], house.base - 1.0, p[1]), (p[0], house.base + 4.0, p[1]), (q[0], house.base + 4.0, q[1])])
            _roof(builder, pieces, house, near, line, road)
        name = _name(tile)
        meshes = [m for m in (builder.mesh(name), touch.mesh(name.replace("SM_", "COL_"))) if m]
        glb.write(folder / f"{name}.glb", meshes)
        triangles += meshes[0].triangles
    return pieces, triangles, cut


def run(out=frame.IMPORT / "world"):
    everything = houses()
    np.save(frame.CACHE / "tops.npy", _tops(everything))
    relief.ground()
    tiles = {}
    for house in everything:
        x, z = house.outline.mean(0)
        tiles.setdefault((int((x - frame.X0) // frame.TILE), int((z - frame.Z0) // frame.TILE)), []).append(house)
    folder = out / "city"
    folder.mkdir(parents=True, exist_ok=True)
    order = sorted(tiles, key=lambda tile: -len(tiles[tile]))
    pieces, triangles, cut = Instances(), 0, 0
    # Processes that start from nothing, the only kind Windows has: the same everywhere, so that what works on one system works on the other.
    with concurrent.futures.ProcessPoolExecutor(4, multiprocessing.get_context("spawn")) as pool:
        for some, count, open_walls in pool.map(_block, [({tile: tiles[tile] for tile in order[k::12]}, folder) for k in range(12)]):
            triangles, cut = triangles + count, cut + open_walls
            for module, rows in some.rows.items():
                pieces.rows.setdefault(module, []).extend(rows)
    print(f"city: {len(everything)} buildings in {len(tiles)} tiles, {triangles / 1e6:.2f} million triangles, {cut} walls cut open, {pieces.count()} windows and other pieces: "
          + ", ".join(f"{name} {len(rows)}" for name, rows in sorted(pieces.rows.items())))
    return [folder / f"{_name(tile)}.glb" for tile in tiles] + pieces.write(out / "instances", "city")
