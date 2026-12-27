"""Wheels and brakes. In the axes of a wheel on the left of the car: x forward, y up, z to the right; the origin in the middle of the tyre, the outer face towards -z. Wheels on the right are the same ones turned by half a turn."""
import functools

import numpy as np

from . import studio, table, tyre
from .shape import Shape, joined, places, refined, smoothed, unit

LIP = 0.0175                                    # height of the edge of a rim above the seat of the tyre


@functools.cache
def store():
    return studio.opened("rims")


def _scaled(shape, scale, slot, shift=0.0):
    """A part of a rim: in the source its outer face is at x = 0 and looks towards +x, and its radius is 1. `scale` along the axle and across it."""
    scale = np.array([scale[1], scale[1], scale[0]])
    points, normals = table.turned(shape.points) * scale, unit(table.turned(shape.normals) / scale)
    points[:, 2] += shift
    return Shape(points, normals, shape.faces, None, slot)


def _above(over, under, least=0.0003, reach=0.0025):
    """Lifts `over` where it lies in or below `under`. The black inlays of one rim follow the metal so closely that both would show through each other."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons(under.points.tolist(), under.faces.tolist())
    where = places(over.points)
    lift = np.zeros(where.max() + 1)
    for k, (point, normal) in enumerate(zip(over.points, over.normals)):
        _, facing, _, far = tree.ray_cast((point + normal * reach).tolist(), (-normal).tolist(), reach + least)
        if facing is not None and np.dot(facing, normal) > 0.3:
            lift[where[k]] = max(lift[where[k]], reach - far + least)
    corners = where[over.faces]
    for _ in range(3):                                                                            # neighbours follow, so that the surface stays smooth
        high = np.repeat(lift[corners].max(1)[:, None] * 0.7, 3, 1)
        np.maximum.at(lift, corners, high)
    return over.placed(over.points + over.normals * lift[where][:, None])


def _barrel(radius, width, face):
    """The tube behind the spokes, for rims that only have a face."""
    section = np.array([(1.0, 0.004), (0.985, 0.012), (0.955, 0.05), (0.93, 0.09), (0.9, 0.12), (0.9, width - 0.045), (0.96, width - 0.022), (1.0, width - 0.012), (1.012, width - 0.012), (1.012, 0.004)])
    around = np.linspace(0, 2 * np.pi, 145)[:-1]
    ring = np.stack([np.outer(np.sin(around), section[:, 0] * radius), np.outer(np.cos(around), section[:, 0] * radius), np.tile(face + section[:, 1], (len(around), 1))], -1)
    n, m = ring.shape[:2]
    i, j = np.meshgrid(np.arange(n), np.arange(m), indexing="ij")
    a, b, c, d = i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m
    return smoothed(ring.reshape(-1, 3), np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)]), 35.0, slot="CarBarrel")


def rim(name, axle):
    parts = {material: shapes for (group, material), shapes in store().items() if group == name}
    deepest = max(-shape.points[:, 0].min() for shapes in parts.values() for shape in shapes)
    radius, face = axle.rim + LIP, -(axle.width / 2 - 0.006)
    along = min(radius * 1.05, (axle.width - 0.015) / deepest) if deepest > 0.6 else radius
    out = [_scaled(shape, (along, radius), table.RIM[material], face) for material, shapes in parts.items() for shape in shapes]
    if deepest <= 0.6:
        out.append(_barrel(radius, axle.width, face))
    return out


def disc(car, axle):
    """Brake disc and its hub. It turns with the wheel but does not follow the size of the rim."""
    from_middle, radius = car.disc
    shift = axle.track / 2 - (from_middle + (axle.track + axle.width) / 2 - axle.source[0])          # as far from the outer face as in the source
    out = [_scaled(shape, (radius * 0.55, radius), "CarHat" if material == "hat" else "CarDisc", shift) for (group, material), shapes in store().items() if group == "disc" for shape in shapes]
    # In the source its middle is 4 mm away from the axle: it would wobble.
    ring = max((shape for shape in out if shape.slot == "CarDisc"), key=lambda shape: np.ptp(shape.points[:, 1])).points
    off = (ring.min(0) + ring.max(0)) / 2 * [1, 1, 0]
    return [shape.placed(shape.points - off) for shape in out]


def made(car, axle):
    """All that turns: rim, tyre, disc; one shape for each material."""
    shapes = [refined(shape, sag=0.0001) for shape in rim(car.rim, axle)]
    metal = joined([shape for shape in shapes if shape.slot == "CarRim"])
    shapes = [_above(shape, metal) if shape.slot == "CarRimAccent" else shape for shape in shapes] + disc(car, axle) + tyre.made(axle, "CORNICHE SPORT")
    return [joined([shape for shape in shapes if shape.slot == slot]) for slot in sorted({shape.slot for shape in shapes})]


def caliper(parts, axle, which, left):
    """What holds the pads: it steers and leans with the wheel but does not turn. The source only has those on the left."""
    outer = axle.width / 2                                                                         # of the outer face from the middle of the tyre
    out = []
    for material, slot in table.CALIPER.items():
        for shape in parts.get((which, material), []):
            points = table.turned(shape.points - np.array(axle.source)) + [0.0, 0.0, -outer]
            normals, faces = table.turned(shape.normals), shape.faces
            if not left:
                points, normals, faces = points * [1, 1, -1], normals * [1, 1, -1], faces[:, ::-1]
            out.append(Shape(points, normals, faces, None, slot))
    return [joined([shape for shape in out if shape.slot == slot]) for slot in sorted({shape.slot for shape in out})]
