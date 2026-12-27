"""Everything that lights the streets at night: where each light is, how strong, and which ground it reaches.

Those beside the road and in the tunnels come from street.py, those of the quays from harbour.py. The other streets of the towns get theirs here: first along the streets of the survey of IGN,
then against the edge of the paved ground that is left, which is that of Monaco. Only the nearest become lights of the engine; all the others are computed by Lamps.hlsl, which finds them in the pictures made here.

lamps.bin: rows of 11 numbers: place (x, y, z), candelas, colour (red, green, blue), cosines of the outer and inner edge of the cone (-2 where it shines all around), metres that it reaches,
and 1 for what shines by day as well + 2 for what may become a light of the engine.
T_Lamps: numbers, four bytes each. For every cell of 16 m, how many lights reach it and where their list starts; below, the lists: two numbers for each light, see `_words`.
T_LampLand: what stands in the way of the light. Red and green: height of the ground and of the houses; blue: which share of the light on the ground they let through.
SM_Lights: a small square for each light, so that the towns shine from the other side of the bay.
SM_Glitter: four corners for each light that the sea can mirror.
"""
import dataclasses

import numpy as np
from PIL import Image
from scipy import ndimage

from . import canopy, frame, glb, harbour, ign, relief, sea, street
from .city import Instances

FOLDER = frame.IMPORT / "world/lamps"
CELL = 16.0                                     # metres
COLUMNS, ROWS = int((frame.X1 - frame.X0) / CELL), int((frame.Z1 - frame.Z0) / CELL)
LAND = (2048, 1024)                             # pixels of T_LampLand: 4.25 by 5 metres
APART = 23.0                                    # metres between two lamps of a town, at least


@dataclasses.dataclass(frozen=True)
class Kind:
    candelas: float
    colour: tuple
    outer: float                                # cosines, measured from straight down
    inner: float
    reach: float                                # metres
    height: float                               # of the light above the foot of the piece
    ahead: float = 0.0                          # metres in front of it
    side: float = 0.0                           # candelas that leave the cone on all sides: what makes a lamp visible from afar, and shine in a wet road
    always: bool = False                        # shines by day
    real: bool = True                           # may become a light of the engine


# The numbers of Street.hlsl, in this order. A lamp of 8 m gives 23 lux at its foot and about 10 on average over a street, as French towns ask for.
KINDS = {
    "lamp": Kind(1500.0, (1.0, 0.83, 0.61), 0.25, 0.77, 34.0, 8.0, 1.7, side=160.0),
    "lantern": Kind(220.0, (1.0, 0.75, 0.50), -2.0, -2.0, 17.0, 3.6),
    "tunnel_light": Kind(1800.0, (1.0, 0.90, 0.75), 0.175, 0.70, 20.0, -0.15, side=60.0, always=True),
    "pedestal": Kind(14.0, (1.0, 0.90, 0.72), -2.0, -2.0, 6.0, 0.91, real=False),
}
NAMES = list(KINDS)


def _ahead(rows):
    """The way that pieces look, [n, 2]."""
    x, y, z, w = rows[:, 3:7].T
    return np.stack([2.0 * (x * z + w * y), 1.0 - 2.0 * (x * x + y * y)], 1)


def _rows(name):
    path = frame.IMPORT / f"world/instances/{name}.bin"
    return np.fromfile(path, "<f4").reshape(-1, 14).astype(float) if path.exists() else np.zeros((0, 14))


class Room:
    """Keeps lamps APART: the first to come keeps its room."""

    def __init__(self, places):
        self.size, self.taken = APART / np.sqrt(2.0), {}
        for x, z in places:
            self.take(x, z)

    def take(self, x, z):
        self.taken.setdefault((int(x // self.size), int(z // self.size)), []).append((x, z))

    def free(self, x, z):
        i, j = int(x // self.size), int(z // self.size)
        return all((x - a) ** 2 + (z - b) ** 2 >= APART ** 2 for di in range(-2, 3) for dj in range(-2, 3) for a, b in self.taken.get((i + di, j + dj), ()))


def avenues(room):
    """Lamps along the streets of the towns, on one side of each, and lanterns along their stairs and lanes: a list of (kind, x, z, way it looks)."""
    shut = ndimage.binary_dilation(canopy.built(), iterations=1) | np.asarray(relief.water()) | (canopy.from_road() <= 13.0)
    out = []
    for line, facts in ign.streets():
        wide = facts["largeur_de_chaussee"] or (2.0 if facts["nature"] == "Escalier" else 4.0)
        if not facts["urbain"] or facts["fictif"] or facts["position_par_rapport_au_sol"] != "0" or facts["nature"] not in ("Route à 1 chaussée", "Route à 2 chaussées", "Rond-point", "Escalier"):
            continue
        name, step = ("lamp", 28.0) if wide >= 4.0 else ("lantern", 24.0)
        steps = np.hypot(*np.diff(line, axis=0).T)
        along = np.concatenate([[0.0], np.cumsum(steps)])
        for at in np.arange(min(6.0, along[-1] / 2), along[-1], step):
            k = min(int(np.searchsorted(along, at, "right")) - 1, len(steps) - 1)
            way = (line[k + 1] - line[k]) / max(steps[k], 1e-6)
            middle = line[k] + way * (at - along[k])
            for side in (1.0, -1.0):
                out_of = side * np.array([-way[1], way[0]])
                x, z = middle + out_of * (0.5 * wide + 0.6)
                i, j = int(round(x - frame.X0)), int(round(z - frame.Z0))
                if 0 <= j < shut.shape[0] and 0 <= i < shut.shape[1] and not shut[j, i]:
                    if room.free(x, z):
                        room.take(x, z)
                        out.append((name, x, z, -out_of))
                    break
    return out


def squares(room, chance):
    """Lamps for the paved ground that no other light reaches, in the same form."""
    free = canopy.paved() & ~ndimage.binary_dilation(canopy.built()) & ~np.asarray(relief.water()) & (canopy.from_road() > 13.0)
    labels, count = ndimage.label(free)
    free &= np.append(0, np.bincount(labels.ravel())[1:])[labels] > 500                              # neither courtyards nor terraces
    inside = ndimage.distance_transform_edt(free)
    wide = ndimage.maximum_filter(inside, 15)
    south, east = np.gradient(ndimage.gaussian_filter(inside, 2.0))
    row, column = np.where((inside >= 1.0) & (inside <= 2.3) & (wide >= 2.2))
    pick, out = chance.permutation(len(row)), []
    for j, i in zip(row[pick], column[pick]):
        x, z = frame.X0 + float(i), frame.Z0 + float(j)
        if room.free(x, z):
            room.take(x, z)
            way = np.array([east[j, i], south[j, i]])
            out.append(("lantern" if wide[j, i] < 3.2 else "lamp", x, z, way / max(np.hypot(*way), 1e-6)))
    return out


def lights(pieces):
    """Rows of lamps.bin and the kind of each, from the pieces that carry a light: {kind: rows of placements}."""
    out, numbers = [], []
    for number, (name, kind) in enumerate(KINDS.items()):
        rows = pieces.get(name, np.zeros((0, 14)))
        place = rows[:, :3] + [0.0, kind.height, 0.0]
        place[:, [0, 2]] += kind.ahead * _ahead(rows)
        if name == "tunnel_light":
            # Two lines of lights under the vault: each pair counts as one.
            place = place.reshape(-1, 2, 3).mean(1)
        out.append(np.concatenate([place, np.broadcast_to([kind.candelas, *kind.colour, kind.outer, kind.inner, kind.reach, kind.always + 2.0 * kind.real], (len(place), 8))], 1))
        numbers.append(np.full(len(place), number))
    return np.concatenate(out), np.concatenate(numbers)


def _words(place, kind, middle):
    """Eight bytes for one light in the list of a cell: x and z against the middle of the cell (12 bits each, 32 to a metre), kind; height (16 bits, centimetres from 10 m below the sea), two bytes free."""
    x, z = (np.clip(np.round((place[:, k] - middle[:, m]) * 32.0 + 2048.0), 0, 4095).astype(int) for k, m in ((0, 0), (2, 1)))
    y = np.clip(np.round((place[:, 1] + 10.0) * 100.0), 0, 65535).astype(int)
    return np.stack([x & 255, (x >> 8) | ((z >> 8) << 4), z & 255, kind, y >> 8, y & 255, 0 * x, 0 * x], 1).astype(np.uint8)


def cells(rows, kind):
    """The picture T_Lamps: ROWS lines of cells (how many, start of the list in three bytes), then the lists."""
    reach = rows[:, 9]
    pairs = []
    for k in range(len(rows)):
        x, z, r = rows[k, 0] - frame.X0, rows[k, 2] - frame.Z0, reach[k]
        i, j = np.meshgrid(np.arange(max(0, int((x - r) // CELL)), min(COLUMNS - 1, int((x + r) // CELL)) + 1), np.arange(max(0, int((z - r) // CELL)), min(ROWS - 1, int((z + r) // CELL)) + 1))
        dx, dz = x - np.clip(x, i * CELL, (i + 1) * CELL), z - np.clip(z, j * CELL, (j + 1) * CELL)
        near = np.hypot(dx, dz) < r
        cell = (j * COLUMNS + i)[near]
        pairs.append(np.stack([cell, np.full(len(cell), k), np.hypot(dx, dz)[near] / r], 1))
    pairs = np.concatenate(pairs)
    pairs = pairs[np.lexsort((pairs[:, 2], pairs[:, 0]))]                                            # the nearest first
    cell, lamp = pairs[:, 0].astype(int), pairs[:, 1].astype(int)
    count = np.bincount(cell, minlength=COLUMNS * ROWS)
    start = np.concatenate([[0], np.cumsum(count)[:-1]])
    middle = np.stack([frame.X0 + (cell % COLUMNS + 0.5) * CELL, frame.Z0 + (cell // COLUMNS + 0.5) * CELL], 1)
    head = np.stack([count, start >> 16, (start >> 8) & 255, start & 255], 1).astype(np.uint8).reshape(ROWS, COLUMNS, 4)
    words = _words(rows[lamp, :3], kind[lamp], middle).reshape(-1, 4)
    words = np.concatenate([words, np.zeros((-len(words) % COLUMNS, 4), np.uint8)]).reshape(-1, COLUMNS, 4)
    assert count.max() < 256
    return np.concatenate([head, words]), count


def _received(kind, away, up):
    """Lux on level ground, `away` = metres to the light along the ground, `up` = height of the light. The engine computes its lights with the same formulas."""
    square = away ** 2 + up ** 2
    cosine = np.where(up > 0.0, up / np.sqrt(square), 0.0)
    cone = np.clip((cosine - kind.outer) / (kind.inner - kind.outer), 0.0, 1.0) ** 2 if kind.outer > -1.0 else 1.0
    return kind.candelas * cone * cosine / square * np.clip(1.0 - (square / kind.reach ** 2) ** 2, 0.0, 1.0) ** 2


def _solid():
    """What stops light: height of the ground, of the sea and of the houses, every metre."""
    ground, water = np.asarray(relief.ground())[::2, ::2], np.asarray(relief.water())
    walls = ndimage.binary_erosion(canopy.built(), border_value=1)
    return np.where(walls, np.nan_to_num(np.asarray(relief.surface()), nan=-99.0), np.where(water, 0.0, ground)).astype(np.float32)


def _pixel(v, start, count):
    return np.clip(np.round(v - start).astype(int), 0, count - 1)


def land(rows, kind, solid):
    """The picture T_LampLand. Trees are left out: from above nobody knows what is below their leaves."""
    ground, water = np.asarray(relief.ground())[::2, ::2], np.asarray(relief.water())
    rows_at, columns_at = (lambda v: _pixel(v, frame.Z0, solid.shape[0])), (lambda v: _pixel(v, frame.X0, solid.shape[1]))
    width, height = LAND
    wide, tall = (frame.X1 - frame.X0) / width, (frame.Z1 - frame.Z0) / height
    x, z = frame.X0 + (np.arange(width) + 0.5) * wide, frame.Z0 + (np.arange(height) + 0.5) * tall
    whole, seen = np.zeros((height, width), np.float32), np.zeros((height, width), np.float32)
    share = np.linspace(0.04, 0.96, 24)[:, None, None]
    for row, number in zip(rows, kind):
        one = KINDS[NAMES[number]]
        if one.always or not one.real:
            continue
        i0, i1 = np.searchsorted(x, [row[0] - one.reach, row[0] + one.reach])
        j0, j1 = np.searchsorted(z, [row[2] - one.reach, row[2] + one.reach])
        there = np.ix_(rows_at(z[j0:j1]), columns_at(x[i0:i1]))
        foot = np.where(water[there], 0.0, ground[there])
        dx, dz = x[None, i0:i1] - row[0], z[j0:j1, None] - row[2]
        light = _received(one, np.hypot(dx, dz), row[1] - foot)
        a, b = row[0] + share * dx, row[2] + share * dz
        way = row[1] + share * (foot + 0.3 - row[1])
        free = (solid[rows_at(b), columns_at(a)] < way + 0.25).all(0)
        whole[j0:j1, i0:i1] += light
        seen[j0:j1, i0:i1] += light * free
    out = np.where(whole > 1e-4, seen / np.maximum(whole, 1e-4), 1.0)
    # Walls take the value of the ground in front of them.
    every = np.ix_(rows_at(z), columns_at(x))
    house = canopy.built()[every]
    near = ndimage.distance_transform_edt(house, return_distances=False, return_indices=True)
    out = np.round(np.clip(out[tuple(near)], 0.0, 1.0) * 255.0).astype(int)
    # The lowest point of each pixel: a street between two houses stays open. Two centimetres to the number, from 10 m below the sea.
    low = ndimage.minimum_filter(solid, (int(np.ceil(tall)), int(np.ceil(wide))))[every]
    low = np.clip(np.round((low + 10.0) * 50.0), 0, 65535).astype(int)
    return np.stack([low >> 8, low & 255, out, 0 * out], -1).astype(np.uint8)


def _fans(rows, kind, chance):
    """Four corners in the same place for each light, told apart by UV0; UV1 = (kind, a number drawn once for each)."""
    middle = np.round(rows[:, :3].mean(0))
    corner = np.tile(np.array([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]), (len(rows), 1))
    # A little apart, or the engine takes the triangles for nothing and leaves them out.
    place = np.repeat(rows[:, :3] - middle, 4, 0) + 0.01 * np.stack([corner[:, 0], 0 * corner[:, 0], corner[:, 1]], 1)
    faces = (np.array([[0, 2, 1], [0, 3, 2]])[None] + 4 * np.arange(len(rows))[:, None, None]).reshape(-1, 3)
    return place, corner, np.stack([np.repeat(kind, 4), np.repeat(chance, 4)], 1), faces, tuple(middle)


def points(rows, kind):
    """The mesh SM_Lights. The lights of the tunnels are never seen from afar."""
    seen = rows[:, 10] != 3.0
    place, corner, own, faces, middle = _fans(rows[seen], kind[seen], np.random.default_rng(77).random(len(rows))[seen])
    return glb.Mesh("SM_Lights", place, np.broadcast_to([0.0, 1.0, 0.0], place.shape), [corner, own], {"Halo": faces}, None, middle)


def columns(rows, kind, solid):
    """The mesh SM_Glitter. Vertex colours: in which of sixteen directions nothing stands between a light and the water, one bit each (red, green), and the room that the wind has there (blue)."""
    water, room = np.asarray(relief.water()), sea.room()
    shore = ndimage.distance_transform_edt(~water)
    at = lambda grid, x, z: grid[_pixel(z, frame.Z0, grid.shape[0]), _pixel(x, frame.X0, grid.shape[1])]
    close = np.flatnonzero((rows[:, 10] != 3.0) & (at(shore, rows[:, 0], rows[:, 2]) < 90.0) & (rows[:, 1] < 60.0))
    turn, far, share = np.arange(16) * np.pi / 8.0, np.arange(8.0, 160.0, 4.0), np.linspace(0.05, 0.97, 24)[:, None, None]
    dx, dz = np.cos(turn)[:, None] * far, np.sin(turn)[:, None] * far
    kept, paint = [], []
    for k in close:
        x, y, z = rows[k, :3]
        wet = at(water, x + dx, z + dz)
        free = wet & (at(solid, x + share * dx, z + share * dz) < y * (1.0 - share) + 0.2).all(0)
        good = (free.sum(1) >= 4) & (free.sum(1) >= 0.4 * wet.sum(1))
        if good.any():
            bits = int((good << np.arange(16)).sum())
            there = np.argwhere(free)
            wind = sea.CELL
            kept.append(k)
            paint.append((bits & 255, bits >> 8, int(255 * np.mean([room[_pixel((z + dz[a, b]) / wind, frame.Z0 / wind, room.shape[0]), _pixel((x + dx[a, b]) / wind, frame.X0 / wind, room.shape[1])] for a, b in there[::5]])), 255))
    place, corner, own, faces, middle = _fans(rows[kept], kind[kept], np.random.default_rng(77).random(len(rows))[kept])
    return glb.Mesh("SM_Glitter", place, np.broadcast_to([0.0, 1.0, 0.0], place.shape), [corner, own], {"Glitter": faces}, np.repeat(np.array(paint, np.uint8), 4, 0), middle)


def run(out=frame.IMPORT / "world"):
    chance = np.random.default_rng(2027)
    ground, more, poles = np.asarray(relief.ground()), Instances(), Instances()
    road = {"lamp": _rows("street_lamp"), "lantern": _rows("street_lantern")}
    quay = _rows("quay_lamp")
    room = Room(np.concatenate([road["lamp"], road["lantern"], quay])[:, [0, 2]])
    trunks = [(row[0], row[1], row[2]) for row in quay]
    for name, x, z, way in avenues(room) + squares(room, chance):
        y = float(relief.at(ground, np.array([x]), np.array([z]))[0])
        more.add(name, (x, y, z), way, (1.0, 1.0, 1.0), chance)
        trunks.append((x, y, z))
    near = canopy.from_road()
    for x, y, z in trunks:
        if near[int(round(z - frame.Z0)), int(round(x - frame.X0))] < 45.0:                           # what a car can run into
            poles.add("trunk", (x, y, z), (0.0, 1.0), (1.0, 1.0, 1.0), chance, (0.09, 3.0, 0.09))
    files = [*more.write(out / "instances", "town"), *poles.write(out / "instances", "poles")]
    rows, kind = lights({"lamp": np.concatenate([road["lamp"], quay, _rows("town_lamp")]), "lantern": np.concatenate([road["lantern"], _rows("town_lantern")]),
                         "tunnel_light": _rows("street_tunnel_light"), "pedestal": _rows("quay_pedestal")})
    FOLDER.mkdir(parents=True, exist_ok=True)
    rows.astype("<f4").tofile(FOLDER / "lamps.bin")
    picture, count = cells(rows, kind)
    Image.fromarray(picture, "RGBA").save(FOLDER / "T_Lamps.png")
    solid = _solid()
    Image.fromarray(land(rows, kind, solid), "RGBA").save(FOLDER / "T_LampLand.png")
    glb.write(FOLDER / "SM_Lights.glb", [points(rows, kind)])
    mirrored = columns(rows, kind, solid)
    glb.write(FOLDER / "SM_Glitter.glb", [mirrored])
    print(f"lamps: {len(rows)}: " + ", ".join(f"{name} {(kind == k).sum()}" for k, name in enumerate(NAMES)) + f"; up to {count.max()} reach one place, {count[count > 0].mean():.1f} on average; picture {picture.shape[1]} x {picture.shape[0]}; the sea mirrors {len(mirrored.positions) // 4}")
    return [*files, *(FOLDER / name for name in ("lamps.bin", "T_Lamps.png", "T_LampLand.png", "SM_Lights.glb", "SM_Glitter.glb"))]


assert street and harbour                       # their code decides what is lit: a change there makes this step run again
