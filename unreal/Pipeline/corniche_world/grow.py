"""How plants grow: wood that reaches for the light, bark around it, leaves at the ends, and the shade that they make for each other.

Foot at the origin, y up, metres. Everything is drawn by a random generator of its own, so that the same plant comes out each time.
"""
import dataclasses

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

from .sweep import unit

UP = np.array([0.0, 1.0, 0.0])


@dataclasses.dataclass
class Wood:
    """Knots of a plant; each knows the one that it came from, which always stands before it in the list."""
    points: np.ndarray                         # [n, 3]
    parent: np.ndarray                         # [n], -1 at the foot
    radius: np.ndarray | None = None           # [n]

    @property
    def children(self):
        return np.bincount(self.parent[self.parent >= 0], minlength=len(self.points))


def around(chance, count):
    """Directions that favour none."""
    return unit(chance.normal(size=(count, 3)))


def lumps(chance, waves=7, low=1.5, high=4.5):
    """A smooth random function of directions, about -1 to 1: what makes a crown lean here and bulge there."""
    ways, phases = around(chance, waves) * chance.uniform(low, high, (waves, 1)), chance.uniform(0, 2 * np.pi, waves)
    return lambda directions: np.sin(directions @ ways.T + phases).sum(-1) / np.sqrt(waves * 2.0)


def crown(chance, count, foot, top, radius, shape, hollow=0.0, rough=0.25, centre=(0.0, 0.0)):
    """Places for leaves inside a crown. shape(t): its radius from the foot (0) to the top (1), as a share of the widest. Hollow: share of that radius where nothing grows."""
    bumps, out = lumps(chance), []
    while sum(map(len, out)) < count:
        t, angle, share = chance.random(4 * count), chance.uniform(0, 2 * np.pi, 4 * count), np.sqrt(chance.random(4 * count))
        wide = np.maximum(shape(t), 0.0)
        keep = (chance.random(4 * count) < wide ** 2) & (share > hollow)
        t, angle, share, wide = t[keep], angle[keep], share[keep], wide[keep]
        side = np.stack([np.cos(angle), 2.0 * t - 1.0, np.sin(angle)], 1)
        reach = radius * wide * share * (1.0 + rough * bumps(side))
        out.append(np.stack([centre[0] + reach * np.cos(angle), foot + t * (top - foot), centre[1] + reach * np.sin(angle)], 1))
    return np.concatenate(out)[:count]


def clouds(chance, count, centres, size, flat=0.6, skin=0.0, under=1.0):
    """Places for leaves in cushions around some centres. Size: radius of each. Skin: share of that radius where they begin. Under: how much of the lower half there is; pines carry clouds with a flat base."""
    size = np.broadcast_to(size, len(centres))
    pick = chance.choice(len(centres), size=count, p=size ** 2 / (size ** 2).sum())
    ways = around(chance, count)
    ways[:, 1] *= np.where(ways[:, 1] < 0.0, under, 1.0)
    return centres[pick] + ways * (skin + (1.0 - skin) * np.cbrt(chance.random((count, 1)))) * size[pick, None] * [1.0, flat, 1.0]


def stem(chance, height, step, lean=0.0, wander=0.1, turns=1.0, foot=(0.0, -0.35, 0.0)):
    """A trunk from under the ground to a height: it leans towards one side and wanders, more the further it goes."""
    n = max(3, int(np.ceil((height - foot[1]) / step)) + 1)
    y = np.linspace(foot[1], height, n)
    t = np.clip(y / height, 0.0, 1.0)
    side, phase = chance.uniform(0, 2 * np.pi), chance.uniform(0, 2 * np.pi, 2)
    x = lean * height * t ** 1.4 * np.cos(side) + wander * height * t * np.sin(2 * np.pi * turns * t + phase[0]) * 0.5
    z = lean * height * t ** 1.4 * np.sin(side) + wander * height * t * np.sin(2 * np.pi * turns * 0.8 * t + phase[1]) * 0.5
    points = np.stack([foot[0] + x, y, foot[2] + z], 1)
    return Wood(points, np.arange(n) - 1)


def reach(wood, places, step, sight, kill, chance, pull=(0.0, 0.0, 0.0), noise=0.15, start=0, turns=400):
    """Branches grow from the wood towards the places that no branch has come close to yet (space colonisation: Runions, Lane, Prusinkiewicz, 2007).

    Pull: a constant wish, such as up towards the light or down under the weight. Start: first knot of the wood that may carry branches.
    """
    points, parent = [wood.points], [wood.parent]
    knots, free, first = wood.points[start:], np.asarray(places, float), start
    index = np.arange(start, len(wood.points))
    for _ in range(turns):
        if not len(free):
            break
        distance, near = cKDTree(knots).query(free, workers=2)
        left = distance > kill
        free, distance, near = free[left], distance[left], near[left]
        seen = distance < sight
        if not seen.any():
            if not len(free):
                break
            sight *= 1.5                                                                           # nothing within sight: look further
            continue
        ways = np.zeros((len(knots), 3))
        np.add.at(ways, near[seen], unit(free[seen] - knots[near[seen]]))
        grown = np.unique(near[seen])
        way = unit(unit(ways[grown]) + pull + noise * chance.normal(size=(len(grown), 3)))
        new = knots[grown] + step * way
        crowded = cKDTree(knots).query(new, workers=2)[0] < 0.45 * step
        if crowded.all():
            free = free[distance[:len(free)] > np.quantile(distance, 0.2)] if len(free) > 4 else free[:0]
            continue
        new, grown = new[~crowded], grown[~crowded]
        index = np.concatenate([index, np.arange(len(new)) + sum(map(len, points))])
        points.append(new)
        parent.append(index[grown])
        knots = np.concatenate([knots, new])
    return Wood(np.concatenate(points), np.concatenate(parent))


def thicken(wood, tip, power=2.3, foot=None):
    """Radius of each knot: what a branch carries is what its branches carry together (Leonardo's rule). `foot` scales it all to a known trunk."""
    load = np.where(wood.children == 0, tip ** power, 0.0)
    for k in range(len(load) - 1, 0, -1):
        if wood.parent[k] >= 0:
            load[wood.parent[k]] += load[k]
    radius = load ** (1.0 / power)
    if foot is not None:
        # Thin twigs keep their size, the trunk gets the one asked for.
        share = np.log(np.maximum(radius / tip, 1.0)) / np.log(max(radius.max() / tip, 1.0001))
        radius = radius * (foot / radius.max()) ** share
    wood.radius = radius
    return wood


def runs(wood):
    """The wood as lines of knots: each goes on along its thickest branch, the others start lines of their own."""
    n, best = len(wood.points), np.full(len(wood.points), -1)
    order = np.argsort(wood.radius, kind="stable")
    inner = order[wood.parent[order] >= 0]
    best[wood.parent[inner]] = inner                                                               # the thickest one is written last
    begins = [0] + [k for k in range(1, n) if wood.parent[k] >= 0 and best[wood.parent[k]] != k]
    out = []
    for k in begins:
        line = [wood.parent[k], k] if wood.parent[k] >= 0 else [k]
        while best[line[-1]] >= 0:
            line.append(best[line[-1]])
        out.append(np.array(line))
    return out


def smoothed(wood, lines, passes=3):
    """Takes the angles out of the lines."""
    points = wood.points.copy()
    for _ in range(passes):
        for line in lines:
            if len(line) > 2:
                points[line[1:-1]] = 0.5 * points[line[1:-1]] + 0.25 * (points[line[:-2]] + points[line[2:]])
    wood.points = points
    return wood


def bark(builder, wood, lines, colour, thinnest=0.006, flare=0.35, sides=(3, 14), knots=0.0, chance=None, sway=None, every=1):
    """Round wood with its skin. UV0: metres around from the front, on both sides alike, so that no seam shows, and metres along."""
    for line in lines:
        radius = wood.radius[line].copy()
        if len(line) > 1 and wood.parent[line[1]] == line[0] and line[0] != 0:
            radius[0] = min(radius[0], 1.25 * radius[1])                                           # a branch is not as thick as what it leaves
        if radius.max() < thinnest:
            continue
        thick = np.where(radius >= thinnest)[0]
        line, radius = line[:thick[-1] + 2], radius[:thick[-1] + 2]
        if every > 1 and len(line) > 4:
            keep = np.unique(np.r_[0:len(line):every, len(line) - 1])
            line, radius = line[keep], radius[keep]
        if len(line) < 2:
            continue
        path = wood.points[line]
        low = np.clip(1.0 - np.maximum(path[:, 1], 0.0) / (3.2 * max(radius[0], 0.02)), 0.0, 1.0) if line[0] == 0 else np.zeros(len(line))
        n = int(np.clip(np.round(6 + 34 * radius.max() ** 0.75), *sides)) if radius.max() > 0.012 else sides[0]
        along = unit(np.gradient(path, axis=0))
        side = unit(np.cross(along[0], [0.0, 0.0, 1.0] if abs(along[0][2]) < 0.9 else [1.0, 0.0, 0.0]))
        angle = np.linspace(-np.pi, np.pi, n + 1)
        rings, normals = np.empty((len(line), n + 1, 3)), np.empty((len(line), n + 1, 3))
        for k in range(len(line)):
            side = unit(side - (side @ along[k]) * along[k])
            other = np.cross(along[k], side)
            wide = 1.0 + flare * low[k] ** 2 * (1.0 + 0.45 * np.cos(5.0 * angle + 1.0))              # roots
            if knots and chance is not None:
                wide = wide * (1.0 + knots * chance.normal(size=n + 1))
                wide[-1] = wide[0]
            out = np.cos(angle)[:, None] * side + np.sin(angle)[:, None] * other
            rings[k], normals[k] = path[k] + radius[k] * wide[:, None] * out, out
        if knots or low.any():
            normals = _turned(rings, normals)
        length = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        uv = np.stack(np.broadcast_arrays(np.abs(angle)[None] * radius[:, None], length[:, None] + path[0, 1]), -1).reshape(-1, 2)
        m = n + 1
        i, k = np.meshgrid(np.arange(len(line) - 1), np.arange(n), indexing="ij")
        a = (i * m + k).reshape(-1)
        faces = np.concatenate([np.stack([a, a + 1, a + m], 1), np.stack([a + 1, a + m + 1, a + m], 1)])
        wave = np.zeros((len(rings) * m, 2)) if sway is None else np.repeat(sway(path, radius), m, 0)
        paint = np.ones((len(line) * m, 4))
        paint[:, :3] = colour
        builder.add("Bark", rings.reshape(-1, 3), normals.reshape(-1, 3), [uv, wave], faces, paint)


def spikes(builder, start, end, thick, colour, sway=None):
    """Twigs as thin as can be: three faces that meet at a point."""
    way = unit(end - start)
    side = unit(np.cross(way, np.where(np.abs(way[:, 1:2]) < 0.9, UP, [1.0, 0.0, 0.0])))
    other = np.cross(way, side)
    turns = np.arange(3) * 2 * np.pi / 3
    out = np.cos(turns)[None, :, None] * side[:, None] + np.sin(turns)[None, :, None] * other[:, None]
    points = np.concatenate([start[:, None] + np.asarray(thick).reshape(-1, 1, 1) * out, end[:, None]], 1)
    normals = np.concatenate([out, way[:, None]], 1)
    faces = np.array([[0, 1, 3], [1, 2, 3], [2, 0, 3]])
    n = len(start)
    long = np.linalg.norm(end - start, axis=1)
    uv = np.stack([np.tile([0.0, 0.01, 0.02, 0.01], n), np.stack([0 * long, 0 * long, 0 * long, long], 1).reshape(-1)], 1)
    paint = np.ones((4 * n, 4))
    paint[:, :3] = colour
    wave = np.zeros((4 * n, 2)) if sway is None else sway(points.reshape(-1, 3))
    builder.add("Bark", points.reshape(-1, 3), normals.reshape(-1, 3), [uv, wave], (np.arange(n)[:, None, None] * 4 + faces[None]).reshape(-1, 3), paint)


def _turned(rings, normals):
    """Normals of a tube that is not round."""
    along, across = np.gradient(rings, axis=0), np.empty_like(rings)
    across[:, 1:-1] = rings[:, 2:] - rings[:, :-2]
    across[:, 0] = across[:, -1] = rings[:, 1] - rings[:, -2]
    out = unit(np.cross(across, along))
    return np.where((out * normals).sum(-1, keepdims=True) < 0, -out, out)


def bases(ways, chance, level=0.0):
    """Turned frames whose first axis is each direction: [n, 3, 3], axes in rows. Level 1 lays the third axis upright (leaves held flat), 0 leaves it to chance."""
    ways = unit(ways)
    third = around(chance, len(ways)) * (1.0 - level) + UP * level
    second = unit(np.cross(third, ways))
    return np.stack([ways, second, np.cross(ways, second)], 1)


class Shade:
    """How much sky each place of a crown still sees through the leaves around it."""

    def __init__(self, places, area, cell=0.25):
        self.cell, self.low = cell, places.min(0) - 2.0 * cell
        size = np.ceil((places.max(0) + 2.0 * cell - self.low) / cell).astype(int) + 1
        grid = np.zeros(size)
        np.add.at(grid, tuple(((places - self.low) / cell).astype(int).T), np.broadcast_to(area, len(places)))
        self.grid = gaussian_filter(grid, 0.8) / cell ** 3                                         # square metres of leaf in a cubic metre
        self.ways = unit(np.array([(x, 0.35 + 0.9 * (k % 3), z) for k, (x, z) in enumerate(zip(np.cos(np.arange(12) * 2.4), np.sin(np.arange(12) * 2.4)))]))

    def __call__(self, places, thick=0.5, far=3.5, steps=9):
        """Share of light, 0 to 1. Thick: how much a square metre of leaf keeps back."""
        total = np.zeros(len(places))
        length = far / steps
        for way in self.ways:
            load = np.zeros(len(places))
            for k in range(steps):
                at = (places + way * (k + 0.6) * length - self.low) / self.cell
                load += map_coordinates(self.grid, at.T, order=1, mode="constant") * length
            total += np.exp(-thick * load)
        return total / len(self.ways)


def leaves(builder, shape, frames, places, sizes, colours, light, outward, bend=0.6, sway=None, material="Leaf", chance=None, uneven=0.12, closed=False):
    """The same small shape many times. shape: (points [m, 3] with x along the leaf, y across and z up, faces, uv [m, 2]). Outward: where the crown opens from each leaf; `bend` turns its normals that way, for soft light. Closed: a body with an inside, such as the pad of a cactus."""
    points, faces, uv, *round_ = shape                                                              # a round body can bring the normals of its points
    n, m = len(places), len(points)
    sizes = np.broadcast_to(np.asarray(sizes, float).reshape(-1, 1, 1), (n, 1, 1)) if np.ndim(sizes) else np.full((n, 1, 1), sizes)
    all_points = places[:, None] + (points[None] * sizes) @ frames
    corners = all_points[:, faces]                                                                  # [n, faces, 3, 3]
    flat = np.cross(corners[:, :, 1] - corners[:, :, 0], corners[:, :, 2] - corners[:, :, 0])
    own = np.zeros((n, m, 3))
    for k in range(3):
        np.add.at(own, (slice(None), faces[:, k]), flat)
    own = unit(round_[0][None] @ frames) if round_ else unit(own)
    wide = np.broadcast_to(np.asarray(outward)[:, None], (n, m, 3))
    if not closed:
        own = np.where((own * wide).sum(-1, keepdims=True) < 0.0, -own, own)                        # lit from outside, whichever face is seen
    normals = unit((1.0 - bend) * own + bend * wide)
    paint = np.ones((n, m, 4))
    paint[..., :3] = np.asarray(colours).reshape(-1, 1, 3) if np.ndim(colours) > 1 else colours
    if chance is not None:
        paint[..., :3] *= np.exp(uneven * chance.normal(size=(n, 1, 1)) + 0.5 * uneven * chance.normal(size=(n, 1, 3)))
    paint[..., 3] = np.asarray(light).reshape(-1, 1)
    wave = np.zeros((n * m, 2)) if sway is None else np.repeat(sway, m, 0)
    builder.add(material, all_points.reshape(-1, 3), normals.reshape(-1, 3), [np.tile(uv, (n, 1)), wave], (np.arange(n)[:, None, None] * m + faces[None]).reshape(-1, 3), np.clip(paint, 0.0, 1.0).reshape(-1, 4))
