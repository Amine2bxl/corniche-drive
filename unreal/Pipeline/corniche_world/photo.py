"""Aerial photographs laid on the terrain: one picture for each tile, 25 cm to a pixel along the road and 50 cm further out.

Where trees stand on the ground, they must not lie on it as well: under their crowns the photograph gives way to litter and to the ground around, and so do the shadows that they threw that day.
"""
import concurrent.futures

import numpy as np
from PIL import Image
from scipy import ndimage

from . import canopy, frame, ign, layout, relief, terrain

NEAR = 1024                  # pixels for a tile that the road passes within REACH metres of
FAR = 512
REACH = 160.0
LITTER = np.array([0.185, 0.150, 0.100], np.float32)           # needles and dry leaves, in the light of the photograph


def size_of(tile):
    road = layout.get()
    x0, z0 = terrain.corner(tile)
    away = np.hypot(np.maximum(np.maximum(x0 - road.x, road.x - x0 - frame.TILE), 0), np.maximum(np.maximum(z0 - road.z, road.z - z0 - frame.TILE), 0))
    return NEAR if away.min() < REACH else FAR


def job(tile):
    size = size_of(tile)
    step = frame.TILE / size
    x0, z0 = terrain.corner(tile)
    return ign.picture(ign.PHOTO, x0 + 0.5 * step, z0 + 0.5 * step, size, size, step)


def name(tile):
    return f"T_Terrain_{tile[0]:02d}_{tile[1]:02d}"


def _masks():
    """Colour of the open ground around, for squares of 4 m; every metre, share of leaves above, and share of ground near trees where a shadow is theirs."""
    seen = (relief.mosaic(ign.PHOTO) / 255.0).astype(np.float32) ** 2.2
    height, far = canopy.heights(), canopy.from_road()
    trees = (height > 2.2) & (far < canopy.REACH)
    scrub = (height > 0.0) & ~trees & (far < canopy.SCRUB)                                          # seen from afar it is only here: half of it stays
    clear = ~ndimage.binary_dilation(height > 0.0, iterations=2) & ~canopy.built() & ~relief.water()
    clear &= seen @ np.array([0.2126, 0.7152, 0.0722], np.float32) > 0.05                            # shadows are no ground either
    # What is near counts most, but there must be something. Such soft colours need no more than a point every four metres.
    few = lambda grid: grid[:-1, :-1].reshape(grid.shape[0] // 4, 4, grid.shape[1] // 4, 4).mean((1, 3))
    weight = clear.astype(np.float32)
    sums = [few(layer * weight) for layer in (seen[..., 0], seen[..., 1], seen[..., 2], np.ones_like(weight))]
    sums = np.stack([sum(trust * ndimage.gaussian_filter(layer, wide / 4.0) for wide, trust in ((4.0, 1.0), (14.0, 0.15), (60.0, 0.01))) for layer in sums], -1)
    ground = sums[..., :3] / np.maximum(sums[..., 3:], 1e-6)
    near = ndimage.binary_dilation(trees, iterations=8) & ~trees & ~ndimage.binary_dilation(canopy.built(), iterations=8)
    soft = lambda mask: ndimage.gaussian_filter(mask.astype(np.float32), 0.8)
    return ground, np.maximum(soft(ndimage.binary_dilation(trees)), 0.5 * soft(scrub)), soft(near)


def cleared(tile, path, masks):
    """The photograph of a tile without its trees, as bytes."""
    picture = Image.open(path).convert("RGB")
    size = picture.size[0]
    x0, z0 = terrain.corner(tile)
    first = lambda start, low: int(start - low)
    j, i = first(z0, frame.Z0), first(x0, frame.X0)
    metres = (np.arange(size) + 0.5) * frame.TILE / size

    def fine(grid, step=1, first=0.0):
        """Between the points of a coarser grid, whose first point lies `first` metres from the corner of the map."""
        rows, columns = ((metres + start - first) / step for start in (j, i))
        low = [np.clip(at.astype(int), 0, count - 2) for at, count in ((rows, grid.shape[0]), (columns, grid.shape[1]))]
        part = grid[low[0][0]:low[0][-1] + 2, low[1][0]:low[1][-1] + 2]
        if part.max() <= 0.0:
            return None
        shape = (1,) * (part.ndim - 2)
        v, u = (np.clip(at - k, 0.0, 1.0).astype(np.float32) for at, k in ((rows, low[0]), (columns, low[1])))
        v, u, a, b = v.reshape(-1, 1, *shape), u.reshape(1, -1, *shape), low[0] - low[0][0], low[1] - low[1][0]
        lines = part[a] * (1 - v) + part[a + 1] * v
        return lines[:, b] * (1 - u) + lines[:, b + 1] * u

    leaves, near = fine(masks[1]), fine(masks[2])
    if leaves is None:
        return np.asarray(picture)
    seen, ground = (np.asarray(picture) / 255.0).astype(np.float32) ** 2.2, fine(masks[0], 4, 1.5)
    grey = np.array([0.2126, 0.7152, 0.0722], np.float32)
    light, around = seen @ grey, ground @ grey
    # Some of the spots of light and shade stay: a forest floor is not even.
    spots = np.clip(light / np.maximum(ndimage.gaussian_filter(light, 3.0 * size / frame.TILE), 1e-3), 0.4, 2.0) ** 0.35
    floor = (0.42 * ground + 0.58 * LITTER) * spots[..., None]
    if near is not None:
        shade = np.clip((0.62 - light / np.maximum(around, 1e-3)) / 0.25, 0.0, 1.0) * near
        seen += (ground * 0.92 * spots[..., None] - seen) * shade[..., None]
    seen += (floor - seen) * np.clip(leaves * 1.15, 0.0, 1.0)[..., None]
    return np.round(np.clip(seen, 0.0, 1.0) ** (1 / 2.2) * 255.0).astype(np.uint8)


def run(out=frame.IMPORT / "world/photo", tiles=None):
    tiles = tiles or [t for t in terrain.TILES if (frame.IMPORT / f"world/terrain/SM_Terrain_{t[0]:02d}_{t[1]:02d}.glb").exists()]
    paths, masks = ign.many([job(tile) for tile in tiles]), _masks()
    out.mkdir(parents=True, exist_ok=True)

    def one(pair):
        path = out / f"{name(pair[0])}.jpg"
        Image.fromarray(cleared(*pair, masks)).save(path, quality=93, subsampling=0)
        return path

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        made = list(pool.map(one, zip(tiles, paths)))
    print(f"photo: {len(tiles)} pictures, {sum(p.stat().st_size for p in made) / 1e6:.0f} MB")
    return made
