"""Heights of the whole world every 50 cm, from the laser survey: what route, road, terrain and city stand on.

Points are at frame.X0 + i / 2, frame.Z0 + j / 2, in arrays [j, i]. The sea is cut out and given a bed.
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from . import frame, ign, sources

STEP = 0.5
NX, NZ = int((frame.X1 - frame.X0) / STEP) + 1, int((frame.Z1 - frame.Z0) / STEP) + 1
_kept = {}


def survey():
    """Bare ground as measured, NaN on the open sea."""
    if "survey" not in _kept:
        path = frame.CACHE / "ground.npy"
        if not path.exists():
            np.save(path, ign.relief(ign.GROUND, frame.X0, frame.Z0, NX, NZ, STEP))
        _kept["survey"] = np.load(path, mmap_mode="r")
    return _kept["survey"]


def surface():
    """What a laser from above meets first, with trees and roofs, every metre: [j, i] at frame.X0 + i, frame.Z0 + j."""
    if "surface" not in _kept:
        path = frame.CACHE / "surface.npy"
        if not path.exists():
            np.save(path, ign.relief(ign.SURFACE, frame.X0, frame.Z0, NX // 2 + 1, NZ // 2 + 1, 1.0, post=1.0))
        _kept["surface"] = np.load(path, mmap_mode="r")
    return _kept["surface"]


def water():
    """True where there is sea or harbour, every metre."""
    if "water" not in _kept:
        height = np.nan_to_num(np.array(survey()[::2, ::2]))
        meta = sources.meta()
        web = np.fromfile(sources.WORLD / "terrain.bin", "<u2").reshape(meta["nz"], meta["nx"]) * meta["hscale"] + meta["hoff"]
        zz, xx = np.meshgrid((frame.Z0 + np.arange(height.shape[0]) - meta["z0"]) / 5.0, (frame.X0 + np.arange(height.shape[1]) - meta["x0"]) / 5.0, indexing="ij")
        deep = ndimage.map_coordinates(web, [zz, xx], order=1, mode="nearest") < -5.0
        wet = (np.abs(height) < 0.6) & ndimage.binary_dilation(deep, iterations=30)
        # In Monaco the edge of the water is known quay by quay: the sea is what can be reached from the open without crossing it. The survey alone would leave the moored yachts as land.
        quays = sources.quays()
        corner = np.floor(np.min(np.concatenate(quays), 0)).astype(int) - (frame.X0, frame.Z0)
        size = np.ceil(np.ptp(np.concatenate(quays), axis=0)).astype(int) + 1
        edge = Image.new("L", tuple(int(v) for v in size), 0)
        for line in quays:
            ImageDraw.Draw(edge).line([tuple(float(v) for v in point) for point in line - (frame.X0, frame.Z0) - corner], fill=1)
        parts, _ = ndimage.label(np.array(edge) == 0)
        window = np.s_[corner[1]:corner[1] + size[1], corner[0]:corner[0] + size[0]]
        wet[window] = parts == parts[-1, -1]
        # Rocks awash and what is left of boats at sea.
        dry, count = ndimage.label(~wet)
        area = np.bincount(dry.ravel(), minlength=count + 1)
        wet |= (area[dry] < 150) & deep
        parts, count = ndimage.label(wet)
        area = np.bincount(parts.ravel(), minlength=count + 1)
        area[0] = 0
        _kept["water"] = area[parts] > 5000
    return _kept["water"]


def ground():
    """Bare ground every 50 cm, without holes; the bed of the sea falls away from the shore."""
    if "ground" not in _kept:
        path = frame.CACHE / "bed.npy"
        if not path.exists():
            wet = water()
            depth = np.minimum(0.8 + 0.22 * ndimage.distance_transform_edt(wet[::2, ::2], sampling=2.0), 14.0).astype(np.float32)
            j, i = np.minimum(np.arange(NZ) // 4, depth.shape[0] - 1), np.minimum(np.arange(NX) // 4, depth.shape[1] - 1)
            out = np.array(survey())
            under = wet[np.minimum(np.arange(NZ) // 2, wet.shape[0] - 1)][:, np.minimum(np.arange(NX) // 2, wet.shape[1] - 1)]
            out = np.where(under | np.isnan(out), -depth[j][:, i], out).astype(np.float32)
            np.save(path, out)
        _kept["ground"] = np.load(path, mmap_mode="r")
    return _kept["ground"]


def at(grid, x, z, step=STEP):
    """Heights of a grid at any points, by bilinear interpolation."""
    fx, fz = np.clip((np.asarray(x) - frame.X0) / step, 0, grid.shape[1] - 1.001), np.clip((np.asarray(z) - frame.Z0) / step, 0, grid.shape[0] - 1.001)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    return (grid[j, i] * (1 - u) + grid[j, i + 1] * u) * (1 - v) + (grid[j + 1, i] * (1 - u) + grid[j + 1, i + 1] * u) * v


def run():
    wet = water()
    height = ground()
    print(f"relief: {NX} x {NZ} heights, {height.min():.0f} to {height.max():.0f} m, {100 * wet.mean():.0f} % of sea")
