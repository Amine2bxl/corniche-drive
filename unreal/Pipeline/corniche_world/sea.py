"""The sea: a sheet that follows the shore inside the map and bends with the Earth out to 100 km, the colour of its shallows, and one picture of waves.

It is an opaque surface: nobody on these roads looks straight down into the water, and what the eye takes for transparency, the pale sand and the dark weed near the shore, is in the aerial photograph.
"""
import numpy as np
from PIL import Image
from scipy import ndimage

from . import far, frame, glb, ign, relief

SIZE = 512                                      # pixels of the picture of waves
LONG, SHORT = 3, 64                             # waves along one side of it, from the longest to the shortest
CHOP = 0.9                                      # how much the crests are pressed together
SLOPES, SQUARES, WASH = 4.0, 8.0, 32.0          # what the largest byte stands for: a slope, the square of a slope, metres to the shore (Shaders/Sea.hlsl)
WIDTH, HEIGHT = 4096, 2048                      # pixels of the picture of the shore, over the whole map
HARBOUR = np.array([0.0020, 0.0095, 0.0040], np.float32)    # light added to the colour of deep water between quays
CELL = 32                                       # metres of a cell of the sheet inside the map
PIECE = 1024                                    # metres of one mesh there
RIM = 100000.0                                  # end of the sheet: the horizon of an eye 780 m above the sea
MATERIAL = "Sea"


def waves():
    """Slopes of the water in red and green, their squares in blue, what is about to break in alpha; bytes [SIZE, SIZE, 4]. The wind blows to the right.

    Each octave of wavelengths has the same share of the slopes, as on a real sea (Phillips, 1958). The squares are there for the smaller versions of the picture: slopes cancel each other out in them, squares do not, and the difference is how rough the water looks from afar.
    """
    chance = np.random.default_rng(29)
    k = np.fft.fftfreq(SIZE) * SIZE
    v, u = np.meshgrid(k, k, indexing="ij")
    size = np.hypot(u, v)
    size[0, 0] = 1.0
    band = np.clip((size - LONG + 1.0) / 1.0, 0.0, 1.0) * np.clip((SHORT + 6.0 - size) / 6.0, 0.0, 1.0)
    along = 1.0 + 0.55 * (2.0 * (u / size) ** 2 - 1.0)                                              # more waves run with the wind than across it
    height = np.fft.fft2(chance.standard_normal((SIZE, SIZE))) * size ** -2.0 * band * np.sqrt(along)
    turn = 2j * np.pi / SIZE
    back = lambda spectrum: np.fft.ifft2(spectrum).real
    slope = np.sqrt((back(turn * u * height) ** 2 + back(turn * v * height) ** 2).mean())
    height /= slope
    # Crests are sharper than troughs: points move sideways towards them.
    du, dv = (back(-1j * axis / size * height) * CHOP * 0.17 for axis in (u, v))                    # for the slopes of a fresh breeze
    stretch = lambda field, axis: back(turn * axis * np.fft.fft2(field))
    squeezed = (1.0 + stretch(du, u)) * (1.0 + stretch(dv, v)) - stretch(du, v) * stretch(dv, u)
    j, i = np.meshgrid(np.arange(SIZE), np.arange(SIZE), indexing="ij")
    x, y = i.astype(float), j.astype(float)
    at = lambda field: ndimage.map_coordinates(field, [y, x], order=3, mode="grid-wrap")
    for _ in range(12):
        x, y = i - at(du), j - at(dv)
    moved = np.fft.fft2(at(back(height)))
    sx, sy, crest = back(turn * u * moved), back(turn * v * moved), -at(squeezed)
    size = np.sqrt((sx ** 2 + sy ** 2).mean())
    sx, sy = sx / size, sy / size
    breaking = np.empty(SIZE * SIZE)
    breaking[np.argsort(crest, axis=None)] = (np.arange(SIZE * SIZE) + 0.5) / SIZE ** 2             # every value equally often: a threshold is a share of the water
    out = np.stack([0.5 + 0.5 * sx / SLOPES, 0.5 + 0.5 * sy / SLOPES, (sx ** 2 + sy ** 2) / SQUARES, breaking.reshape(SIZE, SIZE)], -1)
    return np.clip(np.floor(out * 255.0 + chance.random(out.shape)), 0, 255).astype(np.uint8)       # the grain hides the steps of the bytes


def shallows():
    """Light that the bed adds to the colour of deep water, every 2 m, from the aerial photograph without its boats and glints; and metres to the shore, below 0 on land."""
    photo = np.asarray(relief.mosaic(ign.PHOTO))[:-1, :-1]
    rows, columns = photo.shape[0] // 2, photo.shape[1] // 2
    seen = photo.reshape(rows, 2, columns, 2, 3).mean((1, 3))
    wet = np.asarray(relief.water())[:-1, :-1].reshape(rows, 2, columns, 2).all((1, 3))
    blank = ndimage.binary_dilation(seen.min(-1) >= 252.0, iterations=2)                            # beyond the last flight line there is no picture
    shore = ndimage.distance_transform_edt(wet, sampling=2.0) - ndimage.distance_transform_edt(~wet, sampling=2.0)
    # Land takes the colour of the water next to it. Boats, foam and glints are brighter than what surrounds them: they take the middle colour around them; then the waves are smoothed away.
    sound = wet & ~blank & (shore > 2.0)
    j, i = ndimage.distance_transform_edt(~sound, return_distances=False, return_indices=True)
    water = seen[j, i]
    middle = np.stack([ndimage.median_filter(water[..., c], size=9) for c in range(3)], -1)
    odd = ndimage.binary_dilation((water - middle).max(-1) > 14.0, iterations=2)
    water = np.where(odd[..., None], middle, water)
    water = np.stack([ndimage.gaussian_filter(water[..., c], 2.2) for c in range(3)], -1)
    light = (water / 255.0) ** 2.2 * 0.55 * np.array([1.06, 0.98, 0.94])
    # Each flight line has its own idea of deep water: only the difference with the open sea nearby counts.
    share = ((shore > 220.0) & (shore < 700.0) & sound).astype(np.float32)[::8, ::8]
    wide = lambda grid: ndimage.gaussian_filter(grid, 22.0) + 1e-4 * ndimage.gaussian_filter(grid, 90.0) + 1e-9 * ndimage.gaussian_filter(grid, 400.0)
    total = np.maximum(wide(share), 1e-30)
    open_sea = np.stack([wide(share * light[::8, ::8, c]) / total for c in range(3)], -1)
    open_sea = np.stack([ndimage.zoom(open_sea[..., c], 8, order=1, grid_mode=True, mode="nearest") for c in range(3)], -1)
    extra = np.maximum(light - open_sea * 1.25, 0.0) * 2.4
    grey = extra.min(-1, keepdims=True)
    extra = np.maximum(extra - 0.5 * grey, 0.0)                                                     # haze and sky mirrored in the water have no colour; the bed seen through it has
    extra[..., 0] = np.minimum(extra[..., 0], extra[..., 1] * np.clip(1.0 - shore / 20.0, 0.25, 0.9))           # two metres of water swallow the red
    extra *= np.clip((420.0 - shore) / 220.0, 0.0, 1.0)[..., None]
    # Harbours are full of boats, and their water is green.
    calm = np.clip((0.68 - ndimage.zoom(room()[:-1, :-1], CELL // 2, order=1, grid_mode=True, mode="nearest")) / 0.12, 0.0, 1.0)[..., None]
    extra = extra * (1.0 - calm) + HARBOUR * calm
    extra[blank | (shore < -12.0)] = 0.0
    return np.minimum(extra, 0.30).astype(np.float32), shore.astype(np.float32)


def shore_picture():
    """The colour of the water over the map, and in alpha how far the shore is: bytes [HEIGHT, WIDTH, 4]."""
    extra, shore = shallows()
    z, x = np.meshgrid((np.arange(HEIGHT) + 0.5) * extra.shape[0] / HEIGHT - 0.5, (np.arange(WIDTH) + 0.5) * extra.shape[1] / WIDTH - 0.5, indexing="ij")
    at = lambda grid: ndimage.map_coordinates(grid, [z, x], order=1, mode="nearest")
    colour = np.stack([at(extra[..., c]) for c in range(3)], -1) + far.DEEP
    return np.round(np.concatenate([np.clip(colour, 0.0, 1.0) ** (1 / 2.2), np.clip(at(shore)[..., None] / WASH, 0.0, 1.0)], -1) * 255.0).astype(np.uint8)


def room():
    """How far the wind can push the waves before a point, 0 between quays to 1 on the open sea, every CELL metres."""
    wet = np.asarray(relief.water())
    step = CELL // 2
    grid = np.pad(wet[:-1:step, :-1:step], 130, mode="edge")
    total, reach = np.zeros(grid.shape, np.float32), 120
    j, i = np.meshgrid(np.arange(grid.shape[0]), np.arange(grid.shape[1]), indexing="ij")
    for angle in np.arange(16) * np.pi / 8.0:
        free = grid.copy()
        for k in range(1, reach + 1):
            dj, di = int(round(k * np.sin(angle))), int(round(k * np.cos(angle)))
            free &= grid[np.clip(j + dj, 0, grid.shape[0] - 1), np.clip(i + di, 0, grid.shape[1] - 1)]
            total += free
    j, i = ndimage.distance_transform_edt(~grid, return_distances=False, return_indices=True)       # a point on land counts as the water next to it
    out = (total / (16.0 * reach))[j, i][130:-130, 130:-130]
    out = np.pad(out, ((0, 1), (0, 1)), mode="edge")[::2, ::2]
    return np.clip(out * 2.6, 0.0, 1.0) ** 0.6                                                      # half of all directions are land beside any coast


def _mesh(name, x, z, faces, open_, where=(0.0, 0.0)):
    """Points of the sheet, bent with the Earth, looking up."""
    positions = np.stack([x - where[0], -far.drop(x, z), z - where[1]], 1)
    a, b, c = (positions[faces[:, k]] for k in range(3))
    turned = np.cross(b - a, c - a)[:, 1] < 0
    faces = np.where(turned[:, None], faces[:, ::-1], faces)
    away = np.hypot(x, z)
    lean = np.maximum(away - far.FLAT, 0.0) / far.EARTH / np.maximum(away, 1.0)
    normals = np.stack([x * lean, np.ones(len(x)), z * lean], 1)
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    uv = np.stack([(x - frame.X0) / (frame.X1 - frame.X0), (z - frame.Z0) / (frame.Z1 - frame.Z0)], 1)
    paint = np.zeros((len(x), 4), np.uint8)
    paint[:, 0], paint[:, 3] = np.round(np.clip(open_, 0.0, 1.0) * 255.0), 255
    return glb.Mesh(name, positions.astype(np.float32), normals.astype(np.float32), [uv.astype(np.float32)], {MATERIAL: faces}, paint, (where[0], 0.0, where[1]))


def pieces():
    """The sheet inside the map: only the cells where there is water, in meshes of PIECE metres."""
    wet = np.asarray(relief.water())[:-1, :-1]
    some = wet.reshape(wet.shape[0] // CELL, CELL, wet.shape[1] // CELL, CELL).any((1, 3))
    some = ndimage.binary_dilation(some)
    free, out, count = room(), [], PIECE // CELL
    for pj in range(0, some.shape[0], count):
        for pi in range(0, some.shape[1], count):
            j, i = np.where(some[pj:pj + count, pi:pi + count])
            if not len(j):
                continue
            j, i = j + pj, i + pi
            corners = np.stack([np.stack([j + dj, i + di], 1) for dj, di in ((0, 0), (1, 0), (1, 1), (0, 1))], 1)
            used, faces = np.unique(corners.reshape(-1, 2), axis=0, return_inverse=True)
            faces = faces.reshape(-1, 4)
            x, z = frame.X0 + used[:, 1] * float(CELL), frame.Z0 + used[:, 0] * float(CELL)
            out.append(_mesh(f"SM_Sea_{pi // count:02d}_{pj // count:02d}", x, z, np.concatenate([faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]]), free[used[:, 0], used[:, 1]], (frame.X0 + pi * CELL, frame.Z0 + pj * CELL)))
    return out


def outside():
    """From the border of the map to the horizon: rays from each point of the border, in steps that grow with the distance. Where there is only land the sheet has holes."""
    across, deep = np.arange(frame.X0, frame.X1, CELL, dtype=float), np.arange(frame.Z0, frame.Z1, CELL, dtype=float)
    x = np.concatenate([across, np.full(len(deep), float(frame.X1)), -across, np.full(len(deep), float(frame.X0))])
    z = np.concatenate([np.full(len(across), float(frame.Z0)), deep, np.full(len(across), float(frame.Z1)), -deep])
    start = np.hypot(x, z)
    steps = np.linspace(0.0, 1.0, 40)
    away = start[None] * (RIM / start[None]) ** steps[:, None]
    px, pz = x / start * away, z / start * away
    px[0], pz[0] = x, z
    count = len(x)
    j, i = np.meshgrid(np.arange(len(steps) - 1), np.arange(count), indexing="ij")
    corners = np.stack([j * count + i, (j + 1) * count + i, (j + 1) * count + (i + 1) % count, j * count + (i + 1) % count], -1).reshape(-1, 4)
    # Land, from the survey of the far country: a cell goes when water is nowhere near it.
    sea = np.ones(px.shape, bool)
    for step in (far.WIDE, far.NEAR):
        grid = ndimage.binary_dilation(np.array(far.survey(step)) <= 0.0, iterations=6 if step == far.WIDE else 10)
        u, v = px / step + far.CELLS / 2, pz / step + far.CELLS / 2
        inside = (u > 0) & (u < far.CELLS) & (v > 0) & (v < far.CELLS)
        sea[inside] = grid[np.round(v[inside]).astype(int), np.round(u[inside]).astype(int)]
    corners = corners[sea.reshape(-1)[corners].any(1)]
    used, corners = np.unique(corners, return_inverse=True)
    corners = corners.reshape(-1, 4)
    return _mesh("SM_Sea_Horizon", px.reshape(-1)[used], pz.reshape(-1)[used], np.concatenate([corners[:, [0, 1, 2]], corners[:, [0, 2, 3]]]), np.ones(len(used)))


def run(out=frame.IMPORT / "world/sea"):
    out.mkdir(parents=True, exist_ok=True)
    made, meshes = [], [*pieces(), outside()]
    for mesh in meshes:
        made.append(glb.write(out / f"{mesh.name}.glb", [mesh]))
    for name, picture in (("T_SeaWaves", waves()), ("T_SeaShore_colour", shore_picture())):
        made.append(out / f"{name}.png")
        Image.fromarray(picture, "RGBA").save(made[-1])
    print(f"sea: {len(meshes)} meshes, {sum(mesh.triangles for mesh in meshes) / 1e3:.0f} thousand triangles, {sum(p.stat().st_size for p in made) / 1e6:.0f} MB")
    return made
