"""Aerial photographs laid on the terrain: one picture for each tile, 25 cm to a pixel along the road and 50 cm further out."""
import concurrent.futures
import shutil

import numpy as np

from . import frame, ign, layout, terrain

NEAR = 1024                  # pixels for a tile that the road passes within REACH metres of
FAR = 512
REACH = 160.0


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


def run(out=frame.IMPORT / "world/photo", tiles=None):
    tiles = tiles or [t for t in terrain.TILES if (frame.IMPORT / f"world/terrain/SM_Terrain_{t[0]:02d}_{t[1]:02d}.glb").exists()]
    paths = ign.many([job(tile) for tile in tiles])
    out.mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        copies = list(pool.map(lambda pair: shutil.copyfile(pair[1], out / f"{name(pair[0])}.jpg"), zip(tiles, paths)))
    print(f"photo: {len(tiles)} pictures, {sum(p.stat().st_size for p in paths) / 1e6:.0f} MB")
    return copies
