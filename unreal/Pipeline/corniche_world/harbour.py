"""The harbours: edges of the quays, pontoons, and every boat that lay there on the day of the aerial photograph, where it lay and as long as it was."""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from . import canopy, frame, glb, ign, moorings, relief, sources
from .boats import SIZES
from .city import Instances
from .sweep import Builder, unit

PIXEL = 0.25                                    # metres of the photograph for the search
FACE, BACK = 0.8, 1.7                           # metres that the wall of a quay stands in front of the measured edge, and that its paving reaches behind it: they hide the steps of the terrain
FOOT = -1.5                                     # how deep walls and piles go


def beam(length):
    """How wide a boat of that length usually is, metres."""
    return 0.72 * np.asarray(length, float) ** 0.66


def _at(grid, x, z):
    """Values of a grid of one metre at some points."""
    return grid[np.clip(np.round(z - frame.Z0).astype(int), 0, grid.shape[0] - 1), np.clip(np.round(x - frame.X0).astype(int), 0, grid.shape[1] - 1)]


# ---- quays

def _walled(points):
    """The same line from corner to corner, with points every two metres that stay clear of the corners; None if it has no straight stretches, like rocks."""
    corners = [np.array(p) for p in _straight(points, 0.7)]
    k = 1
    while k < len(corners) - 1:
        # A stretch shorter than the wall is thick is a corner cut off.
        if min(np.hypot(*(corners[k] - corners[k - 1])), np.hypot(*(corners[k + 1] - corners[k]))) < 2.2:
            corners.pop(k)
        else:
            k += 1
    corners = np.array(corners)
    steps = np.hypot(*np.diff(corners, axis=0).T)
    if steps[steps > 9.0].sum() < 0.6 * steps.sum() or steps.sum() < 12.0:
        return None
    out = [corners[:1]]
    for a, b, size in zip(corners, corners[1:], steps):
        inner = np.linspace(2.1, size - 2.1, max(2, int(np.ceil((size - 4.2) / 2.0)) + 1)) if size > 6.5 else np.array([0.5 * size]) if size > 4.4 else np.zeros(0)
        out += [a + (b - a) * (inner / size)[:, None], b[None]]
    return np.concatenate(out)


def quays():
    """The built edges of the water: lists of points [n, 2], the sea on their left or right as `sign` says: [(points, sign)]. Beaches, rocks and cliffs are left to the terrain."""
    wet = np.asarray(relief.water())
    ground = np.asarray(relief.ground())
    to_land, to_water = ndimage.distance_transform_edt(wet), ndimage.distance_transform_edt(~wet)
    out = []
    for line in [*sources.quays(), *(np.array(points, float) for points in moorings.QUAYS)]:
        # Points every two metres at most, corners kept.
        points = [line[:1]]
        for a, b in zip(line, line[1:]):
            count = max(1, int(np.ceil(np.hypot(*(b - a)) / 2.0)))
            points.append(a + (b - a) * (np.arange(1, count + 1) / count)[:, None])
        points = np.concatenate(points)
        points = points[np.concatenate([[True], np.hypot(*np.diff(points, axis=0).T) > 0.05])]
        along = unit(np.gradient(points, axis=0))
        side = np.stack([along[:, 1], -along[:, 0]], 1)
        left, right = (_at(to_land, *(points + s * 3.0 * side).T) for s in (1, -1))
        sign = np.where(np.median(left - right) > 0, 1.0, -1.0)                                       # towards the water
        edge = np.maximum(_at(to_land, *points.T), _at(to_water, *points.T)) < 2.6
        inland = [relief.at(ground, *(points - sign * d * side).T) for d in (1.8, 3.0, 5.0)]
        flat = (np.min(inland, 0) > 0.35) & (np.max(inland, 0) < 4.4) & (np.ptp(inland, axis=0) < 0.55)
        # A quay is built for longer than a car, and a gap shorter than a pontoon is wide belongs to it.
        built = ndimage.binary_opening(ndimage.binary_closing(edge & flat, iterations=5), iterations=4)
        parts, count = ndimage.label(built)
        out += [(wall, float(sign)) for k in range(1, count + 1) if (wall := _walled(points[parts == k])) is not None]
    return out


# ---- boats

def _judge(j, i, pixel):
    """Best rectangle around some pixels: centre, long axis, length, width, how full it is, and where the pixels lie along it."""
    p = np.stack([i, j], 1) * pixel
    centre = p.mean(0)
    q = p - centre
    _, axes = np.linalg.eigh(q.T @ q / len(q))
    a, b = axes[:, 1], axes[:, 0]
    u, v = q @ a, q @ b
    low, high = u.min(), u.max()
    left, right = np.percentile(v, [1, 99])
    length, width = high - low + pixel, right - left + pixel
    return centre + a * (low + high) / 2 + b * (left + right) / 2, a, length, width, len(j) * pixel ** 2 / (length * width), u, (low, high)


def _single(light, mask, base, pixel=PIXEL, shortest=4.5):
    """Boats that stand out on their own, or do so once the light has to be stronger: rows x, z, length, width, direction of the bow (x, z), from the corner of the picture."""
    good = []

    def look(part, corner, grown, level):
        labels, _ = ndimage.label(part)
        for k, box in enumerate(ndimage.find_objects(labels), 1):
            here = labels[box] == k
            if here.sum() < max(3.0 / pixel ** 2, 6):
                continue
            top, left = corner[0] + box[0].start, corner[1] + box[1].start
            j, i = np.where(here)
            centre, a, length, width, full, u, (low, high) = _judge(j + top, i + left, pixel)
            length, width = length + 2 * grown, width + 2 * grown
            if length >= shortest and full > 0.60 and 0.62 < width / beam(length) < 1.45:
                blunt = np.sign((u < low + 0.2 * (high - low)).sum() - (u > high - 0.2 * (high - low)).sum()) or 1.0
                good.append((*centre, length, width, *(a * blunt)))
            elif level < 9:
                stronger = here & (light[top:top + here.shape[0], left:left + here.shape[1]] > base + 45.0 + 15.0 * (level + 1))
                if level % 2:
                    stronger = ndimage.binary_erosion(stronger)
                look(stronger, (top, left), grown + (pixel if level % 2 else 0.0), level + 1)

    if pixel < 0.5:
        look(ndimage.binary_erosion(mask), (0, 0), pixel, 0)
    else:
        look(mask, (0, 0), 0.0, 0)
    return np.array(good).reshape(-1, 6)


def _row(light, mask, base, a, b, half, sign):
    """Boats that lie side by side along a pontoon from a to b, `half` as wide, seen from its left or right: cut where the water between them shows, into pieces as wide as boats of their length are."""
    along = (b - a) / np.hypot(*(b - a))
    out = sign * np.array([along[1], -along[0]])
    s, d = np.meshgrid(np.arange(0.0, np.hypot(*(b - a)), PIXEL), np.arange(0.0, 45.0, PIXEL), indexing="ij")

    def seen(grid, lean):
        x, z = (a[k] + s * along[k] + (half + d) * out[k] + d * lean * along[k] for k in (0, 1))
        return ndimage.map_coordinates(grid, [z / PIXEL, x / PIXEL], order=1, mode="constant")

    strong = np.minimum(light, base + 130.0)
    leans = np.tan(np.radians(np.arange(-16, 17, 4)))
    lean = leans[int(np.argmax([np.std(seen(strong, lean)[:, 4:18].mean(1)) for lean in leans]))]
    there, bright = seen(mask.astype(np.float32), lean) > 0.5, seen(strong, lean)
    # How far out the boat goes: up to the first metre of water.
    gap = ndimage.uniform_filter1d(there.astype(float), 5, axis=1, origin=-2) < 0.1
    first = np.argmax(there[:, :10], 1)
    reach = np.where(there[:, :10].any(1), np.array([np.argmax(np.append(row[k:], True)) + k for row, k in zip(gap, first)]) * PIXEL, 0.0)
    profile = ndimage.gaussian_filter1d(bright[:, 3:20].mean(1), 0.8)
    active = ndimage.binary_closing(np.pad(reach > 2.8, 3), iterations=1)[3:-3]
    runs, boats = ndimage.find_objects(ndimage.label(active)[0]), []
    for run in runs:
        i0, i1 = run[0].start, run[0].stop
        n = i1 - i0
        if n * PIXEL < 1.4:
            continue
        p, r = profile[i0:i1], reach[i0:i1]
        low = ndimage.minimum_filter1d(p, 21)
        dark = np.clip((p - low) / np.maximum(ndimage.maximum_filter1d(p, 21) - low, 12.0), 0.0, 1.0)        # 0 where the water shows, 1 on a deck
        dark = np.concatenate([[0.0], 0.5 * (dark[1:] + dark[:-1]), [0.0]])
        best, back = np.full(n + 1, np.inf), np.zeros(n + 1, int)
        best[0] = 0.0
        for j in range(1, n + 1):
            for i in range(max(0, j - 52), j - 5 if j > 5 else 0):
                width, length = (j - i) * PIXEL, np.median(r[i:j]) + 0.4
                inner = dark[i + 1 + (j - i) // 5:j - (j - i) // 5]
                cost = best[i] + ((width / beam(max(length, 3.5)) - 1.05) / 0.22) ** 2 + 3.0 * (dark[i] + dark[j]) + 5.0 * max(0.0, 0.45 - (inner.min() if len(inner) else 1.0))
                if cost < best[j]:
                    best[j], back[j] = cost, i
        if not np.isfinite(best[n]):
            continue
        j = n
        while j > 0:
            i = back[j]
            length, width = float(np.percentile(r[i:j], 70)) + 0.4, (j - i) * PIXEL
            if width < 0.7 * beam(length):
                length = (width / (0.85 * 0.72)) ** (1.0 / 0.66)                 # glitter goes on where the boat ends
            middle = 0.5 * (i + j) * PIXEL + i0 * PIXEL
            way = unit(out + lean * along)
            centre = a + middle * along + half * out + way * 0.5 * length
            if length > 4.0 and 0.5 < width / beam(length) < 1.8:
                boats.append((*centre, length, min(width, 1.25 * beam(length)), *way))
            j = i
    return np.array(boats).reshape(-1, 6)


def _covers(boats, shape, grow=0.0):
    """Pixels that lie under some boats."""
    out = Image.new("1", (shape[1], shape[0]), 0)
    for x, z, length, width, ax, az in boats:
        a, b, c = np.array([ax, az]) * (0.5 * length + grow), np.array([-az, ax]) * (0.5 * width + grow), np.array([x, z])
        ImageDraw.Draw(out).polygon([tuple(p / PIXEL) for p in (c - a + b, c + 0.4 * a + b, c + a, c + 0.4 * a - b, c - a - b)], fill=1)
    return np.array(out)


def _straight(points, off=1.0):
    """The corners of a line: points that lie closer than `off` to the straight way between others are left out."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    along = unit(b - a) if np.hypot(*(b - a)) > 1e-6 else np.array([1.0, 0.0])
    away = np.abs((points - a) @ np.array([along[1], -along[0]])) if np.hypot(*(b - a)) > 1e-6 else np.hypot(*(points - a).T)
    k = int(np.argmax(away))
    return np.concatenate([_straight(points[:k + 1], off)[:-1], _straight(points[k:], off)]) if away[k] > off else np.stack([a, b])


def _alone(boats):
    """Without those that lie in a longer one."""
    kept = []
    for boat in boats[np.argsort(-boats[:, 2])]:
        spots = boat[:2] + np.array([-0.3, 0.0, 0.3])[:, None] * boat[2] * boat[4:6]
        for x, z, length, width, ax, az in (row[:6] for row in kept):
            d = spots - (x, z)
            if np.any((np.abs(d @ [ax, az]) < 0.5 * length) & (np.abs(d @ [-az, ax]) < 0.5 * width + 0.2 * boat[3])):
                break
        else:
            kept.append(boat)
    return np.array(kept).reshape(-1, boats.shape[1])


def search(name, edges=()):
    """The boats of one harbour: rows x, z, length, width, direction of the bow (x, z), and the mean colour of what is bright on board, 0 to 255."""
    x0, z0, x1, z1 = moorings.HARBOURS[name]
    columns, rows = int((x1 - x0) / PIXEL), int((z1 - z0) / PIXEL)
    photo = np.asarray(Image.open(ign.many([ign.picture(ign.PHOTO, x0, z0, columns, rows, PIXEL)])[0]).convert("RGB")).astype(np.float32)
    z, x = np.meshgrid(z0 + PIXEL * np.arange(rows), x0 + PIXEL * np.arange(columns), indexing="ij")
    wet = _at(np.asarray(relief.water()), x, z)
    sea = Image.new("1", (columns, rows), 0)
    for outline in moorings.OPEN:
        ImageDraw.Draw(sea).polygon([((px - x0) / PIXEL, (pz - z0) / PIXEL) for px, pz in outline], fill=1)
    decks = Image.new("1", (columns, rows), 0)
    lines = []
    for _, width, axis in moorings.PONTOONS:
        for outline in moorings.deck(width, axis, 0.4):
            ImageDraw.Draw(decks).polygon([((px - x0) / PIXEL, (pz - z0) / PIXEL) for px, pz in outline], fill=1)
        lines += [(np.array(a) - (x0, z0), np.array(b) - (x0, z0), 0.5 * width + 0.3) for a, b in zip(axis, axis[1:])]
    # Boats lie along the quays as well, on their side of the water only.
    for points, _ in edges:
        corners = _straight(points) - (x0, z0)
        lines += [(a, b, FACE) for a, b in zip(corners, corners[1:]) if np.hypot(*(b - a)) > 12.0 and np.all((0.5 * (a + b) > 0) & (0.5 * (a + b) < [x1 - x0, z1 - z0]))]
    decks = np.array(decks)
    light = ndimage.gaussian_filter(photo.mean(-1), 0.7)
    base = float(np.median(light[wet & ~decks]))
    bright = wet & ~decks & ~np.array(sea) & (light > base + 45.0)
    boats = _single(light, bright, base)
    rest = bright & ~_covers(boats, bright.shape, 0.4)
    for a, b, half in lines:
        for sign in (1.0, -1.0):
            more = _row(light, rest, base, a, b, half, sign)
            boats = np.concatenate([boats, more])
            rest &= ~_covers(more, bright.shape, 0.4)
    boats = _alone(boats)
    # The bow points away from what the boat is tied to.
    solid = ndimage.distance_transform_edt(wet & ~decks) * PIXEL
    ends = [solid[np.clip(((boats[:, 1] + s * 0.5 * boats[:, 2] * boats[:, 5]) / PIXEL).astype(int), 0, rows - 1), np.clip(((boats[:, 0] + s * 0.5 * boats[:, 2] * boats[:, 4]) / PIXEL).astype(int), 0, columns - 1)] for s in (1, -1)]
    turn = (np.minimum(*ends) < 8.0) & (ends[1] > ends[0] + 1.0)
    boats[turn, 4:6] *= -1.0
    colours = []
    for boat in boats:
        under = _covers([boat], bright.shape)
        colours.append(photo[under & (light > base + 25.0)].mean(0) if (under & (light > base + 25.0)).any() else np.full(3, 200.0))
    boats[:, :2] += (x0, z0)
    return np.concatenate([boats, np.array(colours).reshape(-1, 3)], 1)


# ---- meshes

def _wall(m, points, sign, ground):
    """One edge of a quay: the wall down into the water, the stones on top of it, the paving behind them. Returns the edge and its height."""
    along = unit(np.gradient(points, axis=0))
    legs = unit(np.diff(points, axis=0))
    legs = np.concatenate([legs[:1], legs, legs[-1:]])
    across = sign * np.stack([along[:, 1], -along[:, 0]], 1)
    sides = sign * np.stack([legs[:, 1], -legs[:, 0]], -1)
    across /= np.maximum(np.sum(across * sides[1:], 1, keepdims=True), 0.55)                        # as far from both legs in a corner
    run = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    level = np.median([relief.at(ground, *(points - d * across).T) for d in (1.9, 2.6, 3.4)], 0)
    known = level > 0.4                                                                              # at the end of a narrow pier there is water on that side as well
    level = np.interp(run, run[known], level[known])
    level = ndimage.gaussian_filter1d(ndimage.median_filter(level, 9, mode="nearest"), 3.0, mode="nearest") + 0.05
    # A kerb or the foot of a parapet along the edge disappears under the paving.
    bump = np.max([relief.at(ground, *(points - d * across).T) for d in (-0.5, 0.0, 0.6, 1.2, 1.7)], 0) + 0.03
    level = np.maximum(level, ndimage.gaussian_filter1d(ndimage.maximum_filter1d(np.where(bump < level + 0.45, np.maximum(bump, level), level), 5, mode="nearest"), 1.0, mode="nearest"))

    def line(out, height):
        p = points + out * across
        return np.stack([p[:, 0], height, p[:, 1]], 1)

    def band(material, lines, heights):
        """Between lines that follow each other from the water inland, first up and then flat."""
        whole = np.stack(lines, 1)
        whole = np.concatenate([2 * whole[:1] - whole[1:2], whole, 2 * whole[-1:] - whole[-2:-1]])
        uv = np.stack([np.broadcast_to(run[:, None], (len(run), len(lines))), np.broadcast_to(heights, (len(run), len(lines)))], -1)
        m.sweep(material, whole, [uv], flip=sign < 0)

    lip = 0.38
    band("Concrete", [line(FACE, np.full_like(level, FOOT)), line(FACE, level - lip)], [0.0, 2.6])
    band("Coping", [line(FACE, level - lip), line(FACE + 0.06, level - lip), line(FACE + 0.06, level - 0.03), line(FACE + 0.03, level), line(FACE - 0.62, level)], [0.0, 0.06, 0.41, 0.45, 1.10])
    band("Concrete", [line(FACE - 0.62, level), line(-BACK, level), line(-BACK - 0.25, level - 0.25)], [0.0, BACK + FACE - 0.62, BACK + FACE - 0.27])
    for k, other in ((0, 1), (-1, -2)):
        # The end of the wall.
        low, high = np.array([points[k, 0], FOOT, points[k, 1]]), np.array([points[k, 0], level[k], points[k, 1]])
        out, back = np.array([across[k, 0], 0.0, across[k, 1]]) * FACE, np.array([across[k, 0], 0.0, across[k, 1]]) * -BACK
        corners = np.array([low + back, low + out, high + out, high + back])
        ahead = points[k] - points[other]
        if np.cross(corners[1] - corners[0], corners[2] - corners[0]) @ [ahead[0], 0.0, ahead[1]] < 0:
            corners = corners[::-1]
        m.quad("Concrete", corners, [[0, 0], [FACE + BACK, 0], [FACE + BACK, 3], [0, 3]])
    return points + (FACE - 0.35) * across, level, across, run


def _beam(m, material, a, b, half, low, high, colours=None, finish=None, skip=""):
    """A box along the ground from a to b, `half` to each side: with its top and its four sides."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    size = np.hypot(*(b - a))
    ux, uz = (b - a) / size
    c = [(a[0] - half * uz, a[1] + half * ux), (b[0] - half * uz, b[1] + half * ux), (b[0] + half * uz, b[1] - half * ux), (a[0] + half * uz, a[1] - half * ux)]
    at = lambda k, y: (c[k][0], y, c[k][1])
    faces = {"u": ([at(0, high), at(1, high), at(2, high), at(3, high)], size, 2 * half), "l": ([at(0, low), at(1, low), at(1, high), at(0, high)], size, high - low), "r": ([at(2, low), at(3, low), at(3, high), at(2, high)], size, high - low),
             "f": ([at(1, low), at(2, low), at(2, high), at(1, high)], 2 * half, high - low), "b": ([at(3, low), at(0, low), at(0, high), at(3, high)], 2 * half, high - low)}
    for name, (corners, wide, tall) in faces.items():
        if name in skip:
            continue
        corners = np.array(corners)
        normal = unit(np.cross(corners[1] - corners[0], corners[2] - corners[0]))
        uvs = [np.array([[0, 0], [wide, 0], [wide, tall], [0, tall]], float)] + ([np.broadcast_to(finish, (4, 2))] if finish else [])
        m.add(material, corners, np.repeat(normal[None], 4, 0), uvs, [[0, 1, 2], [0, 2, 3]], colours)


def _pontoon(m, kind, width, axis, chance):
    """Deck, edges and floats of one pontoon. Returns the height of its deck, as the laser has measured it."""
    known = np.array(relief.survey())
    heights = []
    for a, b in zip(axis, axis[1:]):
        p = np.linspace(a, b, 60)
        heights.append(known[np.round((p[:, 1] - frame.Z0) / relief.STEP).astype(int), np.round((p[:, 0] - frame.X0) / relief.STEP).astype(int)])
    heights = np.concatenate(heights)
    heights = heights[np.nan_to_num(heights) > 0.4]
    high = float(np.clip(np.median(heights), 0.58, 1.9)) if len(heights) > 5 else 0.62
    half, dark, grey = 0.5 * width, np.array([0.16, 0.16, 0.17, 0.0]), np.array([0.52, 0.51, 0.49, 0.0])
    for a, b in zip(axis, axis[1:]):
        a, b = np.array(a), np.array(b)
        size = np.hypot(*(b - a))
        way = (b - a) / size
        if kind == moorings.WOOD:
            _beam(m, "Module", a, b, half - 0.03, FOOT if high > 1.0 else -0.3, high - 0.045, dark, (0.7, 0.0))
            count = int(size / 0.15)
            step = size / count
            for k in range(count):
                tone = 1.0 + 0.22 * (chance.random() - 0.5)
                s = a + way * step * k
                _beam(m, "Module", s + way * 0.006, s + way * (step - 0.006), half, high - 0.04, high + 0.004 * chance.random(), np.append(np.array([0.60, 0.54, 0.46]) * tone, 0.0), (0.75, 0.0))
        else:
            # Slabs of 12 m on floats, a rubber strip along their edges.
            count = max(1, int(round(size / 12.0)))
            for k in range(count):
                s, e = a + way * (size * k / count + 0.015), a + way * (size * (k + 1) / count - 0.015)
                _beam(m, "Concrete", s, e, half, high - 0.42, high)
                _beam(m, "Module", s, e, half - 0.12, FOOT if high > 1.0 else -0.4, high - 0.42, dark, (0.8, 0.0), skip="u")
            _beam(m, "Module", a, b, half + 0.045, high - 0.22, high - 0.08, dark, (0.7, 0.0), skip="")
            _beam(m, "Module", a, b, half - 0.02, high - 0.20, high - 0.05, grey, (0.8, 0.0), skip="u")
    return high


# ---- placements

def _drawing(length, width, colour, chance):
    """Which boat stands for one of that size, and its colour."""
    slim, r = width / beam(length), chance.random()
    vivid = colour.max() - colour.min() > 45.0 and colour.max() < 215.0
    if length < 6.2:
        kind = "covered" if vivid else "rib" if r < 0.30 else "pointu" if r < 0.45 else "launch" if r < 0.70 else "covered"
    elif length < 8.2:
        kind = "covered" if vivid or r < 0.33 else "rib" if r < 0.43 else "launch" if r < 0.72 else "cruiser"
    elif length < 13.0:
        kind = "sloop" if slim < 0.80 or r < 0.12 else "cruiser"
    elif length < 20.5:
        kind = "sloop" if slim < 0.80 else "sport" if r < 0.18 and length > 17.0 else "flybridge"
    elif length < 27.5:
        kind = "sport" if r < 0.5 else "yacht"
    else:
        kind = "yacht" if length < 42.0 else "superyacht" if length < 70.0 else "giant"
    if kind == "covered":
        tint = colour / max(colour.max(), 1.0) * 0.62 if vivid else np.array([(0.20, 0.28, 0.45), (0.86, 0.85, 0.82), (0.55, 0.56, 0.58), (0.22, 0.36, 0.42), (0.80, 0.74, 0.62)][chance.integers(5)])
    elif kind == "pointu":
        tint = np.array([(0.22, 0.42, 0.62), (0.90, 0.88, 0.82), (0.16, 0.45, 0.40), (0.62, 0.20, 0.16), (0.88, 0.72, 0.30)][chance.integers(5)])
    elif kind == "rib":
        tint = np.array([(0.35, 0.36, 0.38), (0.82, 0.82, 0.80), (0.14, 0.14, 0.15), (0.70, 0.66, 0.58)][chance.integers(4)])
    else:
        r = chance.random()
        tint = np.array((0.97, 0.97, 0.96) if r < 0.84 else (0.16, 0.20, 0.32) if r < 0.92 else (0.55, 0.58, 0.62) if r < 0.97 else (0.13, 0.14, 0.15))
    return kind, tint


def outline(x, z, length, width, way, along=9, across=5, share=0.92):
    """Points all over the hull of a boat seen from above, narrower towards the bow."""
    s, t = np.meshgrid(np.linspace(-0.5, 0.5, along) * share, np.linspace(-0.5, 0.5, across) * share, indexing="ij")
    t = t * np.where(s > 0.0, 1.0 - (2.0 * s) ** 2 * 0.85, 1.0)
    way = np.asarray(way, float)
    return np.array([x, z]) + (s * length)[..., None] * way + (t * width)[..., None] * np.array([-way[1], way[0]])


def _settled(rows, away):
    """Boats that lie in the water with their whole hull and beside each other: moved by a metre or two, or shorter, where the measure from the photograph says otherwise. `away` = metres to the nearest quay or deck."""
    kept = []
    for x, z, length, width, ax, az, *colour in rows[np.argsort(-rows[:, 2])]:
        way, side, best = np.array([ax, az]), np.array([-az, ax]), None
        for shorter in (1.0, 0.92, 0.84):
            for u, v in sorted(((u, v) for u in np.arange(-1.5, 3.1, 0.5) for v in (-1.0, -0.5, 0.0, 0.5, 1.0)), key=lambda one: abs(one[0]) + 2.0 * abs(one[1])):
                at = np.array([x, z]) + u * way + v * side
                points = outline(*at, length * shorter, width, way).reshape(-1, 2)
                if _at(away, *points.T).min() < 1.0:
                    continue
                best = (at, points, shorter)
                break
            if best:
                break
        if not best:
            continue
        at, points, shorter = best
        taken = 0.0
        for other in kept:
            d = points - other[0:2]
            if abs(d[:, 0]).min() > other[2] or abs(d[:, 1]).min() > other[2]:
                continue
            s, t = d @ other[4:6], d @ np.array([-other[5], other[4]])
            taken += np.mean((np.abs(s) < 0.48 * other[2]) & (np.abs(t) < 0.46 * other[3] * np.where(s > 0.0, 1.0 - np.minimum(2.0 * s / other[2], 1.0) ** 2 * 0.85, 1.0)))
        if taken < 0.12:
            kept.append(np.array([*at, length * shorter, width, ax, az, *colour]))
    return np.array(kept).reshape(-1, rows.shape[1])


def _moor(pieces, kind, x, z, length, width, way, tint, chance):
    """One boat: stretched a little to the size of the real one."""
    long, wide = SIZES[kind]
    a, b = width / wide, length / long
    pieces.add(kind, (x, 0.0, z), way, tint, chance, (a, (a * b) ** 0.5, b))
    return (a * b) ** 0.5


STERN = {"rib": 0.42, "pointu": 0.75, "launch": 0.70, "covered": 0.70, "cruiser": 1.0, "sloop": 1.0, "flybridge": 1.4, "sport": 1.8, "yacht": 2.2, "superyacht": 3.0, "giant": 4.4}      # height of the cleats


def run(out=frame.IMPORT / "world"):
    chance, pieces, boats = np.random.default_rng(1911), Instances(), Instances()
    ground = np.asarray(relief.ground())
    clear = (canopy.from_road() > 8.0) & (ndimage.distance_transform_edt(~canopy.built()) > 2.0)
    edges, meshes, lit, other_chance = quays(), [], [], np.random.default_rng(1912)
    height = np.where(np.asarray(relief.water()), 0.0, ground[::2, ::2])                             # what one can step on, every metre
    for number, (points, sign) in enumerate(edges):
        m = Builder((float(np.round(points[:, 0].mean())), 0.0, float(np.round(points[:, 1].mean()))), uvs=2)
        top, level, across, run_ = _wall(m, points, sign, ground)
        meshes.append(m.mesh(f"SM_Harbour_Quay_{number:02d}"))
        for s in np.arange(6.0, run_[-1] - 3.0, 11.0):
            k = int(np.argmin(np.abs(run_ - s)))
            pieces.add("bollard", (top[k, 0], level[k], top[k, 1]), across[k], (1.0, 1.0, 1.0), chance)
        # Lamps a step behind the edge, that look inland; neither on the road nor against a house.
        for s in np.arange(9.0, run_[-1] - 4.0, 27.0):
            k = int(np.argmin(np.abs(run_ - s)))
            foot = points[k] - 1.2 * across[k]
            if _at(clear, *foot) and all(np.hypot(*(foot - other)) > 20.0 for other in lit):         # one row is enough on a narrow pier
                lit.append(foot)
                pieces.add("lamp", (foot[0], level[k], foot[1]), -across[k], (1.0, 1.0, 1.0), other_chance)
    decks = np.zeros_like(height, bool)
    for number, (kind, width, axis) in enumerate(moorings.PONTOONS):
        m = Builder((float(round(axis[0][0])), 0.0, float(round(axis[0][1]))), uvs=2)
        high = _pontoon(m, kind, width, axis, chance)
        meshes.append(m.mesh(f"SM_Harbour_Pontoon_{number:02d}"))
        patch = Image.new("1", (height.shape[1], height.shape[0]), 0)
        for outline in moorings.deck(width, axis):
            ImageDraw.Draw(patch).polygon([(x - frame.X0, z - frame.Z0) for x, z in outline], fill=1)
        patch = np.array(patch)
        height[patch], decks = high, decks | patch
        for a, b in zip(axis, axis[1:]):
            a, b = np.array(a), np.array(b)
            size = np.hypot(*(b - a))
            way = (b - a) / size
            side = np.array([way[1], -way[0]])
            for k, s in enumerate(np.arange(3.0, size - 0.5, 4.5)):
                for sign in (1.0, -1.0):
                    x, z = a + way * s + sign * side * (0.5 * width - 0.13)
                    pieces.add("cleat", (x, high, z), sign * side, (1.0, 1.0, 1.0), chance)
                if k % 3 == 1:
                    x, z = a + way * (s + 1.2) + (1.0 if k % 2 else -1.0) * side * (0.5 * width - 0.28)
                    pieces.add("pedestal", (x, high, z), (1.0 if k % 2 else -1.0) * side, (1.0, 1.0, 1.0), chance)
                if k % 4 == 2 and high < 1.0 and width > 2.0:
                    for sign in (1.0, -1.0):
                        x, z = a + way * (s + 2.0) + sign * side * (0.5 * width + 0.24)
                        pieces.add("pile", (x, 0.0, z), side, (1.0, 1.0, 1.0), chance)
    # What a stern can be tied to: how far it is, how high, and where.
    solid = decks | ~np.asarray(relief.water())
    away, (near_z, near_x) = ndimage.distance_transform_edt(~solid, return_indices=True)
    total = 0
    for name in moorings.HARBOURS:
        rows = _settled(search(name, edges), away)
        total += len(rows)
        for x, z, length, width, ax, az, *colour in rows:
            kind, tint = _drawing(length, width, np.array(colour), chance)
            way = np.array([ax, az])
            tall = _moor(boats, kind, x, z, length, width, way, tint, chance)
            stern = np.array([x, z]) - 0.5 * length * way
            j, i = int(np.clip(round(stern[1] - frame.Z0), 0, away.shape[0] - 1)), int(np.clip(round(stern[0] - frame.X0), 0, away.shape[1] - 1))
            gap, quay = float(away[j, i]), float(height[near_z[j, i], near_x[j, i]])
            if not 0.5 < gap < 9.0 or length < 5.5:
                continue
            high = STERN[kind] * tall
            for side in (1.0, -1.0):
                at = stern + side * 0.40 * width * np.array([-az, ax]) + 0.2 * way
                far = at - way * (gap + 0.9)
                (top, low, y0, y1, facing) = (at, far, high, quay + 0.12, way) if high > quay + 0.12 else (far, at, quay + 0.12, high, -way)
                boats.add("rope", (top[0], y0, top[1]), facing, (1.0, 1.0, 1.0), chance, (1.0, max(y0 - y1, 0.12), gap + 0.9))
            if length > 13.0 and gap > 0.8:
                boats.add("gangway", (stern[0], quay + 0.06, stern[1]), way, (1.0, 1.0, 1.0), chance, (1.0 + 0.012 * length, 1.0, gap + 1.0))
    for kind, x, z, length, width, way in moorings.ANCHORED:
        r = chance.random()
        _moor(boats, kind, x, z, length, width, unit(np.array(way, float)), np.array((0.12, 0.13, 0.15) if length > 30.0 and kind == "sloop" else (0.97, 0.97, 0.96) if r < 0.85 else (0.16, 0.20, 0.32)), chance)
    for x, z in moorings.BUOYS:
        boats.add("buoy", (x, 0.0, z), (0.0, 1.0), (1.0, 1.0, 1.0), chance)
    folder = out / "harbour"
    print(f"harbour: {len(edges)} quays, {len(moorings.PONTOONS)} pontoons, {sum(mesh.triangles for mesh in meshes) / 1e3:.0f} thousand triangles; {total + len(moorings.ANCHORED)} boats: "
          + ", ".join(f"{name} {len(rows)}" for name, rows in sorted(boats.rows.items())) + "; " + ", ".join(f"{name} {len(rows)}" for name, rows in sorted(pieces.rows.items())))
    return [*(glb.write(folder / f"{mesh.name}.glb", [mesh]) for mesh in meshes), *pieces.write(out / "instances", "quay"), *boats.write(out / "instances", "boats")]
