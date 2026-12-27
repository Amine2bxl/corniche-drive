"""Plants in their places: the trees that the laser has found, scrub on the slopes, grass beside the road, herbs at the foot of the walls. Placements of the drawings of plants.py."""
import json

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

from . import canopy, frame, glb, ign, layout, plants, relief, terrain
from .layout import DROP, OPEN, TUNNEL, WALL
from .sweep import Builder, unit

HEADROOM = 4.4               # metres over the road that no leaf may hang into
GRASS, SLOPE = 13.0, 48.0    # metres beside the road where grass is drawn blade by blade: thick, then thinner and thinner
TOUCH = 45.0                 # trunks that a car can reach, see terrain.TOUCH
SEED = 20

# How likely each kind is: height and radius in metres, `town` 0 to 1, `up` metres above the sea, `slim` height by width. Between two values, a slope.
_ramp = lambda v, low, high: np.clip((v - low) / (high - low), 0.0, 1.0)
TREES = {
    "aleppo": lambda h, r, town, up, slim: _ramp(h, 2.5, 6.0) * (1.0 - 0.75 * town) * (1.0 - 0.6 * _ramp(up, 500.0, 700.0)),
    "parasol": lambda h, r, town, up, slim: _ramp(h, 7.0, 10.0) * _ramp(r, 2.5, 4.0) * (0.22 + 0.55 * town) * (1.0 - _ramp(up, 200.0, 330.0)),
    "oak": lambda h, r, town, up, slim: 1.2 * (1.0 - _ramp(h, 7.0, 12.0)) * (1.0 - 0.6 * town),
    "olive": lambda h, r, town, up, slim: 0.75 * (1.0 - _ramp(h, 5.0, 7.0)) * (1.0 - _ramp(up, 380.0, 480.0)),
    "cypress": lambda h, r, town, up, slim: 3.0 * _ramp(slim, 1.7, 2.6) * _ramp(h, 4.0, 6.0) + 0.05 * _ramp(h, 6.0, 8.0),
    "plane": lambda h, r, town, up, slim: 0.6 * town * _ramp(h, 6.0, 8.0) * _ramp(r, 2.0, 3.0),
    "eucalyptus": lambda h, r, town, up, slim: 0.16 * _ramp(h, 10.0, 13.0) * (1.0 - _ramp(up, 120.0, 200.0)),
    "date": lambda h, r, town, up, slim: _ramp(h, 3.5, 5.0) * (1.0 - _ramp(h, 10.0, 13.0)) * _ramp(r, 1.8, 2.6) * (0.03 + 0.30 * town) * (1.0 - _ramp(up, 90.0, 160.0)),
    "fan": lambda h, r, town, up, slim: _ramp(h, 6.0, 8.0) * (1.0 - _ramp(h, 16.0, 20.0)) * (1.0 - _ramp(r, 2.4, 3.6)) * (0.02 + 0.35 * town) * (1.0 - _ramp(up, 90.0, 160.0)),
}
SHRUBS = {
    "lentisk": lambda h, r, town, up, slim: 1.0 + 1.5 * _ramp(h, 1.2, 1.8) + 0.0 * r,
    "rosemary": lambda h, r, town, up, slim: 0.7 * (1.0 - _ramp(h, 0.8, 1.2)) * (1.0 - 0.6 * town),
    "cistus": lambda h, r, town, up, slim: 0.6 * (1.0 - _ramp(h, 0.9, 1.3)) * (1.0 - 0.8 * town),
    "broom": lambda h, r, town, up, slim: 0.55 * _ramp(h, 0.7, 1.1) * (1.0 - _ramp(h, 1.9, 2.4)) * (1.0 - 0.8 * town),
    "spurge": lambda h, r, town, up, slim: 0.5 * (1.0 - _ramp(h, 0.6, 1.0)) * (1.0 - 0.8 * town),
    "oleander": lambda h, r, town, up, slim: 1.6 * town * _ramp(h, 1.0, 1.6) * (1.0 - _ramp(up, 250.0, 350.0)),
    "bougainvillea": lambda h, r, town, up, slim: 0.9 * town * _ramp(h, 0.9, 1.4) * (1.0 - _ramp(up, 200.0, 300.0)),
    "agave": lambda h, r, town, up, slim: 0.12 * (1.0 - _ramp(h, 0.7, 1.0)) * (1.0 - _ramp(up, 120.0, 220.0)),
    "pear": lambda h, r, town, up, slim: 0.10 * _ramp(h, 0.6, 0.9) * (1.0 - _ramp(h, 1.3, 1.7)) * (1.0 - _ramp(up, 100.0, 180.0)) * (1.0 - 0.5 * town),
}
FREE = {"aleppo": 0.36, "parasol": 0.68, "oak": 0.14, "olive": 0.28, "cypress": 0.03, "plane": 0.26, "eucalyptus": 0.28, "date": 0.45, "fan": 0.80}     # share of the height below the lowest leaves
_photo = []                  # blurred over a small and a large crown
CORE = {"aleppo": 0.15, "parasol": 0.21, "oak": 0.16, "olive": 0.19, "cypress": 0.14, "plane": 0.23, "eucalyptus": 0.20, "date": 0.40, "fan": 0.22}     # radius of the trunk at the size it is drawn at


def patches(chance, size, count):
    """Smooth random numbers over the whole map, one map for each kind: plants of a kind stand together."""
    shape = [int(np.ceil(side / size)) + 2 for side in (frame.Z1 - frame.Z0, frame.X1 - frame.X0)]
    fields = ndimage.gaussian_filter(chance.normal(size=(count, *shape)), (0, 1.0, 1.0))
    return fields / fields.std()


def choose(rules, h, r, town, up, x, z, chance, grove):
    """Kind of each plant: number in the order of `rules`."""
    weights = np.stack([np.broadcast_to(rule(h, r, town, up, h / np.maximum(2.0 * r, 0.3)), h.shape) for rule in rules.values()], 1) + 1e-6
    fields = patches(chance, grove, len(rules))
    weights = weights * np.exp(0.9 * np.stack([relief.at(field, x, z, grove) for field in fields], 1))
    total = np.cumsum(weights, 1)
    return (chance.random(len(h))[:, None] * total[:, -1:] > total).sum(1)


def tints(kind, seen):
    """What the photograph says about each plant, compared with the others of its kind: 1 on average."""
    out = np.ones_like(seen)
    for one in np.unique(kind):
        mine = kind == one
        out[mine] = (seen[mine] / np.maximum(np.median(seen[mine], 0), 1e-3)) ** 0.55
    light = out @ np.array([0.2126, 0.7152, 0.0722])
    hue = np.clip(out / light[:, None], 0.75, 1.3)
    return hue * np.clip(light, 0.62, 1.45)[:, None]


def seen_colours(x, z, r):
    """Mean colour of the aerial photograph over each crown, linear."""
    if not _photo:
        picture = (relief.mosaic(ign.PHOTO) / 255.0).astype(np.float32) ** 2.2
        _photo.extend(np.stack([ndimage.gaussian_filter(picture[..., c], wide) for c in range(3)], -1) for wide in (0.8, 1.8))
    j, i = np.round(z - frame.Z0).astype(int), np.round(x - frame.X0).astype(int)
    return np.where(r[:, None] > 2.2, _photo[1][j, i], _photo[0][j, i])


class Beside:
    """Where points are with regard to the road."""

    def __init__(self, x, z):
        self.road = road = layout.get()
        self.distance, self.station = cKDTree(np.stack([road.x, road.z], 1)).query(np.stack([x, z], 1), workers=4)
        lateral = (x - road.x[self.station]) * road.rx[self.station] + (z - road.z[self.station]) * road.rz[self.station]
        self.right = lateral > 0
        self.kind, self.edge, self.wall = self.pick("kind"), self.pick("edge"), self.pick("wall")
        # Beyond the ends of a bend, the way straight to the road counts.
        self.out = np.where(self.distance < 60.0, np.abs(lateral), self.distance) - self.edge
        self.town = road.town[self.station]

    def pick(self, name):
        left, right = self.road.sides
        return np.where(self.right, getattr(right, name)[self.station], getattr(left, name)[self.station])

    def buried(self, y):
        """Whether something at this height would stand in the tube of a tunnel instead of on the hill above it."""
        return (self.kind == TUNNEL) & (self.out < 1.0) & (y < self.road.y[self.station] + layout.TUBE + 0.5)

    def moved(self, x, z, by):
        """Points pushed away from the road by some metres."""
        sign = np.where(self.right, 1.0, -1.0) * by
        return x + self.road.rx[self.station] * sign, z + self.road.rz[self.station] * sign


def ground_at(x, z):
    """Heights of the ground as it is drawn, and its direction there."""
    ground, _ = terrain.shaped()
    height = relief.at(ground, x, z)
    east, south = relief.at(ground, x + 0.5, z) - relief.at(ground, x - 0.5, z), relief.at(ground, x, z + 0.5) - relief.at(ground, x, z - 0.5)
    return height, unit(np.stack([-east, np.ones_like(height), -south], 1))


def rows(x, y, z, yaw, scale, tint, chance, up=None):
    """Placements as city.Instances writes them. Up: direction that a plant stands in, straight up if None."""
    half = 0.5 * yaw
    turn = np.stack([0 * half, np.sin(half), 0 * half, np.cos(half)], 1)
    if up is not None:
        lean = np.stack([up[:, 2], 0 * half, -up[:, 0], 1.0 + up[:, 1]], 1)                            # the shortest turn from straight up to there
        lean /= np.linalg.norm(lean, axis=1, keepdims=True)
        turn = np.stack([lean[:, 3] * turn[:, 0] + lean[:, 0] * turn[:, 3] + lean[:, 1] * turn[:, 2] - lean[:, 2] * turn[:, 1], lean[:, 3] * turn[:, 1] - lean[:, 0] * turn[:, 2] + lean[:, 1] * turn[:, 3] + lean[:, 2] * turn[:, 0],
                         lean[:, 3] * turn[:, 2] + lean[:, 0] * turn[:, 1] - lean[:, 1] * turn[:, 0] + lean[:, 2] * turn[:, 3], lean[:, 3] * turn[:, 3] - lean[:, 0] * turn[:, 0] - lean[:, 1] * turn[:, 1] - lean[:, 2] * turn[:, 2]], 1)
    return np.concatenate([np.stack([x, y, z], 1), turn, scale, tint, chance.random((len(x), 1))], 1).astype("<f4")


def fitted(names, kind, h, r, sizes, chance):
    """(name of the drawing, scale) for each plant: the shape of its kind that has to be stretched the least."""
    which, scale = np.empty(len(h), object), np.empty((len(h), 3))
    for number, name in enumerate(names):
        mine = np.where(kind == number)[0]
        shapes = [shape for shape in sizes if shape.rsplit("_", 1)[0] == name]
        tall, wide = np.array([[sizes[shape]["height"], sizes[shape]["radius"]] for shape in shapes]).T
        up, across = h[mine, None] / tall, r[mine, None] / wide
        best = np.argmin(np.abs(np.log(across / up)) + 0.5 * np.abs(np.log(up)) + 0.25 * chance.random((len(mine), len(shapes))), 1)
        up, across = up[np.arange(len(mine)), best], across[np.arange(len(mine)), best]
        across = np.clip(across, 0.75 * up, 1.35 * up)
        which[mine] = np.array(shapes, object)[best]
        scale[mine] = np.stack([across, up, across], 1)
    return which, scale


def trees(sizes, chance):
    """The trees of canopy.tops() around the road: {drawing: rows}, and the trunks that a car can run into."""
    j, i, h = canopy.tops()
    near = canopy.from_road()[j, i] < canopy.REACH + 20.0
    j, i, h = j[near], i[near], h[near]
    r = 1.10 * canopy.crowns(j, i, h, canopy.REACH + 20.0)
    keep = (h >= np.where(canopy.from_road()[j, i] < canopy.CLOSE, 2.2, 3.0)) & (canopy.from_road()[j, i] < canopy.REACH)
    j, i, h, r = j[keep], i[keep], h[keep], np.clip(r[keep], 0.5, 0.75 * h[keep] + 0.6)
    x, z = frame.X0 + i + chance.uniform(-0.35, 0.35, len(j)), frame.Z0 + j + chance.uniform(-0.35, 0.35, len(j))
    colours = seen_colours(x, z, r)

    side = Beside(x, z)
    # Leaves over the road belong to a tree beside it; what stands in the middle of it is a lorry or a lamp.
    least = np.select([side.kind == WALL, side.kind == DROP, side.kind == TUNNEL], [0.9, 1.0, -99.0], 0.55)
    push = np.clip(least - side.out, 0.0, None)
    keep = push < np.maximum(2.5, 0.8 * r)
    x, z = side.moved(x, z, push)
    row, column = np.round(z - frame.Z0).astype(int), np.round(x - frame.X0).astype(int)
    keep &= ~canopy.built()[row, column] & ~relief.water()[row, column]
    y, _ = ground_at(x, z)
    # Pushed away from one bend a tree can end up on the next.
    after = Beside(x, z)
    keep &= (after.out > least - 0.1) & ~after.buried(y)
    kind = choose(TREES, h, r, side.town * (side.distance < 120.0), y, x, z, chance, 45.0)
    names = list(TREES)
    # Low branches keep out of the way of cars, those of trees that stand below the road as well.
    free = y + np.array([FREE[name] for name in names])[kind] * h - after.road.y[after.station]
    room = np.where((free < HEADROOM) & (after.kind != TUNNEL), after.out + 0.4, 99.0)
    keep &= room > np.maximum(0.45 * r, 0.6)
    r = np.minimum(r, room)
    which, scale = fitted(names, kind, h, r, sizes, chance)
    # Where no drawing is as slender as it takes, the whole tree is smaller.
    scale *= np.minimum(1.0, room / (scale[:, 0] * np.array([sizes[name]["radius"] for name in which])))[:, None]
    out = _sorted(which[keep], rows(x[keep], y[keep] - 0.05, z[keep], chance.uniform(0, 2 * np.pi, keep.sum()), scale[keep], tints(kind[keep], colours[keep]), chance))
    hard = keep & (side.distance < TOUCH) & (h > 3.0)
    thick = np.array([CORE[name] for name in names])[kind] * scale[:, 1]
    trunks = rows(x[hard], y[hard], z[hard], 0 * x[hard], np.stack([thick, np.minimum(h, 4.0), thick], 1)[hard], np.ones((hard.sum(), 3)), chance)
    return out, trunks, dict(zip(*np.unique(np.array(names)[kind[keep]], return_counts=True)))


def _sorted(which, lines):
    return {name: lines[which == name] for name in np.unique(which)}


def scrub(sizes, chance):
    """What grows lower than a man on the slopes next to the road."""
    j, i, h = canopy.tops()
    close = canopy.from_road()[j, i] < canopy.SCRUB + 10.0
    crowns = cKDTree(np.stack([j, i], 1)[close & (h > 2.2)])
    tall = canopy.heights()
    row, column = np.where((tall > 0.0) & (tall < 2.6) & (canopy.from_road() < canopy.SCRUB))
    pick = chance.permutation(len(row))
    row, column = row[pick], column[pick]
    x, z, h = frame.X0 + column + chance.uniform(-0.5, 0.5, len(row)), frame.Z0 + row + chance.uniform(-0.5, 0.5, len(row)), np.clip(tall[row, column] * chance.uniform(0.8, 1.15, len(row)), 0.45, 2.6)
    # The first to come keeps its room: a bush every one and a half metres, more or less with its size.
    keep, cells = crowns.query(np.stack([z - frame.Z0, x - frame.X0], 1), workers=4)[0] > 0.9, {}
    for k in np.where(keep)[0]:
        room, cell = 0.75 + 0.45 * h[k], (int(x[k] // 2), int(z[k] // 2))
        if any((x[k] - a) ** 2 + (z[k] - b) ** 2 < room * room for u in (-1, 0, 1) for v in (-1, 0, 1) for a, b in cells.get((cell[0] + u, cell[1] + v), ())):
            keep[k] = False
        else:
            cells.setdefault(cell, []).append((x[k], z[k]))
    x, z, h = x[keep], z[keep], h[keep]
    r = h * chance.uniform(0.6, 1.0, len(h)) + 0.15
    side = Beside(x, z)
    row, column = np.round(z - frame.Z0).astype(int), np.round(x - frame.X0).astype(int)
    room = side.out - np.select([side.kind == WALL, side.kind == TUNNEL], [0.45, -99.0], 0.05)
    keep = (room > 0.45 * r) & ~canopy.built()[row, column] & (~canopy.paved()[row, column] | canopy.alive()[row, column])
    r = np.minimum(r, room)
    keep &= ~side.buried(ground_at(x, z)[0])
    x, z, h, r, town = x[keep], z[keep], h[keep], r[keep], side.town[keep]
    y, up = ground_at(x, z)
    kind = choose(SHRUBS, h, r, town, y, x, z, chance, 14.0)
    which, scale = fitted(list(SHRUBS), kind, h, r, sizes, chance)
    return _sorted(which, rows(x, y - 0.04, z, chance.uniform(0, 2 * np.pi, len(x)), scale, tints(kind, seen_colours(x, z, r)), chance, unit(up + 1.2 * np.array([0.0, 1.0, 0.0]))))


def grass(chance):
    """Meadows where the ground goes on beside the road, tufts and herbs along its edges and at the foot of its walls."""
    road, out = layout.get(), {}
    lines, kinds = [], []
    x, z = [], []
    for side in road.sides:
        every = np.arange(road.count)
        # Pieces of meadow of 1.7 m, further apart the further they are. What lies under the road is only seen from the next bend.
        start = np.select([side.kind == OPEN, side.kind == WALL], [0.0, 0.5], 1.2)
        for away in np.r_[np.arange(0.55, GRASS, 0.95), np.arange(GRASS, SLOPE, 1.6)]:
            share = 0.36 - 0.019 * away if away < GRASS else 0.20 * (1.0 - (away - GRASS) / (SLOPE - GRASS)) + 0.02
            q = every[(side.kind != TUNNEL) & (chance.random(road.count) < share * (1.0 - 0.75 * road.town) * np.where(side.kind == DROP, 0.45, 1.0))]
            px, pz = road.place(q, side.sign * (side.edge[q] + start[q] + away + chance.uniform(-0.5, 0.5, len(q)) * (1.0 if away < GRASS else 1.7)))
            x.append(px + road.tx[q] * chance.uniform(-0.25, 0.25, len(q)))
            z.append(pz + road.tz[q] * chance.uniform(-0.25, 0.25, len(q)))
        # Where asphalt and shoulder end, water and dust gather: something always grows there.
        q = every[(side.kind != TUNNEL) & (chance.random(road.count) < 0.20 * (1.0 - 0.85 * road.town))]
        lateral = side.edge[q] + np.select([side.kind[q] == WALL, side.kind[q] == DROP], [-0.05, -0.10], 0.0) + chance.uniform(-0.10, 0.03, len(q))
        px, pz = road.place(q, side.sign * lateral)
        low = side.level[q] - 0.01
        kinds.append(np.array(["tuft_0", "tuft_1", "tuft_2"], object)[chance.choice(3, len(q), p=(0.4, 0.25, 0.35))])
        size = chance.uniform(0.45, 1.05, (len(q), 1)) * np.ones(3)
        lines.append(rows(px, low, pz, chance.uniform(0, 2 * np.pi, len(q)), size, np.exp(chance.normal(0, 0.10, (len(q), 3))), chance))
    x, z = np.concatenate(x), np.concatenate(z)
    side = Beside(x, z)
    row, column = np.round(z - frame.Z0).astype(int), np.round(x - frame.X0).astype(int)
    y, up = ground_at(x, z)
    dark = canopy.heights()[row, column] > 2.5
    keep = (side.out > 0.45) & ~side.buried(y) & ~canopy.built()[row, column] & ~canopy.paved()[row, column] & ~relief.water()[row, column] & (up[:, 1] > 0.70) & (chance.random(len(x)) < np.where(dark, 0.35, np.where(canopy.alive()[row, column], 1.0, 0.45)))
    x, y, z, up, row, column = x[keep], y[keep], z[keep], up[keep], row[keep], column[keep]
    # Green where the infrared is strong and by the sea, dry on the slopes.
    moist = 0.6 * canopy.alive()[row, column] + 0.7 * relief.at(patches(chance, 22.0, 1)[0], x, z, 22.0) - 0.35 + 0.35 * chance.normal(size=len(x))
    family = np.select([moist > 0.75, moist > 0.05], ["green", "mixed"], "dry")
    kinds.append(np.array([f"{name}_{number}" for name, number in zip(family, chance.integers(2, size=len(x)))], object))
    colours = seen_colours(x, z, np.ones(len(x)))
    lines.append(rows(x, y - 0.01, z, chance.uniform(0, 2 * np.pi, len(x)), chance.uniform(0.75, 1.25, (len(x), 1)) * [1.0, 1.0, 1.0] * chance.uniform([1.0, 0.7, 1.0], [1.0, 1.25, 1.0], (len(x), 3)), tints(np.zeros(len(x), int), colours), chance, up))
    kinds, lines = np.concatenate(kinds), np.concatenate(lines)
    # Some of it is drawn further than the rest, see SCATTERED in the scripts of the editor: it gets thinner with distance and does not end at a line.
    far = lines[:, 13] < 0.42
    return _sorted(kinds[far], lines[far]), _sorted(kinds[~far], lines[~far])


def trunk():
    """What stops a car: a post one metre high and one metre in radius, stretched for each tree."""
    builder = Builder((0.0, 0.0, 0.0))
    angle = np.linspace(0.0, 2.0 * np.pi, 9)
    ring = np.stack([np.cos(angle), 0 * angle, np.sin(angle)], 1)
    for a, b in zip(ring[:-1], ring[1:]):
        builder.quad("Concrete", [b - [0, 0.3, 0], a - [0, 0.3, 0], a + [0, 1, 0], b + [0, 1, 0]])
        builder.add("Concrete", np.array([a, b, [0, 0, 0]]) + [0, 1, 0], np.tile([0.0, 1.0, 0.0], (3, 1)), [np.zeros((3, 2))], [[1, 0, 2]])
    return builder.mesh("COL_trunk")


def run(out=frame.IMPORT / "world"):
    sizes = json.loads((plants.OUT / "plants.json").read_text(encoding="utf-8"))
    made, folder = [], out / "instances"
    folder.mkdir(parents=True, exist_ok=True)
    found, trunks, counts = trees(sizes, np.random.default_rng(SEED))
    far, near = grass(np.random.default_rng(SEED + 2))
    groups = {"woods": found, "scrub": scrub(sizes, np.random.default_rng(SEED + 1)), "grass": far, "meadow": near, "touch": {"trunk": trunks}}
    for group, pieces in groups.items():
        for name, lines in pieces.items():
            path = folder / f"{group}_{name}.bin"
            lines.tofile(path)
            made.append(path)
    made.append(glb.write(out / "plants/COL_trunk.glb", [trunk()]))
    _photo.clear()
    print("woods: " + ", ".join(f"{sum(map(len, pieces.values()))} {group}" for group, pieces in groups.items()) + "; trees: " + ", ".join(f"{name} {count}" for name, count in sorted(counts.items(), key=lambda one: -one[1])))
    return made
