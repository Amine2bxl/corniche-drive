"""Triangles as arrays: joining, cutting, rounding off, normals. numpy only, so that it runs inside Blender as well as in the tests."""
import dataclasses

import numpy as np


@dataclasses.dataclass
class Shape:
    """One material. Corners that share a point share its normal and its coordinates; at a crease there are two points in one place."""
    points: np.ndarray                         # [n, 3] metres
    normals: np.ndarray                        # [n, 3]
    faces: np.ndarray                          # [m, 3]
    uv: np.ndarray | None = None               # [n, 2]
    slot: str = ""

    def placed(self, points, normals=None):
        return dataclasses.replace(self, points=np.asarray(points, float), normals=self.normals if normals is None else np.asarray(normals, float))

    def taken(self, faces):
        """The same with some of its triangles, and only the points that they need."""
        used, faces = np.unique(faces, return_inverse=True)
        return dataclasses.replace(self, points=self.points[used], normals=self.normals[used], faces=faces.reshape(-1, 3), uv=None if self.uv is None else self.uv[used])


def unit(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=-1, keepdims=True), 1e-12)


def joined(shapes):
    """Several shapes of one material as one."""
    shapes = [shape for shape in shapes if len(shape.faces)]
    starts = np.cumsum([0] + [len(shape.points) for shape in shapes])
    uv = None if all(shape.uv is None for shape in shapes) else np.concatenate([np.zeros((len(shape.points), 2)) if shape.uv is None else shape.uv for shape in shapes])
    return Shape(np.concatenate([shape.points for shape in shapes]), np.concatenate([shape.normals for shape in shapes]), np.concatenate([shape.faces + start for shape, start in zip(shapes, starts)]), uv, shapes[0].slot)


def places(points, grain=2e-5):
    """A number for each place: points of a crease, or of two pieces that touch, get the same one."""
    x, y, z = np.round(np.asarray(points) / grain).astype(np.int64).T + (1 << 20)
    if len(x) and not (min(x.min(), y.min(), z.min()) >= 0 and max(x.max(), y.max(), z.max()) < 1 << 21):
        raise ValueError("points further than 20 m from the origin")
    return np.unique((x << 42) | (y << 21) | z, return_inverse=True)[1].reshape(-1)


def _pairs(pairs):
    """The different ones among pairs of numbers, and which of them each pair is."""
    base = int(pairs.max()) + 1
    keys, inverse = np.unique(pairs[:, 0].astype(np.int64) * base + pairs[:, 1], return_inverse=True)
    return np.stack([keys // base, keys % base], 1), inverse.reshape(-1)


def crosses(points, faces):
    """Twice the surface of each triangle, along its normal."""
    a, b, c = (points[faces[:, k]] for k in range(3))
    return np.cross(b - a, c - a)


def cleaned(shape):
    """Without the triangles that have no surface, and with a normal for every point: a few of the source models have lost theirs."""
    flat = _flat(shape.points, shape.faces)
    shape = shape.taken(shape.faces[~flat]) if flat.any() else shape
    bare = np.linalg.norm(shape.normals, axis=1) < 0.5
    if bare.any():
        across, corners = np.repeat(crosses(shape.points, shape.faces), 3, axis=0), shape.faces.reshape(-1)
        mean = unit(np.stack([np.bincount(corners, across[:, k], len(shape.points)) for k in range(3)], 1))
        shape = dataclasses.replace(shape, normals=np.where(bare[:, None], mean, shape.normals))
    return shape


def _flat(points, faces):
    where = places(points)[faces]
    return (where[:, 0] == where[:, 1]) | (where[:, 1] == where[:, 2]) | (where[:, 2] == where[:, 0]) | (np.linalg.norm(crosses(points, faces), axis=1) < 1e-12)


def pieces(shape):
    """A number for each triangle: the same for all those that hang together."""
    where = places(shape.points)[shape.faces]
    label = np.arange(where.max() + 1)
    while True:
        low = label[where].min(1)
        new = label.copy()
        for k in range(3):
            np.minimum.at(new, where[:, k], low)
        new = new[new]
        if np.array_equal(new, label):
            return np.unique(label[where[:, 0]], return_inverse=True)[1]
        label = new


def refined(shape, longest=np.inf, sag=0.0005, crease=50.0):
    """Cuts edges and bends the pieces along the normals of the points, as PN triangles do (Vlachos and others, 2001): where a straight edge leaves the curved surface by more than `sag`, and where it is longer than `longest`.

    Large panels of the source models have edges of ten centimetres: their outline shows corners in close views, and dents could not follow the metal.
    Both sides of an edge give the same new place even where their normals differ, so that nothing opens; edges between directions further apart than `crease` stay straight.
    Normals stay what they were between the old points: the bent ones of the paper draw teeth along the narrow edges of a body.
    """
    points, normals, faces, uv = shape.points, shape.normals, shape.faces, shape.uv
    for _ in range(8):
        where = places(points)
        ends = np.stack([faces, np.roll(faces, -1, 1)], -1).reshape(-1, 2)                       # corner k to corner k + 1
        # The order of the two ends comes from their places, so that both sides do the same sums in the same order.
        ends = np.where((where[ends[:, 0]] <= where[ends[:, 1]])[:, None], ends, ends[:, ::-1])
        edges, edge = _pairs(ends)
        a, b = edges.T
        way = points[b] - points[a]
        size, n, m = np.linalg.norm(way, axis=1), normals[a], normals[b]
        lift = -((way * n).sum(1)[:, None] * n - (way * m).sum(1)[:, None] * m) / 8.0
        soft = ((n * m).sum(1) > np.cos(np.radians(crease))) & (np.linalg.norm(lift, axis=1) < 0.12 * size)
        # One lift for all the edges that lie on each other; none if one of them is straight.
        same = _pairs(where[edges])[1]
        count = np.bincount(same)
        lift = (np.stack([np.bincount(same, np.where(soft, lift[:, k], 0.0)) / count for k in range(3)], 1) * (np.bincount(same, ~soft) == 0)[:, None])[same]
        cut = (size > longest) | (np.linalg.norm(lift, axis=1) > sag)
        if not cut.any():
            break
        a, b, lift = a[cut], b[cut], lift[cut]
        new = np.full(len(edges), -1)
        new[cut] = len(points) + np.arange(len(a))
        mean = normals[a] + normals[b]
        mean = np.where((np.linalg.norm(mean, axis=1) < 1e-3)[:, None], normals[a], mean)               # the two sides of a sheet
        points, normals = np.concatenate([points, (points[a] + points[b]) / 2 + lift]), np.concatenate([normals, unit(mean)])
        if uv is not None:
            uv = np.concatenate([uv, (uv[a] + uv[b]) / 2])
        faces = _cut(points, faces, new[edge].reshape(-1, 3))
    return dataclasses.replace(shape, points=points, normals=normals, faces=faces, uv=uv)


def _cut(points, faces, new):
    """Triangles once some of their edges have a point in the middle; `new` holds it, or -1."""
    number = (new >= 0).sum(1)
    out = [faces[number == 0]]
    for count in (1, 2):
        some = number == count
        # Turn each triangle until its first edge is the one that is cut, or the one that is not.
        turn = np.argmax((new[some] >= 0) == (count == 1), 1)
        order = (turn[:, None] + np.arange(3)) % 3
        (a, b, c), (ab, bc, ca) = np.take_along_axis(faces[some], order, 1).T, np.take_along_axis(new[some], order, 1).T
        if count == 1:
            out += [np.stack([a, ab, c], 1), np.stack([ab, b, c], 1)]
        else:
            shorter = np.linalg.norm(points[a] - points[bc], axis=1) < np.linalg.norm(points[b] - points[ca], axis=1)
            out += [np.stack([c, ca, bc], 1), np.where(shorter[:, None], np.stack([a, b, bc], 1), np.stack([a, b, ca], 1)), np.where(shorter[:, None], np.stack([a, bc, ca], 1), np.stack([b, bc, ca], 1))]
    (a, b, c), (ab, bc, ca) = faces[number == 3].T, new[number == 3].T
    out += [np.stack([a, ab, ca], 1), np.stack([ab, b, bc], 1), np.stack([ca, bc, c], 1), np.stack([ab, bc, ca], 1)]
    return np.concatenate(out)


def smoothed(points, faces, crease=30.0, uv=None, slot=""):
    """A shape with normals of its own: the mean of the triangles around a point that lie within `crease` degrees of each other."""
    faces = faces[~_flat(points, faces)]
    where = places(points)
    across = crosses(points, faces)
    flat = unit(across)
    corner_place, corner_face = where[faces].reshape(-1), np.repeat(np.arange(len(faces)), 3)
    # Every corner meets every triangle at its place.
    order = np.argsort(corner_place, kind="stable")
    count = np.bincount(corner_place)
    start = np.cumsum(count) - count
    many = count[corner_place]
    mine = np.repeat(np.arange(len(corner_place)), many)
    other = corner_face[order[np.arange(many.sum()) - np.repeat(np.cumsum(many) - many, many) + start[corner_place[mine]]]]
    close = (flat[corner_face[mine]] * flat[other]).sum(1) > np.cos(np.radians(crease))
    normals = unit(np.stack([np.bincount(mine[close], across[other[close], k], len(corner_place)) for k in range(3)], 1))
    # Corners that agree share a point again.
    source = faces.reshape(-1)
    keys = np.concatenate([source[:, None] if uv is not None else corner_place[:, None], np.round(normals * 500).astype(np.int64)], 1)
    _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return Shape(points[source[first]], normals[first], inverse.reshape(-1, 3), None if uv is None else uv[source[first]], slot)
