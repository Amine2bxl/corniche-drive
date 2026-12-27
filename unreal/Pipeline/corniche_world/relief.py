"""Heights of the whole world every 50 cm, from the laser survey: what route, road, terrain and city stand on.

Points are at frame.X0 + i / 2, frame.Z0 + j / 2, in arrays [j, i]. The sea is cut out and given a bed.
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from . import frame, ign, moorings, sources

STEP = 0.5
NX, NZ = int((frame.X1 - frame.X0) / STEP) + 1, int((frame.Z1 - frame.Z0) / STEP) + 1
_kept = {}


def survey():
    """Bare ground as measured, NaN on the open sea."""
    if "survey" not in _kept:
        _kept["survey"] = frame.kept("ground", lambda: ign.relief(ign.GROUND, frame.X0, frame.Z0, NX, NZ, STEP))
    return _kept["survey"]


def surface():
    """What a laser from above meets first, with trees and roofs, every metre: [j, i] at frame.X0 + i, frame.Z0 + j."""
    if "surface" not in _kept:
        _kept["surface"] = frame.kept("surface", lambda: ign.relief(ign.SURFACE, frame.X0, frame.Z0, NX // 2 + 1, NZ // 2 + 1, 1.0, post=1.0))
    return _kept["surface"]


def mosaic(layer, size=2048):
    """A layer of aerial photographs over the whole map, one metre to a pixel: [j, i, 3]."""
    rows, columns = NZ // 2 + 1, NX // 2 + 1
    corners = [(i, j, min(size, columns - i), min(size, rows - j)) for j in range(0, rows - 1, size) for i in range(0, columns - 1, size)]
    out = np.zeros((rows, columns, 3), np.uint8)
    for (i, j, w, h), path in zip(corners, ign.many([ign.picture(layer, frame.X0 + i, frame.Z0 + j, w, h, 1.0) for i, j, w, h in corners])):
        out[j:j + h, i:i + w] = np.asarray(Image.open(path).convert("RGB"))
    return out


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
        quay = np.zeros(wet.shape, bool)
        quay[window] = parts != parts[-1, -1]
        _kept["quay"] = quay
        # Rocks awash and what is left of boats at sea.
        dry, count = ndimage.label(~wet)
        area = np.bincount(dry.ravel(), minlength=count + 1)
        wet |= (area[dry] < 150) & deep
        parts, count = ndimage.label(wet)
        area = np.bincount(parts.ravel(), minlength=count + 1)
        area[0] = 0
        wet = area[parts] > 5000
        # The web map is too coarse for the shallows along the beaches, for small harbours and for its own border. Water is flat, in both surveys at the level of the sea, dark and blue; boats stand on it where the ground has none.
        above = np.nan_to_num(np.array(surface()))
        photo = ndimage.uniform_filter(mosaic(ign.PHOTO).astype(np.float32), (5, 5, 1))
        dark = (np.abs(height) < 0.5) & (above < 0.5) & (photo.mean(-1) < 95.0) & (photo[..., 2] > photo[..., 0] + 4.0)
        wet = ndimage.binary_propagation(wet, np.ones((3, 3), bool), wet | dark)
        moored = (np.abs(height) < 0.5) & (above - height > 0.35) & ~quay
        wet = ndimage.binary_dilation(wet, np.ones((3, 3), bool), iterations=40, mask=wet | moored)
        dry, count = ndimage.label(~wet)
        area = np.bincount(dry.ravel(), minlength=count + 1)
        wet = wet | ((area[dry] < 150) & (height < 0.6) & ~quay)
        # What was measured by hand: pontoons are meshes of their own over the water, and two corners where the survey has boats.
        floating = Image.new("1", (wet.shape[1], wet.shape[0]), 0)
        for outline in [*moorings.WATER, *(outline for _, width, axis in moorings.PONTOONS for outline in moorings.deck(width, axis, 1.0))]:
            ImageDraw.Draw(floating).polygon([(x - frame.X0, z - frame.Z0) for x, z in outline], fill=1)
        wet |= np.array(floating)
        dry, count = ndimage.label(~wet)
        _kept["water"] = wet | (np.bincount(dry.ravel(), minlength=count + 1)[dry] < 60)
    return _kept["water"]


def _swept(height, land, x0, z0):
    """The quays without the tents, lorries and ships on cradles that stood there on the day of the survey: what rises from flat ground near the water, narrower than 40 m. Every metre from x0, z0."""
    road = np.ones(height.shape, bool)
    j, i = np.round(sources.road()[:, [2, 0]] - [z0, x0]).astype(int).T
    inside = (j >= 0) & (j < height.shape[0]) & (i >= 0) & (i < height.shape[1])
    road[j[inside], i[inside]] = False
    # The water counts as the land next to it: a pier is no lump.
    away, (j, i) = ndimage.distance_transform_edt(~land, return_indices=True)
    height = height[j, i]
    floor = ndimage.grey_opening(height, size=41)
    lump = land & (ndimage.distance_transform_edt(away == 0.0) < 130.0) & (floor < 4.3) & (height - floor > 0.9) & (ndimage.distance_transform_edt(road) > 11.0)
    lump = ndimage.binary_dilation(ndimage.binary_opening(lump, iterations=1), iterations=3, mask=land)
    j, i = ndimage.distance_transform_edt(lump, return_distances=False, return_indices=True)
    height = height[j, i]
    for _ in range(40):
        height = np.where(lump, ndimage.uniform_filter(height, 7), height)
    return height, lump


def _bed():
    wet = water()
    depth = np.minimum(0.8 + 0.22 * ndimage.distance_transform_edt(wet[::2, ::2], sampling=2.0), 14.0).astype(np.float32)
    j, i = np.minimum(np.arange(NZ) // 4, depth.shape[0] - 1), np.minimum(np.arange(NX) // 4, depth.shape[1] - 1)
    out = np.array(survey())
    under = wet[np.minimum(np.arange(NZ) // 2, wet.shape[0] - 1)][:, np.minimum(np.arange(NX) // 2, wet.shape[1] - 1)]
    out = np.where(under | np.isnan(out), -depth[j][:, i], out)
    # The great breakwaters of Monaco float, or stand on piles: the survey of the ground has left them out, the one from above has their decks.
    flat = _kept["quay"] & ~wet & (np.abs(np.nan_to_num(np.array(survey()[::2, ::2]))) < 0.6)
    if flat.any():
        j, i = np.where(flat)
        box = np.s_[max(j.min() - 30, 0):j.max() + 30, max(i.min() - 30, 0):i.max() + 30]
        above, land = np.nan_to_num(np.array(surface()[box])), (_kept["quay"] & ~wet)[box]
        lost = ndimage.binary_opening(flat[box] & (ndimage.median_filter(above, 5) > 1.5), iterations=3)
        lost = ndimage.binary_dilation(lost, iterations=5, mask=land)
        deck = np.clip(ndimage.gaussian_filter(ndimage.percentile_filter(above, 25, size=25), 6.0), 1.5, 4.0)
        fine = np.s_[2 * box[0].start:2 * (box[0].start + lost.shape[0]), 2 * box[1].start:2 * (box[1].start + lost.shape[1])]
        rows, columns = out[fine].shape
        more = lambda grid: np.repeat(np.repeat(grid, 2, 0), 2, 1)[:rows, :columns]
        out[fine] = np.where(more(lost), np.maximum(out[fine], more(deck)), out[fine])
        level, lump = _swept(out[fine][::2, ::2], land, frame.X0 + box[1].start, frame.Z0 + box[0].start)
        out[fine] = np.where(more(lump), more(level), out[fine])
    return out.astype(np.float32)


def ground():
    """Bare ground every 50 cm, without holes; the bed of the sea falls away from the shore."""
    if "ground" not in _kept:
        _kept["ground"] = frame.kept("bed", _bed)
    return _kept["ground"]


def at(grid, x, z, step=STEP):
    """Heights of a grid at any points, by bilinear interpolation."""
    fx, fz = np.clip((np.asarray(x) - frame.X0) / step, 0, grid.shape[1] - 1.001), np.clip((np.asarray(z) - frame.Z0) / step, 0, grid.shape[0] - 1.001)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    return (grid[j, i] * (1 - u) + grid[j, i + 1] * u) * (1 - v) + (grid[j + 1, i] * (1 - u) + grid[j + 1, i + 1] * u) * v


def forget():
    """Drops what is worked out from the survey, not the survey itself."""
    _kept.clear()
    for name in ("ground", "surface", "bed"):
        (frame.CACHE / f"{name}.npy").unlink(missing_ok=True)


def run():
    forget()
    wet = water()
    height = ground()
    print(f"relief: {NX} x {NZ} heights, {height.min():.0f} to {height.max():.0f} m, {100 * wet.mean():.0f} % of sea")
    return []
