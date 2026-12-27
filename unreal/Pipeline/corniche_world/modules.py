"""Small pieces placed thousands of times: windows, shutters, balconies, roof equipment, lamps, posts.

Each is drawn once. Front towards +z, foot at y = 0, metres. Two materials: "Module" takes its colour from the points (red, green, blue), multiplied by the colour of the placement where alpha is 1,
and its roughness and metal from UV1; "Glass" is a pane with a room behind it. "Light" shines at night, and all day where its metal is 1.
"""
import numpy as np

from . import frame, glb
from .sweep import Builder, unit

RECESS = 0.24                # the pieces of openings stand this far behind the face of the wall


class Module(Builder):
    def __init__(self, name):
        super().__init__((0.0, 0.0, 0.0), uvs=2)
        self.name = name

    def _paint(self, count, colour, tinted, rough, metal):
        return np.broadcast_to(np.array([*colour, 1.0 if tinted else 0.0]), (count, 4)), np.broadcast_to(np.array([rough, metal]), (count, 2))

    def block(self, low, high, colour=(1, 1, 1), tinted=False, rough=0.6, metal=0.0, turn=0.0, about=None, material="Module"):
        """Box; `turn` tips it about the x axis through `about` (y, z), in degrees."""
        (x0, y0, z0), (x1, y1, z1) = low, high
        faces = [[(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)],
                 [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)]]
        points = np.array(faces, float).reshape(-1, 3)
        if turn:
            y, z = about or (0.5 * (y0 + y1), 0.5 * (z0 + z1))
            c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
            dy, dz = points[:, 1] - y, points[:, 2] - z
            points[:, 1], points[:, 2] = y + c * dy - s * dz, z + s * dy + c * dz
        self._quads(material, points, colour, tinted, rough, metal)

    def _quads(self, material, points, colour, tinted, rough, metal):
        n = len(points) // 4
        corners = points.reshape(n, 4, 3)
        normals = unit(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]))
        width, height = np.linalg.norm(corners[:, 1] - corners[:, 0], axis=1), np.linalg.norm(corners[:, 3] - corners[:, 0], axis=1)
        zero = np.zeros(n)
        uv = np.stack([np.stack([zero, zero], 1), np.stack([width, zero], 1), np.stack([width, height], 1), np.stack([zero, height], 1)], 1)
        first = np.arange(n)[:, None] * 4
        paint, finish = self._paint(4 * n, colour, tinted, rough, metal)
        self.add(material, points, np.repeat(normals, 4, 0), [uv.reshape(-1, 2), finish], np.concatenate([first + [0, 1, 2], first + [0, 2, 3]]), paint)

    def pane(self, x0, x1, y0, y1, z):
        """Glass seen from the front; UV0 is the position on the pane in metres, UV1 its size."""
        points = np.array([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], float)
        size = np.broadcast_to([x1 - x0, y1 - y0], (4, 2))
        self.add("Glass", points, np.repeat([[0.0, 0.0, 1.0]], 4, 0), [points[:, :2] - [x0, y0], size], [[0, 1, 2], [0, 2, 3]], np.ones((4, 4)))

    def tube(self, path, radius, colour=(1, 1, 1), tinted=False, rough=0.5, metal=0.0, sides=10, material="Module", caps=True):
        """Round bar along a line of points; `radius` one number or one for each point."""
        path = np.asarray(path, float)
        radius = np.broadcast_to(radius, len(path))
        along = unit(np.gradient(path, axis=0))
        start = np.array([0.0, 0.0, 1.0]) if abs(along[0][2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        rings, normals = [], []
        side = unit(np.cross(along[0], start))
        for point, direction, r in zip(path, along, radius):
            side = unit(side - (side @ direction) * direction)
            other = np.cross(direction, side)
            angle = np.linspace(0, 2 * np.pi, sides + 1)
            out = np.cos(angle)[:, None] * side + np.sin(angle)[:, None] * other
            rings.append(point + r * out)
            normals.append(out)
        rings, normals = np.array(rings), np.array(normals)
        n, m = rings.shape[:2]
        i, k = np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing="ij")
        a = (i * m + k).reshape(-1)
        faces = np.concatenate([np.stack([a, a + 1, a + m], 1), np.stack([a + 1, a + m + 1, a + m], 1)])
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        uv = np.stack(np.broadcast_arrays(np.linspace(0, 1, m)[None] * 2 * np.pi * radius[:, None], run[:, None]), -1).reshape(-1, 2)
        paint, finish = self._paint(n * m, colour, tinted, rough, metal)
        self.add(material, rings.reshape(-1, 3), normals.reshape(-1, 3), [uv, finish], faces, paint)
        if caps:
            for ring, direction in ((rings[0], -along[0]), (rings[-1], along[-1])):
                points = np.concatenate([[ring[:-1].mean(0)], ring])
                faces = np.stack([np.zeros(m - 1, int), np.arange(1, m), np.arange(2, m + 1)], 1)
                if np.cross(points[1] - points[0], points[2] - points[0]) @ direction < 0:
                    faces = faces[:, ::-1]
                paint, finish = self._paint(len(points), colour, tinted, rough, metal)
                self.add(material, points, np.repeat(direction[None], len(points), 0), [np.zeros((len(points), 2)), finish], faces, paint)

    def done(self):
        return self.mesh(f"SM_{self.name}")


WHITE, IRON, STEEL = (0.90, 0.89, 0.86), (0.10, 0.10, 0.11), (0.62, 0.64, 0.66)


def _louvre(m, x0, x1, y0, y1, z):
    """A shutter leaf with slats, 3 cm thick, its back at z."""
    rim = 0.055
    for low, high in (((x0, y0), (x0 + rim, y1)), ((x1 - rim, y0), (x1, y1)), ((x0 + rim, y0), (x1 - rim, y0 + 0.09)), ((x0 + rim, y1 - 0.07), (x1 - rim, y1)), ((x0 + rim, 0.5 * (y0 + y1) - 0.03), (x1 - rim, 0.5 * (y0 + y1) + 0.03))):
        m.block((*low, z), (*high, z + 0.032), tinted=True, rough=0.62)
    middle = 0.5 * (y0 + y1)
    for a, b in ((y0 + 0.09, middle - 0.03), (middle + 0.03, y1 - 0.07)):
        count = int((b - a) / 0.045)
        for k in range(count):
            y = a + (k + 0.5) * (b - a) / count
            m.block((x0 + rim, y - 0.021, z + 0.010), (x1 - rim, y + 0.021, z + 0.017), tinted=True, rough=0.62, turn=32.0)


def _casement(m, width, height, bars, closed=0.0):
    """Two leaves of a wooden window."""
    half, rim = 0.5 * width, 0.055
    for low, high in (((-half, 0), (-half + rim, height)), ((half - rim, 0), (half, height)), ((-half, height - rim), (half, height)), ((-half, 0), (half, rim + 0.02))):
        m.block((*low, 0.0), (*high, 0.07), WHITE, rough=0.45)
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.0, side * (half - rim)))
        for low, high in (((x0, rim), (x0 + 0.05, height - rim)), ((x1 - 0.05, rim), (x1, height - rim)), ((x0 + 0.05, height - rim - 0.05), (x1 - 0.05, height - rim)), ((x0 + 0.05, rim), (x1 - 0.05, rim + 0.08))):
            m.block((*low, 0.02), (*high, 0.06), WHITE, rough=0.45)
        for k in range(1, bars + 1):
            y = rim + k * (height - 2 * rim) / (bars + 1)
            m.block((x0 + 0.05, y - 0.012, 0.028), (x1 - 0.05, y + 0.012, 0.052), WHITE, rough=0.45)
        m.pane(x0 + 0.05, x1 - 0.05, rim + 0.08, height - rim - 0.05, 0.035)


def window(name, width, height, bars, shut):
    m = Module(name)
    _casement(m, width, height, bars)
    half = 0.5 * width
    if shut:
        _louvre(m, -half + 0.01, -0.004, 0.02, height - 0.01, RECESS - 0.07)
        _louvre(m, 0.004, half - 0.01, 0.02, height - 0.01, RECESS - 0.07)
    else:
        for side in (-1, 1):
            x0, x1 = sorted((side * (half + 0.03), side * (2 * half + 0.02)))
            _louvre(m, x0, x1, 0.02, height - 0.01, RECESS + 0.022)
            for y in (0.18 * height, 0.82 * height):
                m.block((side * half - 0.03, y - 0.02, RECESS + 0.002), (side * half + 0.06, y + 0.02, RECESS + 0.02), IRON, rough=0.5, metal=0.6)
    if height > 1.8:
        # Rail in front of a window that comes down to the floor.
        for y in (0.12, 0.98):
            m.block((-half, y, RECESS - 0.05), (half, y + 0.025, RECESS - 0.025), IRON, rough=0.5, metal=0.6)
        for x in np.linspace(-half, half, int(width / 0.115) + 1):
            m.block((x - 0.007, 0.145, RECESS - 0.045), (x + 0.007, 0.98, RECESS - 0.031), IRON, rough=0.5, metal=0.6)
    return m.done()


def sliding():
    """Two glazed panels in aluminium, with the box of a roller shutter."""
    m, width, height = Module("sliding"), 2.4, 2.2
    half, grey = 0.5 * width, (0.80, 0.81, 0.82)
    m.block((-half, height - 0.20, 0.0), (half, height, 0.18), WHITE, rough=0.5)
    m.block((-half, height - 0.62, 0.085), (half, height - 0.20, 0.10), (0.82, 0.81, 0.78), rough=0.55)
    for k in range(9):
        m.block((-half, height - 0.62 + 0.046 * k, 0.10), (half, height - 0.62 + 0.046 * k + 0.036, 0.107), (0.82, 0.81, 0.78), rough=0.55)
    for low, high in (((-half, 0), (-half + 0.05, height - 0.2)), ((half - 0.05, 0), (half, height - 0.2)), ((-half, 0), (half, 0.05))):
        m.block((*low, 0.0), (*high, 0.08), grey, rough=0.35, metal=0.4)
    for x0, x1, z in ((-half + 0.05, 0.03, 0.01), (-0.03, half - 0.05, 0.045)):
        for low, high in (((x0, 0.05), (x0 + 0.06, height - 0.2)), ((x1 - 0.06, 0.05), (x1, height - 0.2)), ((x0 + 0.06, 0.05), (x1 - 0.06, 0.13)), ((x0 + 0.06, height - 0.27), (x1 - 0.06, height - 0.2))):
            m.block((*low, z), (*high, z + 0.03), grey, rough=0.35, metal=0.4)
        m.pane(x0 + 0.06, x1 - 0.06, 0.13, height - 0.27, z + 0.012)
    return m.done()


def shop():
    """Shop front: glass on a stone base, a painted sign board, and an awning."""
    m, half, dark = Module("shop"), 1.5, (0.16, 0.17, 0.18)
    m.block((-half, 0, 0.0), (half, 0.32, 0.16), (0.55, 0.53, 0.49), rough=0.5)
    m.block((-half, 2.28, 0.0), (half, 2.75, 0.24), (0.9, 0.9, 0.9), tinted=True, rough=0.45)
    for x in (-half, -0.52, 0.48, half - 0.06):
        m.block((x, 0.32, 0.0), (x + 0.06, 2.28, 0.09), dark, rough=0.4, metal=0.5)
    m.block((-half, 0.32, 0.0), (half, 0.38, 0.09), dark, rough=0.4, metal=0.5)
    m.block((-half, 2.22, 0.0), (half, 2.28, 0.09), dark, rough=0.4, metal=0.5)
    for a, b in ((-half + 0.06, -0.52), (-0.46, 0.48), (0.54, half - 0.06)):
        m.pane(a, b, 0.38, 2.22, 0.04)
    stripes = 15
    for k in range(stripes):
        x0, x1 = -half + 3.0 * k / stripes, -half + 3.0 * (k + 1) / stripes
        top, front = np.array([[x0, 2.72, 0.25], [x1, 2.72, 0.25]]), np.array([[x0, 2.32, 1.25], [x1, 2.32, 1.25]])
        colour, tinted = ((0.93, 0.92, 0.89), False) if k % 2 else ((1, 1, 1), True)
        drop = np.array([0, -0.18, 0.0])
        m._quads("Module", np.array([front[0], front[1], top[1], top[0], top[0], top[1], front[1], front[0], front[0] + drop, front[1] + drop, front[1], front[0], front[0], front[1], front[1] + drop, front[0] + drop]), colour, tinted, 0.85, 0.0)
    return m.done()


def door():
    m, half = Module("door"), 0.575
    wood = (0.42, 0.29, 0.19)
    for low, high in (((-half, 0), (-half + 0.07, 2.1)), ((half - 0.07, 0), (half, 2.1)), ((-half, 2.03), (half, 2.1))):
        m.block((*low, 0.0), (*high, 0.10), wood, rough=0.5)
    m.block((-half + 0.07, 0.0, 0.02), (half - 0.07, 2.03, 0.055), wood, rough=0.48)
    for y0, y1 in ((0.14, 0.72), (0.84, 1.40), (1.52, 1.92)):
        for x0, x1 in ((-0.43, -0.05), (0.05, 0.43)):
            m.block((x0, y0, 0.055), (x1, y1, 0.072), tuple(1.15 * c for c in wood), rough=0.46)
    m.tube([(0.40, 1.02, 0.055), (0.40, 1.02, 0.11), (0.30, 1.02, 0.12)], 0.011, (0.75, 0.62, 0.35), rough=0.3, metal=0.9, sides=8)
    m.block((-half - 0.05, -0.14, 0.0), (half + 0.05, 0.0, RECESS + 0.28), (0.62, 0.60, 0.55), rough=0.7)
    return m.done()


def _railing(m, x0, x1, y0, y1, z, step=0.11, colour=(1, 1, 1), tinted=True):
    count = max(1, int(round((x1 - x0) / step)))
    for k in range(count):
        x = x0 + (k + 0.5) * (x1 - x0) / count
        m.block((x - 0.008, y0, z - 0.008), (x + 0.008, y1, z + 0.008), colour, tinted, rough=0.5, metal=0.3)


def balcony():
    """Small Belle Époque balcony: slab on two consoles, wrought iron."""
    m, half, deep, stone = Module("balcony"), 0.95, 0.62, (0.84, 0.80, 0.71)
    m.block((-half, -0.13, 0.0), (half, 0.0, deep), stone, rough=0.75)
    m.block((-half - 0.03, -0.05, 0.0), (half + 0.03, -0.01, deep + 0.03), stone, rough=0.75)
    for x in (-0.62, 0.62):
        m.block((x - 0.07, -0.28, 0.0), (x + 0.07, -0.13, 0.42), stone, rough=0.75)
        m.block((x - 0.07, -0.44, 0.0), (x + 0.07, -0.28, 0.20), stone, rough=0.75)
    z = deep - 0.05
    for y, t in ((0.06, 0.022), (0.98, 0.035), (0.80, 0.018)):
        m.block((-half + 0.03, y, z - 0.014), (half - 0.03, y + t, z + 0.014), tinted=True, rough=0.5, metal=0.3)
        for x in (-half + 0.03, half - 0.03):
            m.block((x - 0.014, y, 0.0), (x + 0.014, y + t, z), tinted=True, rough=0.5, metal=0.3)
    _railing(m, -half + 0.03, half - 0.03, 0.06, 0.98, z)
    for x in (-half + 0.03, half - 0.03):
        for k in range(5):
            m.block((x - 0.008, 0.06, 0.07 + 0.11 * k), (x + 0.008, 0.98, 0.086 + 0.11 * k), tinted=True, rough=0.5, metal=0.3)
    return m.done()


def bars():
    """One metre of upright bars, for balconies and for the railings of the road."""
    m = Module("bars")
    _railing(m, -0.5, 0.5, 0.0, 0.88, 0.0)
    return m.done()


def chimney():
    m = Module("chimney")
    m.block((-0.32, -0.8, -0.24), (0.32, 1.05, 0.24), tinted=True, rough=0.9)
    m.block((-0.40, 1.05, -0.32), (0.40, 1.13, 0.32), (0.74, 0.70, 0.62), rough=0.85)
    for x in (-0.16, 0.16):
        m.tube([(x, 1.13, 0), (x, 1.50, 0)], (0.12, 0.095), (0.72, 0.42, 0.28), rough=0.85, sides=12)
    return m.done()


def cooler():
    """Outdoor unit of an air conditioner."""
    m, grey = Module("cooler"), (0.86, 0.86, 0.83)
    m.block((-0.43, 0.08, -0.16), (0.43, 0.70, 0.16), grey, rough=0.5)
    for x in (-0.36, 0.30):
        m.block((x, 0.0, -0.18), (x + 0.06, 0.08, 0.18), (0.25, 0.25, 0.26), rough=0.6)
    centre = np.array([-0.12, 0.39, 0.162])
    for r in (0.24, 0.18, 0.12, 0.06):
        angle = np.linspace(0, 2 * np.pi, 21)
        m.tube(centre + np.stack([r * np.cos(angle), r * np.sin(angle), 0 * angle], 1), 0.006, (0.30, 0.31, 0.32), rough=0.5, sides=5, caps=False)
    return m.done()


def stairhead():
    m = Module("stairhead")
    m.block((-1.7, 0.0, -1.3), (1.7, 2.35, 1.3), tinted=True, rough=0.9)
    m.block((-1.85, 2.35, -1.45), (1.85, 2.47, 1.45), (0.78, 0.76, 0.71), rough=0.85)
    m.block((-0.45, 0.05, 1.3), (0.45, 2.05, 1.34), (0.45, 0.47, 0.48), rough=0.45, metal=0.3)
    return m.done()


def post():
    """Post of a steel guard rail."""
    m = Module("post")
    m.block((-0.03, -0.6, -0.05), (0.03, 0.72, 0.05), STEEL, rough=0.45, metal=0.8)
    m.block((-0.10, 0.50, 0.05), (0.10, 0.66, 0.075), STEEL, rough=0.45, metal=0.8)
    return m.done()


def lamp():
    """Street lamp of the Corniche: a tapered mast of 8 m and an arm over the road."""
    m, grey = Module("lamp"), (0.42, 0.45, 0.46)
    m.block((-0.16, -0.3, -0.16), (0.16, 0.05, 0.16), (0.5, 0.49, 0.46), rough=0.8)
    m.tube([(0, 0.0, 0), (0, 1.2, 0), (0, 1.25, 0), (0, 7.6, 0)], (0.085, 0.08, 0.065, 0.042), grey, rough=0.4, metal=0.7, sides=14)
    angle = np.linspace(0, np.pi / 2, 7)
    m.tube(np.concatenate([[(0, 7.5, 0)], np.stack([0 * angle, 7.6 + 0.5 * np.sin(angle), 0.5 - 0.5 * np.cos(angle)], 1), [(0, 8.14, 1.45)]]), 0.036, grey, rough=0.4, metal=0.7, sides=10)
    m.block((-0.13, 8.08, 1.35), (0.13, 8.18, 2.05), grey, rough=0.4, metal=0.6)
    m.block((-0.10, 8.066, 1.42), (0.10, 8.08, 1.98), (1.0, 0.92, 0.80), rough=0.3, material="Light")
    return m.done()


def lantern():
    """Lantern of the old streets of Monaco, on a cast iron column."""
    m, green = Module("lantern"), (0.07, 0.12, 0.10)
    profile = [(0.0, 0.20), (0.12, 0.20), (0.18, 0.14), (0.55, 0.11), (0.62, 0.13), (0.70, 0.08), (0.80, 0.062), (3.0, 0.045), (3.08, 0.07), (3.16, 0.05), (3.35, 0.04)]
    m.tube([(0, y, 0) for y, _ in profile], [r for _, r in profile], green, rough=0.45, metal=0.5, sides=16)
    for k in range(4):
        a = np.pi / 4 + k * np.pi / 2
        m.tube([(0.10 * np.cos(a), 3.35, 0.10 * np.sin(a)), (0.19 * np.cos(a), 3.85, 0.19 * np.sin(a))], 0.012, green, rough=0.45, metal=0.5, sides=6)
    m.tube([(0, 3.33, 0), (0, 3.37, 0)], 0.13, green, rough=0.45, metal=0.5, sides=4)
    m.tube([(0, 3.85, 0), (0, 3.90, 0), (0, 4.10, 0), (0, 4.20, 0)], (0.24, 0.24, 0.07, 0.015), green, rough=0.45, metal=0.5, sides=4)
    m.tube([(0, 3.40, 0), (0, 3.82, 0)], (0.085, 0.15), (0.42, 0.37, 0.31), rough=0.3, sides=4, material="Light")
    return m.done()


def tunnel_light():
    m = Module("tunnel_light")
    m.block((-0.75, -0.10, -0.12), (0.75, 0.0, 0.12), (0.55, 0.55, 0.54), rough=0.5, metal=0.4)
    m.block((-0.72, -0.115, -0.09), (0.72, -0.10, 0.09), (0.62, 0.59, 0.545), rough=0.3, metal=1.0, material="Light")
    return m.done()


def bollard():
    m, iron = Module("bollard"), (0.16, 0.17, 0.18)
    profile = [(0.0, 0.21), (0.03, 0.21), (0.05, 0.14), (0.27, 0.125), (0.33, 0.17), (0.38, 0.185), (0.43, 0.15), (0.455, 0.05)]
    m.tube([(0, y, 0) for y, _ in profile], [r for _, r in profile], iron, rough=0.55, metal=0.4, sides=18)
    return m.done()


def cleat():
    m = Module("cleat")
    for z in (-0.06, 0.06):
        m.block((z - 0.02, 0.0, -0.025), (z + 0.02, 0.06, 0.025), STEEL, rough=0.35, metal=0.9)
    m.tube([(-0.17, 0.075, 0), (-0.13, 0.065, 0), (0.13, 0.065, 0), (0.17, 0.075, 0)], (0.010, 0.018, 0.018, 0.010), STEEL, rough=0.35, metal=0.9, sides=8)
    return m.done()


def pedestal():
    """Water and electricity for the boats, with a lamp in its head."""
    m = Module("pedestal")
    m.block((-0.11, 0.0, -0.09), (0.11, 0.86, 0.09), (0.84, 0.85, 0.86), rough=0.35)
    m.block((-0.085, 0.48, 0.09), (0.085, 0.74, 0.105), (0.16, 0.26, 0.42), rough=0.4)
    m.block((-0.10, 0.86, -0.08), (0.10, 0.96, 0.08), (0.42, 0.40, 0.34), rough=0.3, material="Light")
    m.block((-0.13, 0.96, -0.11), (0.13, 1.0, 0.11), (0.16, 0.26, 0.42), rough=0.35)
    return m.done()


def pile():
    """Steel tube on which a floating pontoon slides up and down."""
    m = Module("pile")
    m.tube([(0, -1.5, 0), (0, 0.12, 0)], 0.16, (0.20, 0.19, 0.17), rough=0.85, sides=16, caps=False)
    m.tube([(0, 0.12, 0), (0, 2.55, 0)], 0.16, (0.34, 0.36, 0.37), rough=0.55, metal=0.5, sides=16, caps=False)
    m.tube([(0, 2.55, 0), (0, 2.58, 0), (0, 2.78, 0)], (0.185, 0.185, 0.01), WHITE, rough=0.45, sides=16)
    return m.done()


def build():
    return [window("window", 1.05, 1.35, 1, False), window("window_shut", 1.05, 1.35, 1, True), window("french", 1.15, 2.1, 2, False), window("french_shut", 1.15, 2.1, 2, True),
            sliding(), shop(), door(), balcony(), bars(), chimney(), cooler(), stairhead(), post(), lamp(), lantern(), tunnel_light(), bollard(), cleat(), pedestal(), pile()]


def run(out=frame.IMPORT / "world/modules"):
    meshes = build()
    print("modules: " + ", ".join(f"{mesh.name[3:]} {mesh.triangles}" for mesh in meshes) + " triangles")
    return [glb.write(out / f"{mesh.name}.glb", [mesh]) for mesh in meshes]
