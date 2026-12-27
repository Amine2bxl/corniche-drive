"""The hills: one mesh for each tile of 256 m, shaped around the road, with small triangles only where the eye needs them.

Everything is worked out on one grid for the whole world, so that neighbouring tiles share their border points exactly.
"""
import concurrent.futures

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

from . import canopy, frame, glb, layout, relief

STEP = relief.STEP
UNDER = 0.35                 # how far below the road the ground is pushed, so that no triangle comes through the asphalt
LEVELS = 7                   # cells of 0.5, 1, 2, 4, 8, 16 and 32 m
FINEST = 0.05                # metres of error allowed beside the road: the grain of the ground itself
COARSE = ((240.0, 4), (700.0, 8))         # beyond so many metres from the road, no cell smaller than so many steps: crowns are drawn as bumps, not leaf by leaf
ANGLE = 0.004                # further out: error allowed for each metre of distance to the road. What is smaller is mostly noise left by the laser under the bushes
SKIRT = 1.5                  # apron under the border of each tile, against hairline gaps
TOUCH = 45.0                 # a car can roll this far from the road: the ground there also exists for the physics, with an error of 10 cm at first
TILES = [(i, j) for j in range(int((frame.Z1 - frame.Z0) / frame.TILE)) for i in range(int((frame.X1 - frame.X0) / frame.TILE))]
SAMPLES = int(frame.TILE / STEP)
MATERIAL = "Terrain"

_kept = {}


def corner(tile):
    """World position of the north-west corner of a tile."""
    return frame.X0 + tile[0] * frame.TILE, frame.Z0 + tile[1] * frame.TILE


def _ease(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _shape():
    """Ground around the road: cut under it, joined to its shoulders, raised behind its walls, open where a tunnel comes out."""
    road, ground = layout.get(), np.array(relief.ground())
    nz, nx = ground.shape
    hole = np.zeros((nz - 1, nx - 1), bool)

    # Points of the grid within reach of the road.
    coarse = np.zeros((nz // 8 + 1, nx // 8 + 1), bool)
    coarse[((road.z - frame.Z0) / STEP / 8).astype(int), ((road.x - frame.X0) / STEP / 8).astype(int)] = True
    coarse = ndimage.binary_dilation(coarse, np.ones((3, 3), bool), iterations=5)
    j, i = np.where(np.repeat(np.repeat(coarse, 8, 0), 8, 1)[:nz, :nx])
    x, z = frame.X0 + i * STEP, frame.Z0 + j * STEP
    distance, near = cKDTree(np.stack([road.x, road.z], 1)).query(np.stack([x, z], 1), workers=4, distance_upper_bound=20.0)
    reached = np.isfinite(distance)
    i, j, x, z, near = i[reached], j[reached], x[reached], z[reached], near[reached]

    dx, dz = x - road.x[near], z - road.z[near]
    lateral, along = dx * road.rx[near] + dz * road.rz[near], dx * road.tx[near] + dz * road.tz[near]
    left, right = road.sides
    pick = lambda name: np.where(lateral < 0, getattr(left, name)[near], getattr(right, name)[near])
    out = np.abs(lateral) - pick("edge")
    level = pick("level") + road.slope[near] * np.clip(along, -1.0, 1.0)
    kind, wall = pick("kind"), pick("wall")
    natural = ground[j, i].astype(np.float64)
    shaped = natural.copy()

    # Verge: the ground meets the shoulder, then finds its own height again over four metres.
    verge = (kind == layout.OPEN) & (out > -0.6)
    shaped = np.where(verge, np.where(out < 0.0, level - 0.03, level - 0.03 + (natural - level + 0.03) * _ease(out / 4.0)), shaped)
    # Wall: nothing shows in front of it; behind, the ground comes up to its top.
    held = (kind == layout.WALL) & (out > 0.0)
    top = level + wall - 0.06
    behind = np.where(natural > top, top + (natural - top) * _ease((out - 0.6) / 1.4), natural + (top - natural) * (1.0 - _ease((out - 1.5) / 3.0)))
    shaped = np.where(held, np.where(out < 0.6, level - UNDER, behind), shaped)
    # Where the ground falls away, it must not come back up through the wall that carries the road.
    falling = (kind == layout.DROP) & (out > 0.0)
    shaped = np.where(falling, np.minimum(natural, level - 0.3 + 0.8 * np.maximum(out - 0.6, 0.0)), shaped)
    # Under a pavement that ends at a wall or a parapet, down to its very edge.
    covered = ((kind == layout.WALL) | (kind == layout.DROP)) & (out > -1.5) & (out <= 0.0)
    shaped = np.where(covered, np.minimum(natural, level - UNDER), shaped)
    # Tunnel: either well above the vault or well below the road.
    tube = (kind == layout.TUNNEL) & (out < 1.2)
    above = natural > level + 3.0
    shaped = np.where(tube, np.where(above, np.maximum(natural, level + layout.TUBE + 0.9), np.minimum(natural, level - 0.6)), shaped)
    ground[j, i] = shaped

    # Under the road itself, whichever arm of a hairpin or level of a crossing is the lowest wins.
    ceiling = np.full(ground.shape, np.inf, np.float32)
    stations = np.where(~road.tunnel)[0]
    for side in road.sides:
        for share in np.linspace(0.0, 1.0, 33):
            lateral = side.sign * share * (side.edge[stations] - 0.55)
            px, pz = road.place(stations, lateral)
            height = np.minimum(road.surface(stations, np.clip(lateral, -road.half[stations], road.half[stations])), side.level[stations]) - UNDER
            for ahead in (-0.3, 0.0, 0.3):                                     # close enough together to meet every point of the grid, also outside a bend
                row, column = (pz + ahead * road.tz[stations] - frame.Z0) / STEP, (px + ahead * road.tx[stations] - frame.X0) / STEP
                np.minimum.at(ceiling, (np.round(row).astype(int), np.round(column).astype(int)), height.astype(np.float32))
    ground = np.minimum(ground, ceiling)

    # Where the ground jumps from under the road to over the vault, at the mouths and where the hill is thin: that curtain is taken out, portals and vault hide the edges.
    for first, last in _runs(road.tunnel):
        q = np.arange(first - 8, last + 9) % road.count
        for lateral in np.arange(-6.5, 6.51, 0.25):
            px, pz = road.place(q, lateral)
            inside = np.abs(lateral) < road.half[q] + 0.95
            ci, cj = ((px - frame.X0) / STEP).astype(int)[inside], ((pz - frame.Z0) / STEP).astype(int)[inside]
            corners = np.stack([ground[cj, ci], ground[cj, ci + 1], ground[cj + 1, ci], ground[cj + 1, ci + 1]])
            floor = road.y[q][inside]
            hole[cj, ci] |= (corners.max(0) > floor + 0.1) & (corners.min(0) < floor + layout.TUBE)

    # Far from the road the woods themselves are the relief.
    woods = canopy.beyond()
    ground[::2, ::2] += woods
    ground[1::2, ::2] += 0.5 * (woods[:-1] + woods[1:])
    ground[::2, 1::2] += 0.5 * (woods[:, :-1] + woods[:, 1:])
    ground[1::2, 1::2] += 0.25 * (woods[:-1, :-1] + woods[1:, :-1] + woods[:-1, 1:] + woods[1:, 1:])
    return ground, hole


def _runs(mask):
    """First and last index of each stretch where the mask holds (none crosses the start of the loop)."""
    change = np.diff(np.concatenate([[0], mask.astype(int), [0]]))
    return list(zip(np.where(change == 1)[0], np.where(change == -1)[0] - 1))


def shaped():
    """Final heights every 50 cm, and the cells of that grid that are open."""
    if "shaped" not in _kept:
        _kept["shaped"] = _shape()
    return _kept["shaped"]


def _error(ground, size, stride):
    """Largest distance between the ground and the flat patch through the corners of each cell of `size` steps."""
    nz, nx = (ground.shape[0] - 1) // size, (ground.shape[1] - 1) // size
    corners = ground[::size, ::size]
    a, b, c, d = corners[:-1, :-1], corners[:-1, 1:], corners[1:, :-1], corners[1:, 1:]
    worst = np.zeros((nz, nx), np.float32)
    for v in range(0, size + 1, stride):
        for u in range(0, size + 1, stride):
            if (u in (0, size)) and (v in (0, size)):
                continue
            s, t = u / size, v / size
            here = ground[v:v + (nz - 1) * size + 1:size, u:u + (nx - 1) * size + 1:size]
            np.maximum(worst, np.abs(here - ((a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t)), out=worst)
    return worst


def _any(mask):
    """True where any of the four cells of a larger cell is."""
    return mask[::2, ::2] | mask[1::2, ::2] | mask[::2, 1::2] | mask[1::2, 1::2]


def from_road():
    """Distance to the road for cells of 4 m."""
    if "far" not in _kept:
        road = layout.get()
        far = np.ones((relief.NZ // 8, relief.NX // 8), bool)
        far[((road.z - frame.Z0) / 4).astype(int), ((road.x - frame.X0) / 4).astype(int)] = False
        _kept["far"] = ndimage.distance_transform_edt(far, sampling=4.0).astype(np.float32)
    return _kept["far"]


def splits(touch=False):
    """For each level from 1, whether each cell must be cut in four. Neighbours never differ by more than one level. `touch`: the lighter mesh of the physics."""
    key = "touch" if touch else "splits"
    if key not in _kept:
        ground, hole = shaped()
        far = from_road()
        wet = relief.water()[:-1:4, :-1:4] & relief.water()[4::4, 4::4]
        allowed = np.where(ndimage.binary_erosion(wet, iterations=2), 3.0, (0.10 + 0.02 * far) if touch else np.maximum(FINEST, ANGLE * (far - 6.0)))
        out, below = {}, _any(hole)
        for level in range(1, LEVELS):
            size = 2 ** level
            tolerance = np.repeat(np.repeat(allowed, 8 // size, 0), 8 // size, 1) if size < 8 else allowed[::size // 8, ::size // 8] if size > 8 else allowed
            if size > 8:
                tolerance = -ndimage.maximum_filter(-allowed, size // 8, origin=-(size // 16))[::size // 8, ::size // 8]
            wanted = _error(ground, size, max(1, size // 8)) > tolerance
            for distance, least in () if touch else COARSE:
                if size // 2 < least:
                    wanted &= np.repeat(np.repeat(far, 8 // size, 0), 8 // size, 1) < distance if size < 8 else far < distance if size == 8 else True
            out[level] = wanted | below
            below = _any(ndimage.binary_dilation(out[level], np.ones((3, 3), bool))) if level + 1 < LEVELS else None
        _kept[key] = out
    return _kept[key]


def build(tile, touch=False):
    """Mesh of one tile, or None if it is all deep water. `touch`: the mesh of the physics, None away from the road."""
    ground, hole = shaped()
    split = splits(touch)
    i0, j0 = tile[0] * SAMPLES, tile[1] * SAMPLES
    height = ground[j0:j0 + SAMPLES + 1, i0:i0 + SAMPLES + 1]
    if height.max() < -6.0:
        return None
    if touch:
        cells = SAMPLES // 8
        close = from_road()[tile[1] * cells:(tile[1] + 1) * cells, tile[0] * cells:(tile[0] + 1) * cells] < TOUCH
        if not close.any():
            return None
    faces = []
    index = lambda i, j: j * (SAMPLES + 1) + i

    top = LEVELS - 1
    for level in range(top, -1, -1):
        size = 2 ** level
        n = SAMPLES // size
        window = lambda mask, unit: mask[j0 // unit:j0 // unit + SAMPLES // unit, i0 // unit:i0 // unit + SAMPLES // unit]
        leaf = np.ones((n, n), bool) if level == top else np.repeat(np.repeat(window(split[level + 1], size * 2), 2, 0), 2, 1)
        if level:
            leaf &= ~window(split[level], size)
        else:
            leaf &= ~hole[j0:j0 + SAMPLES, i0:i0 + SAMPLES]
        if touch:
            leaf &= np.repeat(np.repeat(close, 8 // size, 0), 8 // size, 1) if size < 8 else close[::size // 8, ::size // 8] if size == 8 else np.logical_or.reduceat(np.logical_or.reduceat(close, np.arange(0, cells, size // 8), 0), np.arange(0, cells, size // 8), 1)
        cj, ci = np.where(leaf)
        if not len(ci):
            continue
        x, z = ci * size, cj * size
        nw, ne, sw, se = index(x, z), index(x + size, z), index(x, z + size), index(x + size, z + size)
        if level:
            # A neighbour cut finer puts a point in the middle of the shared side: the cell becomes a fan around its centre.
            mask = split[level]
            gi, gj = ci + i0 // size, cj + j0 // size
            finer = lambda di, dj: mask[np.clip(gj + dj, 0, mask.shape[0] - 1), np.clip(gi + di, 0, mask.shape[1] - 1)] & (gj + dj >= 0) & (gi + di >= 0) & (gj + dj < mask.shape[0]) & (gi + di < mask.shape[1])
            north, east, south, west = finer(0, -1), finer(1, 0), finer(0, 1), finer(-1, 0)
            fan = north | east | south | west
            half = size // 2
            centre = index(x + half, z + half)
            for cut, a, middle, b in ((north, ne, index(x + half, z), nw), (west, nw, index(x, z + half), sw), (south, sw, index(x + half, z + size), se), (east, se, index(x + size, z + half), ne)):
                whole, parts = fan & ~cut, fan & cut
                faces.append(np.stack([centre[whole], a[whole], b[whole]], 1))
                faces.append(np.stack([centre[parts], a[parts], middle[parts]], 1))
                faces.append(np.stack([centre[parts], middle[parts], b[parts]], 1))
            plain = ~fan
            nw, ne, sw, se = nw[plain], ne[plain], sw[plain], se[plain]
        flat = height.reshape(-1)
        falling = np.abs(flat[nw] - flat[se]) <= np.abs(flat[ne] - flat[sw])                 # the shorter diagonal follows ridges and gullies
        faces.append(np.stack([nw, sw, se], 1)[falling])
        faces.append(np.stack([nw, se, ne], 1)[falling])
        faces.append(np.stack([nw, sw, ne], 1)[~falling])
        faces.append(np.stack([ne, sw, se], 1)[~falling])
    faces = np.concatenate(faces)

    used, faces = np.unique(faces, return_inverse=True)
    faces = faces.reshape(-1, 3)
    j, i = np.divmod(used, SAMPLES + 1)
    positions = np.stack([i * STEP, height[j, i], j * STEP], 1).astype(np.float32)

    # Normals from the ground itself, over a metre: the same on both sides of a border.
    gi, gj = i + i0, j + j0
    east, west = np.minimum(gi + 1, ground.shape[1] - 1), np.maximum(gi - 1, 0)
    south, north = np.minimum(gj + 1, ground.shape[0] - 1), np.maximum(gj - 1, 0)
    normals = np.stack([-(ground[gj, east] - ground[gj, west]) / ((east - west) * STEP), np.ones(len(used)), -(ground[south, gi] - ground[north, gi]) / ((south - north) * STEP)], 1)
    normals /= np.linalg.norm(normals, axis=1)[:, None]

    x0, z0 = corner(tile)
    if touch:
        # Everything that is not the road itself is earth and grass for the tyres.
        return glb.Mesh(f"COL_Terrain_{tile[0]:02d}_{tile[1]:02d}", positions, normals, [], {"Grass": faces}, None, (x0, 0.0, z0))
    positions, normals, faces = _aprons(positions, normals, faces, i, j)
    uv = positions[:, [0, 2]] / frame.TILE
    # Red: how much of what is seen here are the crowns of a wood.
    paint = np.zeros((len(positions), 4), np.uint8)
    paint[:, 0] = np.clip(relief.at(canopy.beyond(), x0 + positions[:, 0], z0 + positions[:, 2], 1.0) * 128.0, 0, 255)
    paint[:, 1] = np.clip(relief.at(canopy.paved().astype(np.float32), x0 + positions[:, 0], z0 + positions[:, 2], 1.0) * 255.0, 0, 255)
    paint[:, 3] = 255
    return glb.Mesh(f"SM_Terrain_{tile[0]:02d}_{tile[1]:02d}", positions, normals, [uv], {MATERIAL: faces}, paint, (x0, 0.0, z0))


def _aprons(positions, normals, faces, i, j):
    """Hangs a strip under each side of the tile."""
    for along, across, limit, flip in ((i, j, 0, False), (i, j, SAMPLES, True), (j, i, 0, True), (j, i, SAMPLES, False)):
        rim = np.where(across == limit)[0]
        rim = rim[np.argsort(along[rim])]
        low = positions[rim].copy()
        low[:, 1] -= SKIRT
        start = len(positions)
        positions, normals = np.concatenate([positions, low]), np.concatenate([normals, normals[rim]])
        a, b, c, d = rim[:-1], rim[1:], start + np.arange(len(rim) - 1), start + 1 + np.arange(len(rim) - 1)
        strip = np.concatenate([np.stack([a, b, c], 1), np.stack([b, d, c], 1)])
        faces = np.concatenate([faces, strip[:, ::-1] if flip else strip])
    return positions, normals, faces


def run(out=frame.IMPORT / "world/terrain", tiles=None):
    shaped()
    splits()
    splits(True)

    def one(tile):
        mesh = build(tile)
        if mesh is None:
            return None, 0, 0
        touch = build(tile, True)
        return glb.write(out / f"{mesh.name}.glb", [m for m in (mesh, touch) if m]), mesh.triangles, touch.triangles if touch else 0

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        paths, *counts = zip(*pool.map(one, tiles or TILES))
    counts = np.array(counts).T
    print(f"terrain: {(counts[:, 0] > 0).sum()} tiles, {counts[:, 0].sum() / 1e6:.1f} million triangles, at most {counts[:, 0].max() / 1e3:.0f} thousand in one tile; {(counts[:, 1] > 0).sum()} of them can be touched, with {counts[:, 1].sum() / 1e6:.2f} million")
    return [path for path in paths if path]
