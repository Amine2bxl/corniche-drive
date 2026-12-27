"""Where things are.

The world of the game is a flat map in metres around a point above Monaco: x to the east, y up, z to the south, as in the web version and in glTF.
The origin and the scales below are those the web world was made with: found by laying its relief on the survey, they agree to better than a metre from one end of the map to the other.
"""
import pathlib

import numpy as np

LATITUDE, LONGITUDE = 43.737, 7.393
METRES_PER_DEGREE_NORTH = 111132.0
METRES_PER_DEGREE_EAST = 111320.0 * float(np.cos(np.radians(LATITUDE)))

UNREAL = pathlib.Path(__file__).resolve().parents[2]
REPOSITORY = UNREAL.parent
IMPORT = UNREAL / "Import"
CACHE = IMPORT / "cache"

# The world is cut into square tiles. They cover the map of the web version (4262 m by 2556 m each way from the origin) and a little more.
TILE = 256
X0, X1 = -17 * TILE, 17 * TILE
Z0, Z1 = -10 * TILE, 10 * TILE


def kept(name, make):
    """An array of the cache, made if it is not there. Written beside its place, then moved: a run that is cut short leaves nothing broken behind."""
    path = CACHE / f"{name}.npy"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = CACHE / f"{name}.part.npy"
        np.save(partial, make())
        partial.replace(path)
    return np.load(path, mmap_mode="r")


def degrees(x, z):
    """Longitude and latitude (WGS 84) of a point of the map."""
    return LONGITUDE + np.asarray(x) / METRES_PER_DEGREE_EAST, LATITUDE - np.asarray(z) / METRES_PER_DEGREE_NORTH


def place(longitude, latitude):
    """The point of the map at a longitude and a latitude: `degrees` the other way round."""
    return (np.asarray(longitude) - LONGITUDE) * METRES_PER_DEGREE_EAST, (LATITUDE - np.asarray(latitude)) * METRES_PER_DEGREE_NORTH
