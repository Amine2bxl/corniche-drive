"""What the sky is made of: the stars and the moon as they are, a volume of noise for the clouds, the dome that carries the picture.

Stars: Data/stars.bin, the 9,096 stars of the Yale Bright Star Catalogue (5th edition, as served by NASA's HEASARC). Moon: Data/moon.png, the side that faces us, from the mosaic of the
Lunar Reconnaissance Orbiter (NASA's Scientific Visualization Studio, CGI Moon Kit). `python -m corniche_world.heaven <folder>` makes both files again from what these sites offer.
"""
import gzip
import pathlib
import sys

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

from . import frame, glb

FOLDER = frame.IMPORT / "world/sky"
STARS, MOON = frame.UNREAL / "Data/stars.bin", frame.UNREAL / "Data/moon.png"
CELLS = 512                 # of the map of stars, on each side: a third of a degree
EDGE = 0.12                 # share of a cell that stays free of stars on each side, so that no star is cut
BRIGHTEST, FAINTEST = -1.5, 6.6
TILES, TILE = 8, 128        # the volume: 64 slices side by side, each with one more pixel all around
RADIUS = 200000.0           # metres: behind everything else, the sea ends at 100 km


def octahedron(d):
    """Directions as places on a square, both from 0 to 1: the sphere becomes eight triangles, folded open."""
    p = d / np.abs(d).sum(1, keepdims=True)
    folded = (1.0 - np.abs(p[:, 1::-1])) * np.where(p[:, :2] >= 0.0, 1.0, -1.0)
    return np.where(p[:, 2:] < 0.0, folded, p[:, :2]) * 0.5 + 0.5


def stars():
    """[right ascension, declination (degrees, year 2000), magnitude, colour B-V] of every star."""
    return np.fromfile(STARS, "<f4").reshape(-1, 4).astype(float)


def map_of_stars():
    """One pixel for each cell of the sky: where in the cell the star is, how bright, which colour. The brightest wins; an empty cell is black."""
    ra, dec, magnitude, colour = stars().T
    ra, dec = np.radians(ra), np.radians(dec)
    place = octahedron(np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], 1)) * CELLS
    cell = np.minimum(place.astype(int), CELLS - 1)
    inside = np.clip(place - cell, EDGE, 1.0 - EDGE)
    out = np.zeros((CELLS, CELLS, 4), np.uint8)
    order = np.argsort(-magnitude)                                                              # the brightest last
    values = np.stack([inside[:, 0], inside[:, 1], (FAINTEST - magnitude) / (FAINTEST - BRIGHTEST), (np.nan_to_num(colour, nan=0.6) + 0.4) / 2.4], 1)
    out[cell[order, 1], cell[order, 0]] = np.clip(np.round(values[order] * 255.0), [0, 0, 1, 0], 255).astype(np.uint8)
    return out


def _billows(cells, seed):
    """Round lumps in a cube that repeats: 1 in their middle, 0 where they meet."""
    chance = np.random.default_rng(seed)
    corner = np.stack(np.meshgrid(*[np.arange(cells)] * 3, indexing="ij"), -1).reshape(-1, 3)
    tree = cKDTree((corner + chance.random(corner.shape)) / cells, boxsize=1.0)
    inner, slices = TILE - 2, TILES * TILES
    x, z = (np.arange(inner) + 0.5) / inner, np.arange(slices) / slices
    grid = np.stack(np.meshgrid(z, x, x, indexing="ij")[::-1], -1).reshape(-1, 3)
    return 1.0 - np.clip(tree.query(grid, workers=-1)[0] * cells / 1.05, 0.0, 1.0).reshape(slices, inner, inner)


def _soft(seed, low, power):
    """Noise without lumps, in the same cube."""
    inner, slices = TILE - 2, TILES * TILES
    chance = np.random.default_rng(seed)
    w, v, u = np.meshgrid(np.fft.fftfreq(slices) * slices, np.fft.fftfreq(inner) * inner, np.fft.rfftfreq(inner) * inner, indexing="ij")
    radius = np.sqrt(u * u + v * v + w * w)
    weight = np.where(radius < low, 0.0, np.maximum(radius, 1.0) ** -power)
    return np.fft.irfftn(weight * np.exp(2j * np.pi * chance.random(weight.shape)) * chance.rayleigh(size=weight.shape), s=(slices, inner, inner), axes=(0, 1, 2))


def _even(field):
    out = np.empty(field.size, np.float32)
    out[np.argsort(field, axis=None)] = (np.arange(field.size) + 0.5) / field.size
    return out.reshape(field.shape)


def volume():
    """Red: lumps of three sizes. Blue: soft noise. Green and alpha: the same in the next slice, so that one look at the picture gives a value between two slices."""
    lumps = _even(0.60 * _billows(5, 3) + 0.27 * _billows(11, 4) + 0.13 * _billows(23, 5))
    soft = _even(_soft(6, 3.0, 2.6))
    out = np.zeros((TILES * TILE, TILES * TILE, 4), np.uint8)
    for number in range(TILES * TILES):
        layers = [lumps[number], np.roll(lumps, -1, 0)[number] if number + 1 == TILES * TILES else lumps[number + 1], soft[number], soft[(number + 1) % (TILES * TILES)]]
        row, column = divmod(number, TILES)
        out[row * TILE:(row + 1) * TILE, column * TILE:(column + 1) * TILE] = np.round(np.pad(np.stack(layers, -1), ((1, 1), (1, 1), (0, 0)), mode="wrap") * 255.0)
    return out


def dome():
    """The upper part of a sphere, seen from inside. The picture does not depend on its shape: only the way of each look counts."""
    rows, around = 24, 64
    high = np.radians(np.linspace(-6.0, 90.0, rows + 1))
    turn = 2.0 * np.pi * np.arange(around + 1) / around
    high, turn = (a.ravel() for a in np.meshgrid(high, turn, indexing="ij"))
    out = np.stack([np.cos(high) * np.cos(turn), np.sin(high), np.cos(high) * np.sin(turn)], 1)
    corner = (np.arange(rows)[:, None] * (around + 1) + np.arange(around)).ravel()
    faces = np.concatenate([np.stack([corner, corner + 1, corner + around + 2], 1), np.stack([corner, corner + around + 2, corner + around + 1], 1)])
    points = out * RADIUS
    size = np.linalg.norm(np.cross(points[faces[:, 1]] - points[faces[:, 0]], points[faces[:, 2]] - points[faces[:, 0]]), axis=1)
    faces = faces[size > 1.0]                                                                   # none at the zenith without a surface
    return glb.Mesh("SM_Sky", points, -out, [np.stack([turn / (2.0 * np.pi), np.sin(high)], 1)], {"Sky": faces})


def run():
    FOLDER.mkdir(parents=True, exist_ok=True)
    made = []
    for name, picture in (("T_Stars", map_of_stars()), ("T_Billows", volume())):
        made.append(FOLDER / f"{name}.png")
        Image.fromarray(picture, "RGBA").save(made[-1])
    made.append(FOLDER / "T_Moon.png")
    made[-1].write_bytes(MOON.read_bytes())
    made.append(FOLDER / "SM_Sky.glb")
    glb.write(made[-1], [dome()])
    print(f"heaven: {len(stars())} stars, {sum(path.stat().st_size for path in made) / 1e6:.1f} MB")
    return made


def fetch(folder):
    """Data/stars.bin and Data/moon.png, from heasarc_bsc5p.tdat.gz and lroc_color_2k.jpg in a folder."""
    text = gzip.open(folder / "heasarc_bsc5p.tdat.gz").read().decode("latin1")
    names = next(line for line in text.splitlines() if line.startswith("line[1]")).split("=")[1].split()
    rows = [dict(zip(names, line.split("|"))) for line in text[text.index("<DATA>") + 7:text.index("<END>")].splitlines() if line.strip()]
    number = lambda row, key: float(row[key]) if row[key].strip() else np.nan
    table = np.array([[number(row, key) for key in ("ra", "dec", "vmag", "bv_color")] for row in rows], "<f4")
    table = table[np.isfinite(table[:, :3]).all(1)]                                             # fourteen entries are novae and galaxies that are not there any more
    table[np.argsort(table[:, 2])].tofile(STARS)

    # The near side as we see it: a disc that touches the borders of the picture, north up, longitude 90 east on the right.
    size, whole = 256, np.asarray(Image.open(folder / "lroc_color_2k.jpg").convert("L"), float)
    x, y = np.meshgrid((np.arange(4 * size) + 0.5) / (2 * size) - 1.0, 1.0 - (np.arange(4 * size) + 0.5) / (2 * size))
    far = np.hypot(x, y)
    x, y = x / np.maximum(far, 1.0), y / np.maximum(far, 1.0)                                   # beyond the edge, the colour of the edge
    east, north = np.arctan2(x, np.sqrt(np.maximum(1.0 - x * x - y * y, 0.0))), np.arcsin(np.clip(y, -1.0, 1.0))
    u, v = (east / (2.0 * np.pi) + 0.5) * whole.shape[1], (0.5 - north / np.pi) * whole.shape[0]
    disc = whole[np.clip(v.astype(int), 0, whole.shape[0] - 1), np.clip(u.astype(int), 0, whole.shape[1] - 1)].reshape(size, 4, size, 4).mean((1, 3))
    Image.fromarray(np.round(disc).astype(np.uint8), "L").save(MOON, optimize=True)
    print(f"{len(table)} stars, {STARS.stat().st_size} bytes; moon {MOON.stat().st_size} bytes, mean {disc.mean():.0f}")


if __name__ == "__main__":
    fetch(pathlib.Path(sys.argv[1]))
