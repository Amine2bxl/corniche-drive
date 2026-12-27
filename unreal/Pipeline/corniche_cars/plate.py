"""Number plates as objects: a pressed sheet in a holder, set against the bumper."""
import numpy as np

from . import studio
from .shape import Shape, joined, smoothed

SIZE = (0.520, 0.110)                           # of the long French and Monegasque plates


def slab(width, height, thick, corner, slot, around=6):
    """A sheet with round corners and softened edges: x to the right, y up, its back at z = 0."""
    turn = np.linspace(0, np.pi / 2, around)
    outline = np.concatenate([np.stack([sx * (width / 2 - corner) + corner * np.cos(a), sy * (height / 2 - corner) + corner * np.sin(a)], 1)
                              for sx, sy, a in ((1, 1, turn), (-1, 1, turn + np.pi / 2), (-1, -1, turn + np.pi), (1, -1, turn + 1.5 * np.pi))])
    soft, count = min(thick, corner) * 0.35, len(outline)
    inner = outline * (1 - 2 * soft / np.array([width, height]))
    rings = [np.column_stack([outline, np.zeros(count)]), np.column_stack([outline, np.full(count, thick - soft)]), np.column_stack([inner, np.full(count, thick)])]
    points = np.concatenate(rings + [[[0.0, 0.0, thick]], [[0.0, 0.0, 0.0]]])
    i, j = np.arange(count), (np.arange(count) + 1) % count
    faces = [np.stack([a * count + i, a * count + j, (a + 1) * count + j], 1) for a in range(2)] + [np.stack([a * count + i, (a + 1) * count + j, (a + 1) * count + i], 1) for a in range(2)]
    faces += [np.stack([2 * count + i, 2 * count + j, np.full(count, 3 * count)], 1), np.stack([j, i, np.full(count, 3 * count + 1)], 1)]
    return smoothed(points, np.concatenate(faces), 40.0, slot=slot)


def seat(tree, height, front, gap=0.009):
    """Where a plate rests on the body: a place and the slope of its face, so that it touches the parts that stand out and hides as little as possible."""
    side = 1.0 if front else -1.0
    found = []
    for across in np.linspace(-0.5, 0.5, 9) * SIZE[0]:
        for up in np.linspace(-0.5, 0.5, 5) * SIZE[1]:
            hit = tree.ray_cast((side * 4.0, float(height + up), float(across)), (-side, 0.0, 0.0), 4.0)
            if hit[0] is not None:
                found.append((up, side * hit[0][0]))
    if not found:
        raise SystemExit(f"Nothing behind the number plate at a height of {height:.2f} m")
    up, out = np.array(found).T
    slopes = np.linspace(-0.45, 0.45, 91)
    offsets = [np.max(out - slope * up) for slope in slopes]
    best = int(np.argmin([offset + 0.08 * abs(slope) + np.mean(slope * up - out) for slope, offset in zip(slopes, offsets)]))
    return side * (offsets[best] + gap), slopes[best]


def made(text, tree, height, front):
    x, slope = seat(tree, height, front)
    width, tall = SIZE
    letters, faces = studio.lettering(text, 0.073, 0.0012, spacing=1.15)
    sheet = slab(width, tall, 0.0014, 0.007, "CarPlate")
    border = [slab(width - 0.012, 0.0016, 0.0009, 0.0006, "CarPlateText", 2), slab(0.0016, tall - 0.012, 0.0009, 0.0006, "CarPlateText", 2)]
    shapes = [slab(width + 0.022, tall + 0.022, 0.009, 0.010, "CarMatte"), sheet.placed(sheet.points + [0, 0, 0.0092]), (lambda shape: shape.placed(shape.points + [0, 0, 0.0104]))(smoothed(letters, faces, 35.0, slot="CarPlateText"))]
    for part, places in zip(border, ((0, tall / 2 - 0.006), (width / 2 - 0.006, 0))):
        shapes += [part.placed(part.points + [side * places[0], side * places[1], 0.0104]) for side in (1, -1)]
    # Out of the page becomes forwards or backwards, up leans with the body.
    side = 1.0 if front else -1.0
    out, up = np.array([side, -slope, 0.0]) / np.hypot(1, slope), np.array([side * slope, 1.0, 0.0]) / np.hypot(1, slope)
    axes = np.stack([np.cross(up, out), up, out])
    shapes = [shape.placed(shape.points @ axes + [x, height, 0.0], shape.normals @ axes) for shape in shapes]
    return [joined([shape for shape in shapes if shape.slot == slot]) for slot in ("CarMatte", "CarPlate", "CarPlateText")]
