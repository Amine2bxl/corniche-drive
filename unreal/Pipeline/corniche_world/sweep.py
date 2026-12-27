"""Builds meshes by pulling a profile along the road, and from plain boxes."""
import numpy as np

from . import glb


def unit(v):
    return v / np.maximum(np.sqrt((v * v).sum(-1, keepdims=True)), 1e-12)


def cross(a, b):
    """np.cross for single vectors, which is called too often for its generality."""
    return np.array([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])


class Builder:
    """Collects the points and triangles of one mesh. Directions: x east, y up, z south; faces turn counter-clockwise seen from outside."""

    def __init__(self, origin, uvs=1):
        self.origin, self.channels = np.asarray(origin, float), uvs
        self.positions, self.normals, self.uvs, self.colours, self.parts, self.count = [], [], [[] for _ in range(uvs)], [], {}, 0

    def add(self, material, positions, normals, uvs, faces, colours=None):
        n = len(positions)
        if not len(faces):
            return
        self.positions.append(positions - self.origin)
        self.normals.append(normals)
        for channel in range(self.channels):
            self.uvs[channel].append(np.asarray(uvs[channel] if channel < len(uvs) else np.zeros((n, 2)), float))
        self.colours.append(np.zeros((n, 4)) if colours is None else np.broadcast_to(colours, (n, 4)))
        self.parts.setdefault(material, []).append(np.asarray(faces) + self.count)
        self.count += n

    def sweep(self, material, lines, uvs, present=None, flip=False, smooth=False, colours=None):
        """A band between neighbouring lines. lines: [stations + 2, points, 3], with one station more at each end to know the direction there; uvs: list of [stations, points, 2].

        Seen in the direction of travel, a profile drawn from left to right faces up, and one drawn upwards faces left; `flip` turns it over.
        """
        inner = lines[1:-1]
        stations, points = inner.shape[:2]
        along = unit(lines[2:] - lines[:-2])
        if smooth:
            pairs = [(np.arange(points), unit(np.gradient(inner, axis=1)))]
        else:
            pairs = [(np.array([k, k + 1]), unit(np.repeat(inner[:, k + 1:k + 2] - inner[:, k:k + 1], 2, 1))) for k in range(points - 1)]
        for columns, across in pairs:
            normals = unit(np.cross(across, along[:, columns]))
            m = len(columns)
            s, k = np.meshgrid(np.arange(stations - 1), np.arange(m - 1), indexing="ij")
            if present is not None:
                keep = present[s.reshape(-1)]
                s, k = s.reshape(-1)[keep], k.reshape(-1)[keep]
            a = (s * m + k).reshape(-1)
            b, c, d = a + 1, a + m, a + m + 1
            faces = np.concatenate([np.stack([a, b, c], 1), np.stack([b, d, c], 1)])
            if flip:
                faces, normals = faces[:, ::-1], -normals
            self.add(material, inner[:, columns].reshape(-1, 3), normals.reshape(-1, 3), [uv[:, columns].reshape(-1, 2) for uv in uvs], faces,
                     None if colours is None else np.broadcast_to(colours[:, None] if colours.ndim == 2 else colours[:, columns], (stations, m, 4)).reshape(-1, 4))

    def quad(self, material, corners, uvs=None, colours=None):
        """Flat face through four corners, counter-clockwise."""
        corners = np.asarray(corners, float)
        normal = unit(cross(corners[1] - corners[0], corners[2] - corners[0]))
        self.add(material, corners, np.repeat(normal[None], 4, 0), [np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float) if uvs is None else np.asarray(uvs, float)], [[0, 1, 2], [0, 2, 3]], colours)

    def box(self, material, low, high, skip=""):
        """Box with sides along the axes; `skip` leaves faces out: any of the letters w e d u n s."""
        (x0, y0, z0), (x1, y1, z1) = low, high
        faces = {"w": [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], "e": [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], "d": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
                 "u": [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], "n": [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], "s": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]}
        for name, corners in faces.items():
            if name not in skip:
                c = np.array(corners, float)
                width, height = np.linalg.norm(c[1] - c[0]), np.linalg.norm(c[3] - c[0])
                self.quad(material, c, [[0, 0], [width, 0], [width, height], [0, height]])

    def mesh(self, name):
        if not self.count:
            return None
        colours = np.clip(np.round(np.concatenate(self.colours) * 255.0), 0, 255).astype(np.uint8)
        return glb.Mesh(name, np.concatenate(self.positions).astype(np.float32), np.concatenate(self.normals).astype(np.float32), [np.concatenate(uv).astype(np.float32) for uv in self.uvs],
                        {material: np.concatenate(faces).astype(np.uint32) for material, faces in self.parts.items()}, colours, tuple(self.origin))
