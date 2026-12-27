"""Trees, shrubs and grasses of the Riviera, each in a few shapes, drawn leaf by leaf: Nanite wants triangles, not pictures of leaves.

Foot at the origin, y up, metres. Two materials: "Bark" and "Leaf". Vertex colours: colour as in an image, alpha the light that comes through the crown. UV0 of a leaf: across and along it.
UV1: how the wind moves a point: its turn (0 to 1), and how far in metres in a breeze of 10 m/s. What moves together is written the same on wood and leaves, so that they stay joined.
"""
import concurrent.futures
import dataclasses
import json
import zlib

import numpy as np
from scipy.spatial import cKDTree

from . import frame, glb, grow
from .grow import UP
from .sweep import Builder, unit

OUT = frame.IMPORT / "world/plants"


# ---- leaves -----------------------------------------------------------------------------------------------------------------------------------------------
# Each shape lies along x with its upper side towards z, one unit long: (points, faces, uv).

def _joined(parts):
    points, faces, uv, count = [], [], [], 0
    for p, f, t in parts:
        points.append(p)
        faces.append(np.asarray(f) + count)
        uv.append(t)
        count += len(p)
    return np.concatenate(points), np.concatenate(faces), np.concatenate(uv)


def _placed(shape, at, way, up, size):
    points, faces, uv = shape
    way = unit(np.asarray(way, float))
    side = unit(np.cross(up, way))
    return np.asarray(at) + (points * size) @ np.stack([way, side, np.cross(way, side)]), faces, uv


def blade(half):
    """The thinnest leaf there is: one triangle."""
    return np.array([[0.0, -half, 0.0], [0.0, half, 0.0], [1.0, 0.0, 0.0]]), np.array([[0, 1, 2]]), np.array([[0.0, 0.0], [1.0, 0.0], [0.5, 1.0]])


def leaf(half, fold=0.12, droop=0.10, widest=0.42):
    """A leaf folded along its middle."""
    return (np.array([[0.0, 0.0, 0.0], [widest, -half, fold * half * 4], [1.0, 0.0, -droop], [widest, half, fold * half * 4]]), np.array([[0, 1, 2], [0, 2, 3]]),
            np.array([[0.5, 0.0], [0.0, widest], [0.5, 1.0], [1.0, widest]]))


def tuft(chance, count, half, opening=0.9, base=0.35):
    """Needles around the end of a twig."""
    out = []
    for k in range(count):
        turn, lean = 2.4 * k + chance.uniform(-0.3, 0.3), opening * np.sqrt((k + 0.5) / count) * chance.uniform(0.85, 1.15)
        way = np.array([np.cos(lean), np.sin(lean) * np.cos(turn), np.sin(lean) * np.sin(turn)])
        out.append(_placed(blade(half), [-base * chance.random(), 0, 0], way, grow.around(chance, 1)[0], chance.uniform(0.8, 1.1)))
    return _joined(out)


def sprig(chance, pairs, half, length=0.42, opening=0.95, end=True, twist=0.35):
    """A twig one unit long with leaves in pairs along it."""
    out, shape = [], leaf(half)
    for k in range(pairs):
        for side in (-1.0, 1.0):
            at, angle = (k + 0.5 + 0.2 * side) / pairs, opening * chance.uniform(0.8, 1.2)
            way = np.array([np.cos(angle), side * np.sin(angle), chance.uniform(-0.15, 0.35)])
            out.append(_placed(shape, [0.85 * at, 0.0, 0.0], way, unit(np.array([chance.normal() * twist, chance.normal() * twist, 1.0])), length * chance.uniform(0.75, 1.1)))
    if end:
        out.append(_placed(shape, [0.8, 0.0, 0.0], [1.0, 0.0, 0.1], [0.0, 0.0, 1.0], length))
    return _joined(out)


def palm(half, lobes=5):
    """A leaf with fingers, like those of plane trees: one triangle for each lobe and one for the heart."""
    angle = np.linspace(-1.9, 1.9, lobes)
    tips = np.stack([0.42 + 0.58 * np.cos(angle), half * np.sin(angle) * 1.25, -0.10 * np.abs(np.sin(angle))], 1)
    cut = 0.5 * (angle[1:] + angle[:-1])
    inner = np.stack([0.42 + 0.26 * np.cos(cut), half * 0.62 * np.sin(cut), 0.03 + 0 * cut], 1)
    points = np.concatenate([[[0.0, 0.0, 0.0]], tips, inner])
    ring = [0] + [i for k in range(lobes) for i in ([1 + k, 1 + lobes + k] if k < lobes - 1 else [1 + k])]
    faces = [[0, ring[k], ring[k + 1]] for k in range(1, len(ring) - 1)]
    return points, np.array(faces), np.stack([0.5 + 0.5 * points[:, 1] / half, points[:, 0]], 1)


# ---- trees of leaves and twigs ---------------------------------------------------------------------------------------------------------------------------

@dataclasses.dataclass(frozen=True)
class Tree:
    """An ordinary tree. Lengths in metres at the size it is drawn at; heights as shares of the tree."""
    height: float
    radius: float
    trunk: float                               # radius at the foot
    crown: tuple                               # where it starts and ends
    shape: object                              # radius of the crown at each height, as a share
    cushions: tuple | None                     # the clouds that make the crown: how many, radius, flatness, skin, under (see grow.clouds)
    twigs: int                                 # that carry the leaves
    twig: float                                # length of the longest
    leaf: object                               # function(chance) -> list of shapes
    size: float                                # length of a leaf shape
    each: int                                  # leaf shapes on a twig
    area: float                                # square metres of leaf in a shape, for the shade
    colour: tuple
    young: tuple                               # colour where the light is
    wood: tuple = (0.46, 0.41, 0.36)
    places: int = 1500                         # that the branches reach for
    step: float = 0.24
    sight: float = 2.0
    kill: float = 0.40
    pull: float = 0.10
    stem: float = 0.8                          # how far up the trunk can be followed
    branches: float = 0.3                      # height of the lowest branch
    lean: float = 0.05
    wander: float = 0.05
    hollow: float = 0.0
    rough: float = 0.25
    level: float = 0.25                        # leaves held flat
    lift: float = 0.25                         # leaves that reach up
    droop: float = 0.0
    bend: float = 0.6
    knots: float = 0.02
    draw: float = 0.007                        # thinnest wood that is drawn
    fork: int = 0                              # main limbs that leave the trunk at its top


def swing(height, axis, phase):
    """How the wind moves a point of a plant: UV1."""
    def of(points, _=None):
        beside = points - axis(points[:, 1])
        away = np.hypot(beside[:, 0], beside[:, 2])
        turn = (0.5 + 0.35 * phase(unit(beside + [0.0, 1e-6, 0.0]))) % 1.0
        up = np.clip(points[:, 1] / height, 0.0, 1.2)
        return np.stack([turn, 0.010 * height * up ** 1.7 + 0.016 * away * np.clip(2.0 * up, 0.0, 1.0)], 1)
    return of


def _limbs(chance, trunk, t, high):
    """The trunk opens into limbs that go straight to the light: parasols and old olives."""
    base, points, parent = len(trunk.points) - 1, [trunk.points], [trunk.parent]
    for way in np.linspace(0, 2 * np.pi, t.fork, endpoint=False) + chance.uniform(0, 6.0) + chance.uniform(-0.3, 0.3, t.fork):
        n = max(3, int(0.8 * t.radius / t.step))
        out = np.linspace(0, 1, n + 1)[1:, None]
        reach, rise = 0.60 * t.radius * chance.uniform(0.6, 1.1), 0.60 * (high - trunk.points[base][1]) * chance.uniform(0.8, 1.15)
        limb = trunk.points[base] + out ** 1.15 * reach * np.array([np.cos(way), 0.0, np.sin(way)]) + out ** 0.85 * rise * UP + 0.05 * t.radius * np.sin(4.0 * out + way) * grow.around(chance, 1)
        start = sum(map(len, points))
        points.append(limb)
        parent.append(np.r_[base, np.arange(start, start + n - 1)])
    return grow.Wood(np.concatenate(points), np.concatenate(parent)), base


def tree(chance, t):
    """An ordinary tree: a trunk, a crown made of clouds, branches that reach into them, twigs that fill them, leaves on the twigs."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    low, high = t.crown[0] * t.height, t.crown[1] * t.height
    trunk = grow.stem(chance, max(t.stem * t.height, low), t.step, t.lean, t.wander)
    centre = grow.Wood(trunk.points.copy(), trunk.parent)
    axis = lambda y: np.stack([np.interp(y, centre.points[:, 1], centre.points[:, 0]), y, np.interp(y, centre.points[:, 1], centre.points[:, 2])], 1)
    follow = lambda places: axis(places[:, 1]) + places * [1.0, 0.0, 1.0]
    if t.cushions:
        many, size, flat, skin, under = t.cushions
        centres, sizes = grow.crown(chance, 6 * many, low + 0.5 * size * flat, high - 0.8 * size * flat, max(t.radius - 0.7 * size, 0.1), t.shape, t.hollow, t.rough), size * chance.uniform(0.65, 1.25, many)
        spread = [0]                                                                                 # clouds keep their distance from each other
        for _ in range(many - 1):
            spread.append(int(np.argmax(np.min([np.linalg.norm((centres - centres[k]) * [1.0, 1.6, 1.0], axis=1) for k in spread], 0))))
        centres = follow(centres[spread])
        places, spots = grow.clouds(chance, t.places, centres, 0.8 * sizes, flat), grow.clouds(chance, t.twigs, centres, sizes, flat, skin, under)
    else:
        places, spots = (follow(grow.crown(chance, count, low, high, t.radius * share, t.shape, hollow, t.rough)) for count, share, hollow in ((t.places, 0.85, 0.0), (t.twigs, 1.0, t.hollow)))
    first = int(np.searchsorted(trunk.points[:, 1], t.branches * t.height))
    if t.fork:
        trunk, first = _limbs(chance, trunk, t, high)
    wood = grow.reach(trunk, places, t.step, t.sight, t.kill, chance, (0.0, t.pull, 0.0), 0.16, first)
    grow.thicken(wood, 0.0045, foot=t.trunk)
    lines = grow.runs(wood)
    grow.smoothed(wood, lines)
    if t.droop:
        hang = lambda points: -t.droop * t.radius * np.clip(np.hypot(*(points - axis(points[:, 1]))[:, [0, 2]].T) / t.radius, 0, 1.5)[:, None] ** 2 * UP
        spots = spots + hang(spots)
        wood.points = wood.points + hang(wood.points)
    move = swing(t.height, axis, grow.lumps(chance, 5, 0.8, 1.6))
    grow.bark(builder, wood, lines, t.wood, thinnest=t.draw, knots=t.knots, chance=chance, sway=move)

    # Twigs go from the nearest branch to their place; those that would be too long stop on the way.
    distance, near = cKDTree(wood.points[first:]).query(spots, workers=2)
    foot = wood.points[first:][near]
    spots = foot + (spots - foot) * np.minimum(1.0, t.twig / np.maximum(distance, 1e-3))[:, None]
    grow.spikes(builder, foot, spots, 0.0025 + 0.004 * np.minimum(distance, t.twig), t.wood, move)
    share = (np.arange(t.each) + chance.random((len(spots), t.each)) * 0.6 + 0.4) / t.each                # along the outer part
    at = (spots[:, None] + (foot - spots)[:, None] * (np.minimum(0.8, 1.2 * t.size * t.each / np.maximum(np.minimum(distance, t.twig), 0.05))[:, None] * (1.0 - share))[..., None]).reshape(-1, 3)
    ways = np.repeat(unit(spots - foot), t.each, 0)
    ways = unit(ways + 0.65 * grow.around(chance, len(at)) + [0.0, t.lift - t.droop, 0.0])
    shade = grow.Shade(at, t.area)(at)
    outward = unit(unit((at - axis(at[:, 1])) * [1.0, 0.0, 1.0] + UP * 1e-6) + UP * (0.25 + 1.1 * np.clip((at[:, 1:2] - low) / max(high - low, 0.1), 0, 1)))
    if t.cushions:
        # Each cloud is lit like a ball of its own: that is what gives a crown its relief from afar.
        outward = unit(outward + 0.9 * unit((at - centres[cKDTree(centres).query(at, workers=2)[1]]) * [1.0, 1.0 / flat, 1.0]))
    fresh = np.clip((shade - np.quantile(shade, 0.35)) / max(np.ptp(np.quantile(shade, [0.35, 0.95])), 0.05), 0.0, 1.0)[:, None] * chance.uniform(0.4, 1.0, (len(at), 1))
    colours = np.array(t.colour) * (1 - fresh) + np.array(t.young) * fresh
    shapes, frames, wave = t.leaf(chance), grow.bases(ways, chance, t.level), move(at)
    pick = chance.integers(len(shapes), size=len(at))
    for k, shape in enumerate(shapes):
        mine = pick == k
        grow.leaves(builder, shape, frames[mine], at[mine], t.size * chance.uniform(0.8, 1.2, mine.sum()), colours[mine], np.clip(0.06 + 1.0 * shade[mine], 0, 1), outward[mine], t.bend, wave[mine], chance=chance)
    return builder


def _dome(low=0.18, power=0.75):
    return lambda t: np.sin(np.pi * np.clip(low + (1.0 - low) * t, 0.0, 1.0) ** power) ** 0.62


def _hand(chance):
    """Four leaves of a plane tree on a twig."""
    return _joined([_placed(palm(0.55), [0.30 * k, 0, 0], [0.75, 0.66 * (-1) ** k, 0.1], [chance.normal() * 0.3, chance.normal() * 0.3, 1.0], 0.62) for k in range(4)])


def _some(shape, count=5):
    """Several of the same kind, so that no two neighbours are alike."""
    return lambda chance: [shape(chance) for _ in range(count)]


ALEPPO = Tree(12.0, 3.5, 0.15, (0.36, 1.0), _dome(0.14, 0.8), (46, 1.10, 0.62, 0.35, 0.45), 6400, 0.75, _some(lambda c: tuft(c, 11, 0.040)), 0.15, 2, 0.007, (0.30, 0.37, 0.17), (0.50, 0.58, 0.28), wood=(0.52, 0.44, 0.38), lean=0.10, wander=0.10, stem=0.86,
              branches=0.32, level=0.0, pull=0.14)
PARASOL = Tree(13.0, 4.9, 0.21, (0.68, 1.0), lambda t: np.where(t < 0.25, 0.62 + 1.5 * t, np.sqrt(np.clip(1.0 - ((t - 0.25) / 0.78) ** 2, 0, 1))), (52, 1.05, 0.60, 0.40, 0.30), 7400, 0.70, _some(lambda c: tuft(c, 11, 0.036)), 0.15, 2, 0.007, (0.24, 0.33, 0.15),
               (0.42, 0.52, 0.24), wood=(0.58, 0.47, 0.39), lean=0.05, wander=0.03, stem=0.58, branches=0.55, level=0.0, fork=7, rough=0.10, step=0.28, pull=0.06, places=2200)
OAK = Tree(7.0, 2.9, 0.16, (0.14, 1.0), _dome(0.22, 0.85), (40, 0.95, 0.85, 0.45, 0.8), 4300, 0.60, _some(lambda c: sprig(c, 3, 0.24, 0.46)), 0.17, 2, 0.012, (0.20, 0.26, 0.12), (0.38, 0.45, 0.22), wood=(0.42, 0.39, 0.35), stem=0.6, branches=0.14, lean=0.05, wander=0.12,
           level=0.45, step=0.20, sight=1.6, rough=0.32, bend=0.55)
OLIVE = Tree(5.0, 2.3, 0.19, (0.28, 1.0), _dome(0.24, 0.9), (30, 0.72, 0.9, 0.35, 0.9), 3600, 0.55, _some(lambda c: sprig(c, 4, 0.085, 0.46, 0.8)), 0.19, 2, 0.006, (0.39, 0.43, 0.33), (0.62, 0.66, 0.54), wood=(0.50, 0.47, 0.42), stem=0.24, branches=0.2, lean=0.08, wander=0.25,
             level=0.10, step=0.17, sight=1.5, fork=4, rough=0.3, knots=0.05, droop=0.06)
CYPRESS = Tree(11.0, 0.95, 0.14, (0.03, 1.0), lambda t: np.clip(np.minimum(4.5 * t + 0.35, 1.0) * np.clip(1.02 - t, 0, 1) ** 0.55, 0, 1), None, 6500, 0.60, _some(lambda c: tuft(c, 7, 0.10, 0.42, 0.45)), 0.25, 1, 0.022, (0.17, 0.23, 0.12), (0.31, 0.39, 0.20),
               wood=(0.45, 0.39, 0.33), hollow=0.55, stem=0.95, branches=0.02, lean=0.01, wander=0.01, level=0.0, lift=1.6, pull=1.0, places=1300, kill=0.28, step=0.20, sight=0.9, rough=0.14, bend=0.75)
PLANE = Tree(12.0, 4.4, 0.23, (0.26, 1.0), _dome(0.18, 0.85), (44, 1.25, 0.85, 0.40, 0.8), 4200, 0.75, _some(_hand), 0.36, 1, 0.05, (0.29, 0.39, 0.16), (0.49, 0.60, 0.27), wood=(0.66, 0.64, 0.55), stem=0.62, branches=0.24, lean=0.03, wander=0.05, level=0.55, step=0.27, rough=0.30)
EUCALYPTUS = Tree(14.0, 3.3, 0.20, (0.30, 1.0), _dome(0.12, 0.9), (36, 1.05, 0.95, 0.30, 0.9), 5200, 0.70, _some(lambda c: sprig(c, 4, 0.075, 0.62, 0.6)), 0.32, 2, 0.018, (0.36, 0.43, 0.31), (0.55, 0.60, 0.42), wood=(0.70, 0.64, 0.55), stem=0.85, branches=0.28, lean=0.06, wander=0.08,
                  level=0.0, lift=-0.4, droop=0.16, rough=0.35, step=0.25)


# ---- shrubs ----------------------------------------------------------------------------------------------------------------------------------------------

@dataclasses.dataclass(frozen=True)
class Bush:
    """Many stems from one foot."""
    height: float
    radius: float
    leaf: object
    size: float
    colour: tuple
    young: tuple
    count: int                                 # leaf shapes
    area: float
    skin: float = 0.55                         # share of the radius where the leaves start
    stems: int = 14
    wood: tuple = (0.42, 0.36, 0.30)
    rough: float = 0.25
    level: float = 0.3
    bend: float = 0.55
    upright: float = 0.5
    lobes: int = 4                             # domes that grow into each other: only a gardener makes balls
    flowers: tuple | None = None               # (shape, size, colour, how many)


def bush(chance, b):
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    bumps, phase = grow.lumps(chance, 7, 1.5, 4.0), grow.lumps(chance, 5, 0.8, 1.6)
    move = swing(b.height, lambda y: np.stack([0 * y, y, 0 * y], 1), phase)
    turn = np.arange(b.lobes) * 2.4 + chance.uniform(0, 6.0)
    centres = np.stack([np.cos(turn), 0 * turn, np.sin(turn)], 1) * b.radius * np.r_[0.10, chance.uniform(0.35, 0.60, b.lobes - 1)][:, None]
    girths = np.r_[chance.uniform(0.62, 0.78), chance.uniform(0.36, 0.62, b.lobes - 1)] * b.radius
    tops = np.r_[1.0, chance.uniform(0.45, 0.88, b.lobes - 1)] * b.height

    def dome(way, lobe, share=1.0):
        size = np.stack([girths[lobe], tops[lobe], girths[lobe]], 1)
        return centres[lobe] + size * way * (1.0 + b.rough * bumps(way + 0.7 * lobe[:, None]))[:, None] * np.asarray(share).reshape(-1, 1)

    def deep(points):
        """How far inside the other domes a point is: below 1 it is hidden."""
        return np.sort(np.stack([np.linalg.norm((points - centre) / [girth, top, girth], axis=1) for centre, girth, top in zip(centres, girths, tops)], 1), 1)[:, 0]

    # Stems first: from the foot to the skin of the dome.
    points, parent = [np.array([[0.0, -0.15, 0.0]])], [np.array([-1])]
    for k in range(b.stems):
        way = unit(grow.around(chance, 1) * [1.0, 0.0, 1.0] * chance.uniform(0.2, 1.1) + UP * chance.uniform(0.35, 1.1))
        tip, n = dome(way, np.array([k % b.lobes]), 0.92)[0], max(4, int(b.height / 0.12))
        s = np.linspace(0.0, 1.0, n + 1)[1:, None]
        line = [0.0, -0.15, 0.0] + (tip - [0.0, -0.15, 0.0]) * (s * [1.0, 0.0, 1.0] + s ** 0.75 * UP) + 0.04 * b.radius * np.cumsum(chance.normal(size=(n, 3)), 0) / np.sqrt(n)
        first = sum(map(len, points))
        points.append(line)
        parent.append(np.r_[0, np.arange(first, first + n - 1)])
    wood = grow.thicken(grow.Wood(np.concatenate(points), np.concatenate(parent)), 0.0045)
    grow.bark(builder, wood, grow.runs(wood), b.wood, thinnest=0.004, flare=0.0, sides=(3, 6), sway=move)

    def on_skin(count, inner):
        many = 3 * count
        way = grow.around(chance, many)
        way[:, 1] = np.abs(way[:, 1]) - 0.12
        way, lobe = unit(way), chance.choice(b.lobes, many, p=girths * tops / (girths * tops).sum())
        at = dome(way, lobe, inner + (1.0 - inner) * np.cbrt(chance.random(many)))
        seen = np.argsort(deep(at) + 0.25 * chance.random(many) < 0.62 * inner + 0.12, kind="stable")[:count]
        return way[seen], at[seen] + UP * 0.10 * tops[lobe[seen]][:, None]

    way, at = on_skin(b.count, b.skin)
    shade = grow.Shade(at, b.area, cell=max(0.08, 0.09 * b.radius))(at, far=1.4 * b.radius)
    fresh = np.clip((shade - np.quantile(shade, 0.35)) / 0.45, 0, 1)[:, None] * chance.uniform(0.4, 1.0, (b.count, 1))
    colours = np.array(b.colour) * (1 - fresh) + np.array(b.young) * fresh
    shapes, wave = b.leaf(chance), move(at)
    frames = grow.bases(way * (1 - b.upright) + UP * b.upright + 0.45 * grow.around(chance, b.count), chance, b.level)
    pick = chance.integers(len(shapes), size=b.count)
    for k, shape in enumerate(shapes):
        mine = pick == k
        grow.leaves(builder, shape, frames[mine], at[mine], b.size * chance.uniform(0.75, 1.2, mine.sum()), colours[mine], np.clip(0.10 + 0.95 * shade[mine], 0, 1), unit(way[mine] + 0.3 * UP), b.bend, wave[mine], chance=chance)
    if b.flowers:
        shape, size, colour, count = b.flowers
        way, at = on_skin(count, 0.93)
        grow.leaves(builder, shape(chance), grow.bases(way + 0.4 * grow.around(chance, count), chance), at, size * chance.uniform(0.7, 1.2, count), colour, 0.95, unit(way + 0.3 * UP), 0.5, move(at), chance=chance, uneven=0.08)
    return builder


def _petals(chance, count=5, half=0.35):
    return _joined([_placed(leaf(half, 0.05, -0.1), [0, 0, 0], [0.35, np.cos(a), np.sin(a)], [1.0, 0.0, 0.0], 1.0) for a in np.linspace(0, 2 * np.pi, count, endpoint=False)])


LENTISK = Bush(1.9, 1.45, lambda c: [sprig(c, 4, 0.20, 0.42, 0.85) for _ in range(5)], 0.17, (0.22, 0.29, 0.13), (0.42, 0.50, 0.22), 3000, 0.012, rough=0.34, level=0.35, lobes=6)
ROSEMARY = Bush(0.80, 0.62, lambda c: [tuft(c, 13, 0.055, 0.55, 0.9) for _ in range(5)], 0.13, (0.30, 0.36, 0.25), (0.47, 0.53, 0.38), 1500, 0.006, skin=0.45, upright=0.75, level=0.0, rough=0.35, lobes=5, flowers=(_petals, 0.016, (0.55, 0.53, 0.75), 160))
CISTUS = Bush(0.75, 0.70, lambda c: [sprig(c, 3, 0.22, 0.45, 0.8) for _ in range(5)], 0.12, (0.36, 0.42, 0.24), (0.53, 0.58, 0.36), 1300, 0.008, level=0.4, flowers=(_petals, 0.028, (0.86, 0.62, 0.74), 40))
BROOM = Bush(1.5, 0.95, lambda c: [tuft(c, 11, 0.012, 0.28, 0.6) for _ in range(5)], 0.55, (0.33, 0.42, 0.18), (0.48, 0.57, 0.26), 900, 0.010, skin=0.15, upright=0.80, level=0.0, rough=0.35, lobes=3, flowers=(_petals, 0.024, (0.93, 0.79, 0.16), 420))
SPURGE = Bush(0.55, 0.50, lambda c: [tuft(c, 14, 0.090, 1.1, 0.35) for _ in range(5)], 0.085, (0.42, 0.50, 0.26), (0.64, 0.70, 0.30), 1100, 0.006, skin=0.7, upright=0.4, level=0.0, rough=0.20, lobes=5)
OLEANDER = Bush(2.3, 1.25, lambda c: [sprig(c, 5, 0.085, 0.50, 0.65) for _ in range(5)], 0.26, (0.27, 0.36, 0.17), (0.43, 0.52, 0.25), 2000, 0.016, skin=0.35, upright=0.65, level=0.1, rough=0.30, flowers=(_petals, 0.034, (0.90, 0.45, 0.58), 260))
BOUGAINVILLEA = Bush(1.7, 1.6, lambda c: [sprig(c, 4, 0.30, 0.36, 0.9) for _ in range(5)], 0.15, (0.27, 0.36, 0.16), (0.42, 0.52, 0.22), 1700, 0.011, skin=0.5, rough=0.40, flowers=(lambda c: _petals(c, 3, 0.45), 0.045, (0.80, 0.13, 0.48), 2600))


# ---- palms and what else has no twigs ----------------------------------------------------------------------------------------------------------------------

def _trunk(chance, builder, height, foot, top, colour, wander, move, rings=0.0):
    trunk = grow.stem(chance, height, 0.12 if rings else 0.4, 0.03, wander)
    t = np.clip(trunk.points[:, 1] / height, 0, 1)
    trunk.radius = foot + (top - foot) * t ** 0.6
    if rings:
        trunk.radius = trunk.radius * (1.0 + rings * (np.arange(len(t)) % 2))
    grow.bark(builder, trunk, [np.arange(len(t))], colour, flare=0.18, knots=0.02, chance=chance, sway=move, sides=(12, 16))
    return trunk.points[-1]


def _frond(length, pairs, leaflet, half, arch, lift, chance, fold=0.55, bare=0.16):
    """A feather: its spine and its leaflets, as one shape per frond. x outwards, z up."""
    s = np.linspace(0.0, 1.0, 14)
    angle = lift - arch * s ** 1.5
    step = np.stack([np.cos(angle), 0 * s, np.sin(angle)], 1) * length / (len(s) - 1)
    spine = np.concatenate([[[0.0, 0.0, 0.0]], np.cumsum(0.5 * (step[1:] + step[:-1]), 0)])
    wide = 0.030 * length / 3.5 * (1.0 - 0.85 * s)[:, None]
    side = np.array([0.0, 1.0, 0.0])
    points = np.concatenate([spine - wide * side, spine + wide * side, spine - [0, 0, 0.02]])
    n = len(s)
    strip = [[k, k + 1, n + k] for k in range(n - 1)] + [[k + 1, n + k + 1, n + k] for k in range(n - 1)]
    parts = [(points, np.array(strip), np.full((len(points), 2), (0.5, 0.05)))]
    shape = blade(half / leaflet)
    for k in range(pairs):
        u = bare + (1.0 - bare) * (k + 0.5) / pairs
        at = np.array([np.interp(u, s, spine[:, c]) for c in range(3)])
        along = unit(np.array([np.interp(u, s, step[:, c]) for c in range(3)]))
        up = np.cross(along, side)
        size = leaflet * np.sin(np.pi * np.clip(0.18 + 0.80 * u, 0, 1)) ** 0.6 * chance.uniform(0.85, 1.1)
        for sign in (-1.0, 1.0):
            way = 0.60 * along + sign * np.cos(fold) * side + np.sin(fold) * up + 0.10 * chance.normal(size=3) - [0, 0, 0.25 * u]
            parts.append(_placed(shape, at, way, up, size))
    return _joined(parts)


def date(chance, height=7.0):
    """Canary Island date palm: a thick trunk and a great ball of feathers."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    move = swing(height, lambda y: np.stack([0 * y, y, 0 * y], 1), grow.lumps(chance, 5, 0.8, 1.6))
    head = _trunk(chance, builder, height, 0.40, 0.36, (0.50, 0.42, 0.33), 0.03, move, rings=0.10)
    count = 96
    for k in range(count):
        t = k / (count - 1)                                                                           # the first ones are the oldest, and hang
        turn, lift = 2.39996 * k, -0.75 + 2.15 * t ** 0.9
        shape = _frond(chance.uniform(3.7, 4.4) * (0.8 + 0.2 * np.sin(np.pi * t)), 62, 0.52, 0.021, 1.20 - 0.45 * t, 0.0, chance)
        way = np.array([np.cos(turn) * np.cos(lift), np.sin(lift), np.sin(turn) * np.cos(lift)])
        up = unit(np.cross(np.cross(way, UP), way) + 1e-9)
        frames = np.stack([way, np.cross(up, way), up])[None]
        old = np.clip(1.0 - 3.2 * t, 0.0, 1.0)
        colour = np.array([0.36, 0.43, 0.20]) * (1 - old) + np.array([0.56, 0.47, 0.30]) * old
        at = head + UP * (0.10 + 0.28 * t) + way * [0.22, 0.1, 0.22]
        grow.leaves(builder, shape, frames, at[None], 1.0, colour, 0.45 + 0.55 * np.clip(t * 1.6, 0, 1), unit(way * [1, 0.4, 1] + 0.8 * UP)[None], 0.35, move(at[None]), chance=chance, uneven=0.06)
    return builder


def fan(chance, height=11.0):
    """Washingtonia: a thin tall trunk, round leaves with fingers, a skirt of dead ones."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    move = swing(height, lambda y: np.stack([0 * y, y, 0 * y], 1), grow.lumps(chance, 5, 0.8, 1.6))
    head = _trunk(chance, builder, height, 0.24, 0.13, (0.55, 0.47, 0.38), 0.05, move)
    parts = []
    for a in np.linspace(-1.95, 1.95, 34):
        out, across, far = np.array([np.cos(a), np.sin(a), 0.0]), np.array([-np.sin(a), np.cos(a), 0.0]), 1.0 - 0.10 * abs(a)
        fold = 0.05 * (-1.0) ** len(parts) * UP[[0, 2, 1]]
        middle, end = 0.62 * far * out + fold, far * 0.86 * out - [0, 0, chance.uniform(0.18, 0.34)]
        points = np.array([[0.0, 0.0, 0.0], middle - 0.040 * across, middle + 0.040 * across, end])
        parts.append((points, np.array([[0, 1, 2], [1, 3, 2]]), np.array([[0.5, 0.0], [0.0, 0.6], [1.0, 0.6], [0.5, 1.0]])))
    shape = _joined(parts)
    stalk = (np.array([[-1.0, -0.018, 0.0], [-1.0, 0.018, 0.0], [0.0, 0.012, 0.0], [0.0, -0.012, 0.0]]), np.array([[0, 1, 2], [0, 2, 3]]), np.full((4, 2), (0.5, 0.05)))
    for k in range(76):
        t = k / 75
        turn, lift = 2.39996 * k, -1.35 + 2.60 * t
        way = unit(np.array([np.cos(turn) * np.cos(lift), np.sin(lift), np.sin(turn) * np.cos(lift)]))
        up = unit(np.cross(np.cross(way, UP), way) + 1e-9)
        roll = chance.normal() * 0.45
        up = np.cos(roll) * up + np.sin(roll) * np.cross(way, up)
        dead = float(t < 0.30)
        size = chance.uniform(0.85, 1.05) * (0.75 if dead else 1.0)
        at = head + UP * (-0.9 * (0.30 - t) / 0.3 if dead else 0.22 * t) + way * size * (0.35 if dead else 1.0)
        colour = (0.55, 0.46, 0.33) if dead else (0.40, 0.49, 0.22)
        grow.leaves(builder, _joined([shape, stalk]), np.stack([way, np.cross(up, way), up])[None], at[None], size, colour, 0.35 + 0.6 * t, unit(way * [1, 0.3, 1] + 0.7 * UP)[None], 0.35, move(at[None]), chance=chance, uneven=0.08)
    return builder


def agave(chance, radius=0.85):
    """A rosette of thick leaves with a channel."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    for k in range(34):
        t = k / 33                                                                                    # outside first
        turn, lift, size = 2.39996 * k, 0.12 + 1.25 * t ** 0.8, radius * (1.0 - 0.35 * t) * chance.uniform(0.9, 1.1)
        s = np.linspace(0, 1, 9)
        half = 0.085 * (np.sin(np.pi * np.clip(0.22 + 0.78 * s, 0, 1)) ** 0.8) * (1 - s ** 6) + 0.002
        bend = lift + 0.25 * s - 0.55 * (1 - t) * s ** 2
        out, up = np.concatenate([[0], np.cumsum(np.cos(bend[:-1]) / 8)]), np.concatenate([[0], np.cumsum(np.sin(bend[:-1]) / 8)])
        middle = np.stack([out, 0 * s, up - 0.045 * np.sin(np.pi * s) ** 0.5], 1)
        left, right, under = np.stack([out, -half, up], 1), np.stack([out, half, up], 1), np.stack([out, 0 * s, up - 0.10 * (1 - s) - 0.05 * np.sin(np.pi * s) ** 0.5], 1)
        points, n = np.concatenate([left, middle, right, under]), 9
        band = lambda a, b: [f for i in range(n - 1) for f in ([a * n + i, a * n + i + 1, b * n + i], [a * n + i + 1, b * n + i + 1, b * n + i])]
        faces, uv = np.array(band(1, 0) + band(2, 1) + band(0, 3) + band(3, 2)), np.stack([np.repeat([0.0, 0.5, 1.0, 0.5], n), np.tile(s, 4)], 1)
        way = np.array([np.cos(turn), 0.0, np.sin(turn)])
        grow.leaves(builder, (points, faces, uv), np.stack([way, np.cross(UP, way), UP])[None], (0.05 * way)[None], size, (0.44, 0.54, 0.47), 0.5 + 0.5 * (1 - abs(2 * t - 1) ** 2), unit(way + UP * (0.4 + t))[None], 0.15, None, chance=chance, uneven=0.05, closed=True)
    return builder


def pear(chance):
    """Prickly pear: pads that grow out of pads."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    a, b = np.meshgrid(np.linspace(0, 2 * np.pi, 13), np.linspace(-np.pi / 2, np.pi / 2, 7), indexing="ij")
    ball = np.stack([0.5 - 0.5 * np.cos(a) * np.cos(b), 0.34 * np.sin(a) * np.cos(b), 0.055 * np.sin(b)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(12), np.arange(6), indexing="ij")
    c = (i * 7 + j).reshape(-1)
    pad = (ball, np.concatenate([np.stack([c, c + 7, c + 1], 1), np.stack([c + 1, c + 7, c + 8], 1)]), np.stack([0.5 + ball[:, 1], ball[:, 0]], 1), unit((ball - [0.5, 0.0, 0.0]) / np.array([0.5, 0.34, 0.055]) ** 2))
    grown = [(np.array([chance.uniform(-0.3, 0.3), -0.04, chance.uniform(-0.3, 0.3)]), unit(np.array([chance.normal() * 0.4, 1.0, chance.normal() * 0.4])), 0.36, 0) for _ in range(6)]
    k = 0
    while k < len(grown) and len(grown) < 95:
        at, way, size, age = grown[k]
        k += 1
        side = unit(np.cross(way, grow.around(chance, 1)[0]))
        face = np.cross(way, side)
        grow.leaves(builder, pad, np.stack([way, side, face])[None], at[None], size, (0.40, 0.50, 0.30), np.clip(0.45 + 0.35 * at[1], 0, 1), unit(at * [1, 0, 1] + UP * 0.5)[None], 0.0, None, chance=chance, uneven=0.06, closed=True)
        if age < 4:
            for _ in range(chance.integers(1, 4)):
                angle = chance.uniform(-1.0, 1.0)
                edge = at + size * (0.5 * way + 0.5 * np.cos(angle) * way + 0.32 * np.sin(angle) * side)
                grown.append((edge, unit(np.cos(angle) * way + 0.9 * np.sin(angle) * side + 0.35 * chance.normal() * face + 0.35 * UP), size * chance.uniform(0.78, 0.98), age + 1))
    return builder


def grass(chance, height, radius, count, half, colour, tip, bow=0.5, ears=0):
    """A tuft: blades of two joints that fan out from a narrow foot; some with ears."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    turn, away = chance.uniform(0, 2 * np.pi, count), np.sqrt(chance.random(count))
    foot = np.stack([0.35 * radius * away * np.cos(turn), np.full(count, -0.02), 0.35 * radius * away * np.sin(turn)], 1)
    lean = turn + chance.normal(0, 0.5, count)
    out, size = np.stack([np.cos(lean), 0 * lean, np.sin(lean)], 1), height * chance.uniform(0.40, 1.0, count) * (1.0 - 0.25 * away)
    open_, fall = (0.10 + 0.75 * away) * radius / height, bow * chance.uniform(0.2, 1.3, count) * (0.3 + away)
    side = np.stack([-np.sin(lean), 0 * lean, np.cos(lean)], 1) * half * chance.uniform(0.7, 1.2, (count, 1))
    middle = foot + size[:, None] * (0.55 * UP + (0.5 * open_ + 0.15 * fall)[:, None] * out)
    end = foot + size[:, None] * ((1.0 - 0.30 * np.minimum(fall, 1.6))[:, None] * UP + (open_ + 0.70 * fall)[:, None] * out)
    points = np.stack([foot - side, foot + side, middle - 0.8 * side, middle + 0.8 * side, end], 1)
    faces = np.array([[0, 1, 2], [1, 3, 2], [2, 3, 4]])
    colours = np.empty((count, 5, 4))
    shift = np.exp(0.14 * chance.normal(size=(count, 1)))
    for k, t in enumerate((0.0, 0.0, 0.55, 0.55, 1.0)):
        colours[:, k, :3] = (np.array(colour) * (1 - t) + np.array(tip) * t) * shift
        colours[:, k, 3] = 0.42 + 0.58 * t
    normals = np.repeat(unit(0.55 * out + UP)[:, None], 5, 1)
    uv = np.tile(np.array([[0, 0], [1, 0], [0.1, 0.55], [0.9, 0.55], [0.5, 1.0]]), (count, 1))
    phase = chance.random(count)
    wave = np.stack([np.repeat(phase, 5), np.repeat(size, 5) * np.tile([0.0, 0.0, 0.05, 0.05, 0.16], count)], 1)
    builder.add("Leaf", points.reshape(-1, 3), normals.reshape(-1, 3), [uv, wave], (np.arange(count)[:, None, None] * 5 + faces[None]).reshape(-1, 3), np.clip(colours, 0, 1).reshape(-1, 4))
    if ears:
        pick = np.argsort(-size)[:ears]                                                             # the tallest ones flower
        grow.leaves(builder, tuft(chance, 7, 0.13, 0.30, 0.9), grow.bases(unit(end[pick] - middle[pick]), chance), end[pick], 0.050 * chance.uniform(0.7, 1.2, ears), tip, 1.0, unit(out[pick] + UP), 0.6, np.stack([phase[pick], size[pick] * 0.16], 1), chance=chance)
    return builder


def meadow(chance, radius, items):
    """What covers a piece of ground: tufts and herbs next to each other. Items: (how many, function(chance) -> builder)."""
    out, spots = Builder((0.0, 0.0, 0.0), uvs=2), []
    for count, make in items:
        kinds = [make(chance).mesh("") for _ in range(min(3, count))]
        for k in range(count):
            for _ in range(12):                                                                     # not two on the same spot
                turn, away = chance.uniform(0, 2 * np.pi), radius * np.sqrt(chance.random())
                spot = np.array([away * np.cos(turn), away * np.sin(turn)])
                if all(np.hypot(*(spot - other)) > 0.32 * radius for other in spots[-40:]):
                    break
            spots.append(spot)
            mesh, size, angle = kinds[k % len(kinds)], chance.uniform(0.65, 1.15) * (1.0 - 0.25 * away / radius), chance.uniform(0, 2 * np.pi)
            c, s = np.cos(angle), np.sin(angle)
            matrix = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
            colours = mesh.colours / 255.0 * [*np.exp(chance.normal(0, 0.08, 3) + chance.normal(0, 0.10)), 1.0]
            for name, faces in mesh.parts.items():
                out.add(name, mesh.positions @ matrix.T * size + [spot[0], 0.0, spot[1]], mesh.normals @ matrix.T, [mesh.uvs[0], mesh.uvs[1] * [1.0, size]], faces, np.clip(colours, 0, 1))
    return out


def weeds(chance, radius, count, size, colour, young, half=0.30, flower=None):
    """Broad leaves close to the ground."""
    builder = Builder((0.0, 0.0, 0.0), uvs=2)
    turn, away = 2.39996 * np.arange(count), radius * np.sqrt((np.arange(count) + 0.5) / count) * chance.uniform(0.6, 1.1, count)
    at = np.stack([away * np.cos(turn), 0.06 * size + 0.55 * size * chance.random(count) * np.clip(1.0 - away / radius, 0.0, 1.0) ** 0.7, away * np.sin(turn)], 1)
    way = unit(np.stack([np.cos(turn), chance.uniform(0.15, 0.9, count) * (1.2 - away / radius), np.sin(turn)], 1) + 0.4 * grow.around(chance, count))
    share = chance.random((count, 1))
    grow.leaves(builder, sprig(chance, 2, half, 0.6, 0.9), grow.bases(way, chance, 0.6), at, size * chance.uniform(0.7, 1.2, count), np.array(colour) * (1 - share) + np.array(young) * share, 0.45 + 0.5 * (away / radius), unit(way * 0.4 + UP), 0.6,
                np.stack([chance.random(count), np.full(count, 0.006)], 1), chance=chance)
    if flower:
        many, colour, tall = flower
        spots = np.stack([chance.uniform(-radius, radius, many), tall * chance.uniform(0.6, 1.0, many), chance.uniform(-radius, radius, many)], 1)
        grow.leaves(builder, _petals(chance), grow.bases(np.tile(UP, (many, 1)) + 0.4 * grow.around(chance, many), chance), spots, 0.020, colour, 1.0, np.tile(UP, (many, 1)), 0.5, np.stack([chance.random(many), np.full(many, 0.012)], 1), chance=chance)
        stalks = np.stack([spots - [0.002, 0, 0], spots + [0.002, 0, 0], spots * [0.85, 0, 0.85]], 1).reshape(-1, 3)
        builder.add("Leaf", stalks, np.tile(UP, (3 * many, 1)), [np.full((3 * many, 2), 0.5), np.zeros((3 * many, 2))], np.arange(3 * many).reshape(-1, 3), np.tile([0.36, 0.45, 0.22, 0.7], (3 * many, 1)))
    return builder


# ---- all of them -----------------------------------------------------------------------------------------------------------------------------------------

def _sized(t, share, **changes):
    """The same kind of tree at another size: leaves stay as big as they are."""
    return dataclasses.replace(t, height=t.height * share, radius=t.radius * share, trunk=t.trunk * share ** 1.3, twigs=int(t.twigs * min(share, 1.15) ** 2), places=int(t.places * min(share, 1.0) ** 2), **changes)


def _dry(chance, height):
    return grass(chance, height, 0.45 * height, 74, 0.0030, (0.47, 0.42, 0.26), (0.74, 0.66, 0.45), 0.45, ears=14 if height > 0.3 else 0)


def _green(chance, height):
    return grass(chance, height, 0.55 * height, 84, 0.0036, (0.27, 0.33, 0.14), (0.46, 0.53, 0.25), 0.8)


def _herb(chance):
    if chance.random() < 0.5:
        return weeds(chance, 0.15, 26, 0.10, (0.28, 0.35, 0.16), (0.43, 0.51, 0.24))
    return weeds(chance, 0.17, 22, 0.085, (0.32, 0.38, 0.20), (0.47, 0.54, 0.28), flower=(7, [(0.90, 0.83, 0.30), (0.88, 0.86, 0.82), (0.72, 0.58, 0.80)][chance.integers(3)], 0.22))


# Name of each drawing: what makes it. The number after the last _ tells the shapes of a kind apart.
PLANTS = {
    "aleppo_0": lambda c: tree(c, ALEPPO), "aleppo_1": lambda c: tree(c, dataclasses.replace(ALEPPO, lean=0.20, radius=3.9, height=11.0)), "aleppo_2": lambda c: tree(c, _sized(ALEPPO, 1.2, cushions=(54, 1.20, 0.62, 0.35, 0.45), lean=0.06)),
    "aleppo_3": lambda c: tree(c, _sized(ALEPPO, 0.58, cushions=(26, 0.80, 0.75, 0.3, 0.6), crown=(0.14, 1.0), branches=0.12)),
    "parasol_0": lambda c: tree(c, PARASOL), "parasol_1": lambda c: tree(c, _sized(PARASOL, 0.8, lean=0.09, cushions=(38, 1.0, 0.65, 0.4, 0.3))),
    "oak_0": lambda c: tree(c, OAK), "oak_1": lambda c: tree(c, dataclasses.replace(OAK, height=6.4, radius=3.2, lean=0.10)), "oak_2": lambda c: tree(c, _sized(OAK, 0.6, cushions=(20, 0.75, 0.85, 0.4, 0.8))),
    "olive_0": lambda c: tree(c, OLIVE), "olive_1": lambda c: tree(c, dataclasses.replace(OLIVE, fork=3, lean=0.15)), "olive_2": lambda c: tree(c, dataclasses.replace(OLIVE, height=4.3, radius=2.5, fork=5)),
    "cypress_0": lambda c: tree(c, CYPRESS), "cypress_1": lambda c: tree(c, dataclasses.replace(CYPRESS, height=8.5, radius=0.85, twigs=5000, places=1000)),
    "plane_0": lambda c: tree(c, PLANE), "plane_1": lambda c: tree(c, _sized(PLANE, 0.8, cushions=(32, 1.10, 0.85, 0.4, 0.8))),
    "eucalyptus_0": lambda c: tree(c, EUCALYPTUS), "eucalyptus_1": lambda c: tree(c, dataclasses.replace(EUCALYPTUS, height=11.5, radius=3.0, lean=0.12)),
    "date_0": lambda c: date(c), "date_1": lambda c: date(c, 4.6), "fan_0": lambda c: fan(c), "fan_1": lambda c: fan(c, 7.5),
    "lentisk_0": lambda c: bush(c, LENTISK), "lentisk_1": lambda c: bush(c, dataclasses.replace(LENTISK, height=1.5, radius=1.5)), "lentisk_2": lambda c: bush(c, dataclasses.replace(LENTISK, height=2.4, radius=1.2, count=3400)),
    "rosemary_0": lambda c: bush(c, ROSEMARY), "rosemary_1": lambda c: bush(c, dataclasses.replace(ROSEMARY, height=0.65, radius=0.75)), "cistus_0": lambda c: bush(c, CISTUS), "broom_0": lambda c: bush(c, BROOM),
    "broom_1": lambda c: bush(c, dataclasses.replace(BROOM, height=1.2, flowers=None)), "spurge_0": lambda c: bush(c, SPURGE), "oleander_0": lambda c: bush(c, OLEANDER), "bougainvillea_0": lambda c: bush(c, BOUGAINVILLEA),
    "agave_0": lambda c: agave(c), "agave_1": lambda c: agave(c, 0.55), "pear_0": lambda c: pear(c),
    "tuft_0": lambda c: _dry(c, 0.42), "tuft_1": lambda c: _green(c, 0.24), "tuft_2": lambda c: _herb(c),
    "dry_0": lambda c: meadow(c, 0.85, [(9, lambda c: _dry(c, 0.34)), (5, lambda c: _dry(c, 0.52)), (3, _herb)]), "dry_1": lambda c: meadow(c, 0.85, [(12, lambda c: _dry(c, 0.24)), (4, lambda c: _green(c, 0.20)), (4, _herb)]),
    "mixed_0": lambda c: meadow(c, 0.85, [(6, lambda c: _dry(c, 0.36)), (8, lambda c: _green(c, 0.24)), (5, _herb)]), "mixed_1": lambda c: meadow(c, 0.85, [(3, lambda c: _dry(c, 0.55)), (7, lambda c: _green(c, 0.30)), (6, _herb)]),
    "green_0": lambda c: meadow(c, 0.85, [(14, lambda c: _green(c, 0.20)), (6, _herb)]), "green_1": lambda c: meadow(c, 0.85, [(10, lambda c: _green(c, 0.28)), (8, _herb)]),
}


def draw(name):
    """One plant: glb.Mesh."""
    return PLANTS[name](np.random.default_rng(zlib.crc32(name.encode()))).mesh(f"SM_{name}")


def size(mesh):
    """Height of a plant and radius of the circle that covers as much ground as its leaves."""
    points = mesh.positions[np.unique(mesh.parts["Leaf"])]
    cell = max(0.02, 0.04 * np.ptp(points[:, 0]))
    covered = len(np.unique(np.floor(points[:, [0, 2]] / cell), axis=0)) * cell ** 2
    return float(np.quantile(points[:, 1], 0.998)), float(np.sqrt(covered / np.pi))


def _make(name):
    mesh = draw(name)
    return name, glb.write(OUT / f"SM_{name}.glb", [mesh]), mesh.triangles, *size(mesh)


def run():
    with concurrent.futures.ProcessPoolExecutor(4) as pool:
        made = list(pool.map(_make, PLANTS))
    table = OUT / "plants.json"
    table.write_text(json.dumps({name: {"height": round(height, 3), "radius": round(radius, 3), "triangles": triangles} for name, _, triangles, height, radius in made}, indent=1), encoding="utf-8")
    print(f"plants: {len(made)} drawings, {sum(one[2] for one in made) / 1e6:.2f} million triangles, {sum(one[1].stat().st_size for one in made) / 1e6:.0f} MB")
    return [one[1] for one in made] + [table]
