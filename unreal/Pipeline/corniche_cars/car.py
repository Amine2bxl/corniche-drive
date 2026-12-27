"""Puts a car together from the parts of its source models: what goes to Unreal, how it moves, where its lamps are."""
import dataclasses

import numpy as np

from . import plate, studio, table, wheel
from .shape import Shape, crosses, joined, pieces, refined, unit

# Longest edges in metres of what can be dented; the rest is only cut where it is curved.
LONGEST = {"CarPaint": 0.055, "CarRoof": 0.080, "CarTrim": 0.120, "CarGloss": 0.200}
PLATES = {"RS6": (0.40, 0.66), "SVJ": (0.245, 0.42)}                   # height of their middle in the source models; under the exhausts at the back of the SVJ


def gathered(car):
    """All the parts of the source models of a car, without the bodywork of other makers."""
    out = {}
    for file in car.files:
        for (group, material), shapes in studio.opened(file).items():
            if not group.startswith("kit_") and not group.startswith("plate"):
                out.setdefault((group, material), []).extend(shapes)
    known = {(group, material) for part in (table.OUTSIDE, table.INSIDE) for group, materials in part.items() for material in materials} | {("steer", material) for material in table.STEERING}
    known |= {(group, "glass") for group in table.PANES} | {("body", material) for material in table.COVERS} | {(group, material) for group in ("WF", "WR") for material in table.CALIPER}
    strangers = sorted(set(out) - known)
    if strangers:
        raise SystemExit(f"{car.name}: no place planned for the parts {strangers}. Add them to table.py.")
    return out


def seated(car, shape, slot):
    """A part that belongs to the body, in the axes made here."""
    ahead = np.array([0.0, 0.0, 1e-3])
    stretch = (car.seated(shape.points + ahead) - car.seated(shape.points - ahead))[:, 0] / 2e-3 / car.scale
    normals = table.turned(shape.normals)
    normals[:, 0] /= stretch
    return Shape(car.seated(shape.points), unit(normals), shape.faces, shape.uv, slot)


def _group(car, parts, plan):
    return [seated(car, shape, slot) for group, materials in plan.items() for material, slot in materials.items() for shape in parts.get((group, material), [])]


def _merged(shapes, sag=0.0005):
    """One shape for each material, cut finely where it is curved."""
    return [refined(joined([shape for shape in shapes if shape.slot == slot]), LONGEST.get(slot, np.inf), sag) for slot in sorted({shape.slot for shape in shapes})]


def _plane(axis):
    """Directions in the plane of a steering wheel whose axis looks at the driver: to the right, upwards."""
    across = unit(np.cross([0.0, 1.0, 0.0], axis))
    across *= np.sign(across[2])
    up = unit(np.cross(axis, across))
    return across, up * np.sign(up[1])


def _middle(shapes, axis):
    """Middle of the circle that the rim of a steering wheel follows; its lower part, often flat, does not count."""
    across, up = _plane(axis)
    rim = max((shape for shape in shapes if shape.slot == "CarRimLeather"), key=lambda shape: np.ptp(shape.points @ across))
    label = pieces(rim)
    points = max((rim.points[np.unique(rim.faces[label == k])] for k in range(label.max() + 1)), key=lambda points: np.ptp(points @ across))
    x, y, z = points @ across, points @ up, points @ axis
    cx, cy = (x.min() + x.max()) / 2, (y.min() + y.max()) / 2
    for _ in range(4):
        sector = ((np.arctan2(y - cy, x - cx) + np.pi) / (2 * np.pi) * 72).astype(int) % 72
        far = np.hypot(x - cx, y - cy)
        outer = np.array([mine[np.argmax(far[mine])] for mine in (np.nonzero(sector == k)[0] for k in range(72)) if len(mine)])
        outer = outer[y[outer] - cy > -0.6 * far[outer]]
        cx, cy, _ = np.linalg.lstsq(np.column_stack([2 * x[outer], 2 * y[outer], np.ones(len(outer))]), x[outer] ** 2 + y[outer] ** 2, rcond=None)[0]
    return across * cx + up * cy + axis * (z.min() + z.max()) / 2


def _paddles(shapes, axis):
    """Cuts the two shift paddles out of the steering wheel, in which the source has them welded: [left, right] with the place of their hinges, and the rest."""
    across, up = _plane(axis)
    found, rest = {}, []
    for shape in shapes:
        label = pieces(shape)
        taken = np.zeros(len(label), bool)
        for piece in range(label.max() + 1):
            mine = label == piece
            used = np.unique(shape.faces[mine])
            if not 100 < len(used) < 400:
                continue
            x, y, z = shape.points[used] @ across, shape.points[used] @ up, shape.points[used] @ axis
            if x.min() * x.max() > 0 and min(abs(x.min()), abs(x.max())) > 0.05 and np.ptp(x) > 0.07 and np.ptp(y) > 0.09 and y.min() > -0.05:
                found.setdefault(x.mean() > 0, []).append((shape, mine, x, z))
                taken |= mine
        rest.append(shape.taken(shape.faces[~taken]) if taken.any() else shape)
    if sorted(map(len, found.values())) != [1, 1]:
        raise SystemExit(f"Expected one shift paddle on each side, found {({'right' if k else 'left': len(v) for k, v in found.items()})}")
    out = []
    for right in (False, True):
        shape, mine, x, z = found[right][0]
        hinge = across * (x.min() if right else x.max()) + axis * z.mean()
        paddle = shape.taken(shape.faces[mine])
        out.append((Shape(paddle.points - hinge, paddle.normals, paddle.faces, None, "CarPaddle"), hinge))
    return out, [shape for shape in rest if len(shape.faces)], up


def _middles(shapes, slot):
    """Middles of the lamps of one kind: on both sides of the car, in front and at the back."""
    points = [shape.points[np.unique(shape.faces)] for shape in shapes if shape.slot == slot]
    points = np.concatenate(points) if points else np.zeros((0, 3))
    corners = [points[(points[:, 0] * end > 0.5) & (points[:, 2] * side > 0.05)] for end in (1, -1) for side in (-1, 1)]
    return [((some.min(0) + some.max(0)) / 2).round(4).tolist() for some in corners if len(some)]


def _aimed(shapes, eye):
    """Mirrors set for the driver. The glass stays in its housing; only its normals turn, and they are what reflections follow."""
    out = []
    for shape in shapes:
        if shape.slot != "CarMirror":
            out.append(shape)
            continue
        side = np.where(np.abs(shape.points[:, 2]) < 0.3, 0, np.sign(shape.points[:, 2]))[shape.faces[:, 0]]
        for which in np.unique(side):
            glass = shape.taken(shape.faces[side == which])
            middle = (glass.points.min(0) + glass.points.max(0)) / 2
            back = unit(np.array([-1.0, -0.02, 0.10 * which]))
            faces = crosses(glass.points, glass.faces)
            wanted, has = unit(unit(eye - middle) + back), unit(faces[faces @ (eye - middle) > 0].sum(0))
            # The shortest turn from one direction to the other (Rodrigues).
            axis, cosine = np.cross(has, wanted), float(has @ wanted)
            x, y, z = axis
            skew = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
            turn = np.eye(3) + skew + skew @ skew / (1 + cosine)
            out.append(glass.placed(glass.points, glass.normals @ turn.T))
    return out


def made(car):
    """Meshes of a car: {name: (shapes, role, place)}, and the facts the game needs beside them."""
    from mathutils.bvhtree import BVHTree
    parts = gathered(car)
    outside, inside = _group(car, parts, table.OUTSIDE), _group(car, parts, table.INSIDE)
    if car.name == "RS6":                                               # the source has no glass in its inside mirror
        glass = plate.slab(0.236, 0.062, 0.0015, 0.028, "CarMirror")
        backwards = np.array([[0, 0, 1.0], [0, 1.0, 0], [-1.0, 0, 0]])
        glass = glass.placed(glass.points @ backwards + car.seated([0.0, 1.227, 0.572]), glass.normals @ backwards)
        shows = unit(crosses(glass.points, glass.faces))[:, 0] < -0.5   # only its face towards the driver is silvered
        inside += [glass.taken(glass.faces[shows]), dataclasses.replace(glass.taken(glass.faces[~shows]), slot="CarPiano")]
    outside, inside = _aimed(outside, car.seated(car.eye)), _aimed(inside, car.seated(car.eye))
    shell = _merged(outside)
    everything = joined([Shape(shape.points, shape.normals, shape.faces) for shape in shell])
    tree = BVHTree.FromPolygons(everything.points.tolist(), everything.faces.tolist())
    plates = [shape for height, front in zip(PLATES[car.name], (True, False)) for shape in plate.made(car.plate, tree, car.seated([0.0, height, 2.0 if front else -2.0])[1], front)]
    shell = _merged_with(shell, plates)
    axis = unit(table.turned(car.steering["axis"]))
    steering = [Shape(table.turned(shape.points) * car.scale, table.turned(shape.normals), shape.faces, shape.uv, slot) for material, slot in table.STEERING.items() for shape in parts.get(("steer", material), [])]
    middle = _middle(steering, axis)
    centre = car.seated(np.array([-middle[2], middle[1], middle[0]]) / car.scale)       # the way back to the axes of the source
    paddles, steering, up = _paddles([shape.placed(shape.points - middle) for shape in steering], axis)
    panes = [seated(car, shape, slot) for group, slot in table.PANES.items() for shape in parts.get((group, "glass"), [])] + [seated(car, shape, slot) for material, slot in table.COVERS.items() for shape in parts.get(("body", material), [])]
    out = {"Shell": (shell, "shell", (0, 0, 0)), "Cabin": (_merged(inside, 0.001), "cabin", (0, 0, 0)), "Glass": (_merged(panes), "glass", (0, 0, 0)), "Steering": (_merged(steering), "steering", centre)}
    for (paddle, hinge), side in zip(paddles, ("Left", "Right")):
        out[f"Paddle{side}"] = ([paddle], f"paddle{side.lower()}", centre + hinge)
    for k, (axle, which, name) in enumerate(zip(car.axles, ("WF", "WR"), ("Front", "Rear"))):
        out[f"Wheel{name}"] = (wheel.made(car, axle), f"wheel{name.lower()}", (0, 0, 0))
        for left, side in ((True, "Left"), (False, "Right")):
            out[f"Caliper{name}{side}"] = (wheel.caliper(parts, axle, which, left), f"caliper{2 * k + (0 if left else 1)}", (0, 0, 0))
    facts = {
        "eye": car.seated(car.eye), "gaze": car.seated(car.gaze), "bonnet": car.seated(car.bonnet), "exhausts": [car.seated(place) for place in car.exhausts],
        "steering": {"centre": centre, "axis": axis, "up": up, "paddles": car.steering["paddles"]},
        "lamps": {name: _middles(shell, slot) for name, slot in (("front", "CarLampFront"), ("fog", "CarLampFog"), ("rear", "CarLampRear"), ("brake", "CarLampBrake"), ("turn", "CarLampTurn"), ("reverse", "CarLampReverse"))},
        "wheels": [{"place": [side_x * car.wheelbase / 2, axle.hub, side * axle.track / 2], "radius": axle.radius, "width": axle.width} for side_x, axle in ((1, car.axles[0]), (-1, car.axles[1])) for side in (-1, 1)]}
    return out, facts


def _merged_with(shapes, more):
    slots = {shape.slot: shape for shape in shapes}
    for shape in more:
        slots[shape.slot] = joined([slots[shape.slot], shape]) if shape.slot in slots else shape
    return [slots[slot] for slot in sorted(slots)]
