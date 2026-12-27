"""Tyres drawn from their size: carcass, grooves cut into the tread, raised letters on the flank.

A tyre stands in the axes of a wheel on the left of the car: x forward, y up, z to the right, the origin in its middle. Its outer flank therefore looks towards -z.
"""
import numpy as np

from .shape import Shape, joined, refined, smoothed

DEPTH = 0.0062                                  # of the grooves of a road tyre that has done a few thousand kilometres
# Straight grooves: place across the tread, -1 on the outer edge of the car, 1 on the inner one; width in millimetres; depth.
GROOVES = ((-0.42, 8.0, 1.0), (-0.02, 9.5, 1.0), (0.38, 9.5, 1.0), (0.72, 3.0, 0.7))
# Cuts across, once in every pitch: from, to, width in millimetres, depth, how far they lean along the tyre in pitches.
CUTS = ((-1.08, -0.60, 3.4, 0.85, 0.35), (0.80, 1.08, 3.4, 0.85, -0.30), (0.44, 0.67, 2.2, 0.6, 0.45), (0.05, 0.31, 1.8, 0.5, 0.35))
PITCH = 0.0335


def outline(axle):
    """Half of the section, from the bead to the middle of the tread: places across (from the middle outwards) and radii."""
    width, rim, radius = axle.width / 2, axle.rim, axle.radius
    flange, high = rim + 0.0165, radius - rim
    return np.array([
        (width - 0.0170, rim + 0.0050), (width - 0.0115, flange - 0.0030), (width - 0.0060, flange + 0.0022), (width + 0.0010, flange + 0.0060), (width + 0.0014, flange + 0.0105),   # the lip that protects the rim
        (width - 0.0018, flange + 0.0150), (width - 0.0010, rim + 0.50 * high), (width - 0.0016, rim + 0.62 * high), (width - 0.0052, radius - 0.0190),
        (width - 0.0120, radius - 0.0098), (width - 0.0215, radius - 0.0048), (width - 0.0350, radius - 0.0026), (0.55 * width, radius - 0.0010), (0.0, radius)])


def _curve(knots, step):
    """Through the knots, rounded (centripetal Catmull-Rom), a point every `step` metres."""
    knots = np.concatenate([[2 * knots[0] - knots[1]], knots, [2 * knots[-1] - knots[-2]]])
    out = []
    for a, b, c, d in zip(knots, knots[1:], knots[2:], knots[3:]):
        ta = 0.0
        tb = ta + np.linalg.norm(b - a) ** 0.5
        tc = tb + np.linalg.norm(c - b) ** 0.5
        td = tc + np.linalg.norm(d - c) ** 0.5
        t = np.linspace(tb, tc, max(2, int(np.ceil(np.linalg.norm(c - b) / step)) + 1))[:-1, None]
        ab, bc, cd = a + (b - a) * (t - ta) / (tb - ta), b + (c - b) * (t - tb) / (tc - tb), c + (d - c) * (t - tc) / (td - tc)
        abc, bcd = ab + (bc - ab) * (t - ta) / (tc - ta), bc + (cd - bc) * (t - tb) / (td - tb)
        out.append(abc + (bcd - abc) * (t - tb) / (tc - tb))
    return np.concatenate(out + [knots[-2:-1]])


def _rows(axle):
    """Section from the outer bead to the inner one: across, radius; the lines of the grid follow the walls of the straight grooves."""
    half = _curve(outline(axle), 0.0045)
    edge = axle.width / 2 - 0.0215                                                            # where the flat part of the tread ends
    tread = half[:, 0] < edge
    side = half[~tread]
    height = lambda z: np.interp(np.abs(z), half[::-1, 0], half[::-1, 1])
    lines = [np.arange(-edge, edge + 1e-9, edge / 15)]
    for place, wide, _ in GROOVES:
        middle, wide = place * edge, wide / 2000
        lines = [line[np.abs(line - middle) > wide + 0.0016] for line in lines]
        lines.append(middle + np.array([-wide - 0.0006, -wide + 0.0004, 0.0, wide - 0.0004, wide + 0.0006]))
    across = np.sort(np.concatenate(lines))
    return np.concatenate([np.stack([-side[:, 0], side[:, 1]], 1), np.stack([across, height(across)], 1), side[::-1]]), edge


def carcass(axle):
    rows, edge = _rows(axle)
    across, radius = rows.T
    place = np.where(radius > axle.radius - 0.016, across / edge, 9.0 * np.sign(across))       # -1 to 1 on the flat part of the tread, a little more on the shoulders
    sunk = np.zeros_like(across)
    for middle, wide, deep in GROOVES:
        sunk = np.maximum(sunk, np.where(np.abs(place - middle) * edge < wide / 2000, deep, 0.0))
    # Columns: in every pitch, two lines on each wall of the cuts and some in between.
    pitches = int(round(2 * np.pi * axle.radius / PITCH))
    step = 1.0 / pitches
    size = 2 * np.pi * axle.radius / pitches
    widest = max(cut[2] for cut in CUTS) / 1000 / size
    marks = np.array([0.0, 0.0008 / size, widest / 2, widest - 0.0008 / size, widest])
    columns = np.concatenate([marks, np.linspace(widest, 1.0, 7)[1:-1]])
    turn = ((np.arange(pitches)[:, None] + columns[None, :]) * step).reshape(-1)
    local = np.tile(columns, pitches)
    lean, cut = np.zeros_like(across), np.zeros((len(turn), len(across)))
    for start, end, wide, deep, slope in CUTS:
        inside = (place > start) & (place < end)
        lean[inside] = slope * (place[inside] - start)
        share = wide / 1000 / size
        cut[:, inside] = np.maximum(cut[:, inside], np.where((local > 1e-6) & (local < share - 1e-6), deep, 0.0)[:, None])
    # Rows without a cut keep a lean between those of their neighbours: the grid never folds over.
    has = np.array([any(start < p < end for start, end, *_ in CUTS) for p in place])
    order = np.argsort(place[has])
    lean = np.interp(place, place[has][order], lean[has][order]) * (np.abs(place) < 2.0)
    depth = np.maximum(cut, sunk[None, :]) * DEPTH
    angle = 2 * np.pi * (turn[:, None] + lean[None, :] * step)
    r = radius[None, :] - depth
    points = np.stack([r * np.sin(angle), r * np.cos(angle), np.broadcast_to(across, r.shape)], -1).reshape(-1, 3)
    wide, number = len(across), len(turn)
    i, j = np.meshgrid(np.arange(number), np.arange(wide - 1), indexing="ij")
    a, b = i * wide + j, ((i + 1) % number) * wide + j
    # Two triangles for each square, cut along the shorter diagonal.
    across_one = np.linalg.norm(points[a] - points[b + 1], axis=-1) < np.linalg.norm(points[b] - points[a + 1], axis=-1)
    first = np.where(across_one[..., None], np.stack([a, a + 1, b + 1], -1), np.stack([a, a + 1, b], -1))
    second = np.where(across_one[..., None], np.stack([a, b + 1, b], -1), np.stack([a + 1, b + 1, b], -1))
    return smoothed(points, np.concatenate([first.reshape(-1, 3), second.reshape(-1, 3)]), 38.0, slot="CarTyre"), rows


def raised(axle, rows, text, at, height, middle, thick=0.0007, spacing=1.05, slot="CarTyreMark"):
    """Letters on the outer flank: `at` degrees around the wheel, clockwise from the top for somebody who looks at it, `middle` the radius of their middle line."""
    from . import studio                                                                       # needs Blender; the carcass does not
    flat, faces = studio.lettering(text, height, thick, spacing=spacing)
    fine = refined(Shape(flat, np.tile([0.0, 0.0, 1.0], (len(flat), 1)), faces), 0.0045)       # short edges, or the letters would not follow the flank
    flat, faces = fine.points, fine.faces
    outer = rows[: len(rows) // 2]
    outer = outer[np.argsort(outer[:, 1])]
    radius = middle + flat[:, 1]
    # Seen from outside, from -z towards +z with y up, x runs to the left: forward is on the left of the picture.
    angle = np.radians(at) + flat[:, 0] / middle
    surface = np.interp(radius, outer[:, 1], outer[:, 0])
    points = np.stack([-radius * np.sin(angle), radius * np.cos(angle), surface - flat[:, 2] + 0.0002], -1)
    return smoothed(points, faces, 35.0, slot=slot)


def made(axle, name):
    """Carcass and letters."""
    body, rows = carcass(axle)
    wide, share, rim = axle.tyre
    flange, room = axle.rim + 0.0165 + 0.0165, axle.radius - 0.0190 - axle.rim - 0.0165 - 0.0165
    big, small = flange + 0.52 * room, flange + 0.50 * room
    size = f"{wide}/{share} ZR{rim}"
    brand = [raised(axle, rows, name, at, 0.62 * room, big, slot="CarTyreBrand") for at in (0.0, 180.0)]
    marks = [raised(axle, rows, text, at, 0.24 * room, small + shift * room, 0.0005) for text, at, shift in
              ((size, 62.0, 0.16), ("EXTRA LOAD  TUBELESS  RADIAL", 62.0, -0.18), (size, 242.0, 0.16), ("OUTSIDE  MADE FOR CORNICHE DRIVE", 242.0, -0.18), ("CD 3225", 118.0, 0.0), ("CD 3225", 298.0, 0.0))]
    return [body, joined(brand), joined(marks)]
