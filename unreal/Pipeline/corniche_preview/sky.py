"""Clear or hazy sky over the sea, after the method that Unreal's Sky Atmosphere uses (Hillaire 2020): single scattering marched along each view, the later orders from a small table.

Colours are linear, in candelas per square metre for a sun of 120 000 lux above the air, as in Weather.h.
"""
import numpy as np

GROUND, TOP = 6360.0e3, 6460.0e3
SUN = 120000.0
FAR = 150000.0          # metres that the veil covers, as in tracer.slang
RAYLEIGH, OZONE = np.array([5.802e-6, 13.558e-6, 33.1e-6]), np.array([0.650e-6, 1.881e-6, 0.085e-6])


def _medium(height, haze):
    """Scattering of the air, of the haze, and what is lost in all, at a height in metres."""
    air = np.exp(-height / 8000.0)[..., None] * RAYLEIGH
    dust = np.exp(-height / 1200.0)[..., None] * np.full(3, 3.996e-6 * haze)
    ozone = np.maximum(0.0, 1.0 - np.abs(height - 25000.0) / 15000.0)[..., None] * OZONE
    return air, dust, air + dust / 0.9 + ozone


def _exit(radius, up):
    """Way to the top of the air, or to the ground."""
    down = radius * radius * (up * up - 1.0) + GROUND * GROUND
    floor = np.where((down >= 0) & (up < 0), -radius * up - np.sqrt(np.maximum(down, 0.0)), np.inf)
    roof = -radius * up + np.sqrt(np.maximum(radius * radius * (up * up - 1.0) + TOP * TOP, 0.0))
    return np.where(floor > 0, np.minimum(floor, roof), roof), np.isfinite(floor)


def transmittance(height, up, haze, steps=40):
    """Share of the light that comes through from outside, along a direction whose vertical part is `up`."""
    height, up = np.broadcast_arrays(np.asarray(height, float), np.asarray(up, float))
    radius = GROUND + height
    way, floor = _exit(radius, up)
    t = (np.arange(steps) + 0.5) / steps * way[..., None]
    above = np.sqrt(np.maximum(radius[..., None] ** 2 + t * t + 2 * radius[..., None] * up[..., None] * t, 0.0)) - GROUND
    depth = _medium(np.maximum(above, 0.0), haze)[2].sum(-2) * (way / steps)[..., None]
    return np.exp(-depth) * (~floor)[..., None]


def _phases(cos, g=0.8):
    """How much of the light air and haze send on at an angle."""
    return 3 / (16 * np.pi) * (1 + cos * cos), 3 / (8 * np.pi) * (1 - g * g) * (1 + cos * cos) / ((2 + g * g) * (1 + g * g - 2 * g * cos) ** 1.5)


class Sky:
    def __init__(self, sun, haze=1.0, ground=0.15):
        self.sun, self.haze = np.asarray(sun, float) / np.linalg.norm(sun), haze                 # direction towards the sun, y up
        self.light = SUN * transmittance(200.0, self.sun[1], haze)
        # Light of all later orders, for heights and heights of the sun: scattered evenly to all sides.
        self.levels, self.angles = np.linspace(0, 1, 16) ** 2 * 60000.0, np.linspace(-0.3, 1.0, 24)
        k = np.arange(48) + 0.5
        cos, turn = 1 - 2 * k / 48, np.pi * (1 + 5 ** 0.5) * k
        around = np.stack([np.sqrt(1 - cos * cos) * np.cos(turn), cos, np.sqrt(1 - cos * cos) * np.sin(turn)], 1)
        table = np.zeros((16, 24, 3))
        for i, level in enumerate(self.levels):
            for j, angle in enumerate(self.angles):
                toward = np.array([np.sqrt(max(1 - angle * angle, 0.0)), angle, 0.0])
                second, back = self._march(level, around, toward, 16, None, ground)
                table[i, j] = second.mean(0) / np.maximum(1.0 - back.mean(0), 0.05)
        self.later = table

    def _lookup(self, height, up):
        a = np.clip(np.sqrt(np.maximum(height, 0.0) / 60000.0), 0, 1) * 15
        b = np.clip((up + 0.3) / 1.3, 0, 1) * 23
        i, j = np.minimum(a.astype(int), 14), np.minimum(b.astype(int), 22)
        a, b = (a - i)[..., None], (b - j)[..., None]
        t = self.later
        return (t[i, j] * (1 - a) + t[i + 1, j] * a) * (1 - b) + (t[i, j + 1] * (1 - a) + t[i + 1, j + 1] * a) * b

    def _march(self, height, directions, sun, steps, later, ground):
        """Radiance along directions from a height, for a sun of 1; and, for the table, the share that an even light of 1 would send back."""
        radius, up = GROUND + height, directions[:, 1]
        way, floor = _exit(np.full(len(directions), radius), up)
        edge = (np.arange(steps + 1) / steps) ** 1.6
        t, dt = 0.5 * (edge[1:] + edge[:-1]) * way[:, None], np.diff(edge) * way[:, None]
        r = np.sqrt(radius ** 2 + t * t + 2 * radius * up[:, None] * t)
        level = np.maximum(r - GROUND, 0.0)
        cos = directions @ sun
        toward = (radius * sun[1] + t * cos[:, None]) / r                                       # height of the sun seen from each step
        air, dust, lost = _medium(level, self.haze)
        through = np.exp(-np.cumsum(np.concatenate([np.zeros((len(t), 1, 3)), (lost * dt[..., None])], 1), 1))
        share = (through[:, :-1] - through[:, 1:]) / np.maximum(lost, 1e-12)
        lit = transmittance(level, toward, self.haze, 24)
        if later is None:                                                                       # second order, scattered evenly
            source = (air + dust) * lit / (4 * np.pi)
            back = ((air + dust) * share).sum(1)
        else:
            rayleigh, mie = _phases(cos[:, None, None])
            source, back = (air * rayleigh + dust * mie) * lit + (air + dust) * later(level, toward), None
        out = (source * share).sum(1)
        if later is None and floor.any():
            foot = np.maximum((radius * sun[1] + way * cos) / GROUND, 0.0)
            out += np.where(floor, foot, 0.0)[:, None] * through[:, -1] * transmittance(np.zeros(len(foot)), foot, self.haze, 24) * ground / np.pi
        return out, back

    def veil(self, height, width=128, steps=64):
        """What the air adds between the eye and a place, and what it lets through, for level looks all around: two arrays [steps + 1, width, 3], for distances of FAR * (row / steps) ** 2."""
        turn = 2 * np.pi * (np.arange(width) + 0.5) / width
        cos = np.cos(turn) * self.sun[0] + np.sin(turn) * self.sun[2]
        edge = FAR * (np.arange(steps + 1) / steps) ** 2
        t, dt = 0.5 * (edge[1:] + edge[:-1]), np.diff(edge)
        radius = GROUND + height
        r = np.sqrt(radius ** 2 + t * t)
        level, toward = r - GROUND, (radius * self.sun[1] + np.outer(cos, t)) / r
        air, dust, lost = _medium(level, self.haze)
        through = np.exp(-np.cumsum(np.concatenate([np.zeros((1, 3)), lost * dt[:, None]]), 0))
        rayleigh, mie = _phases(cos[:, None, None])
        level = np.broadcast_to(level, toward.shape)
        source = (air * rayleigh + dust * mie) * transmittance(level, toward, self.haze, 24) + (air + dust) * self._lookup(level, toward)
        added = np.cumsum(np.concatenate([np.zeros((width, 1, 3)), source * (through[:-1] - through[1:]) / np.maximum(lost, 1e-12)], 1), 1) * SUN
        return added.transpose(1, 0, 2), np.broadcast_to(through[:, None], (steps + 1, width, 3))

    def picture(self, width=512, height=256):
        """All directions: u = azimuth from east by south, v = from the zenith down, denser at the horizon."""
        u, v = (np.arange(width) + 0.5) / width, (np.arange(height) + 0.5) / height
        across = 1 - 2 * v
        angle = np.sign(across) * across ** 2 * np.pi / 2
        out = np.zeros((height, width, 3), np.float32)
        for row, high in enumerate(np.maximum(angle, 0.002)):
            directions = np.stack([np.cos(high) * np.cos(2 * np.pi * u), np.full(width, np.sin(high)), np.cos(high) * np.sin(2 * np.pi * u)], 1)
            out[row] = SUN * self._march(200.0, directions, self.sun, 32, self._lookup, 0.0)[0]
        return out


def sun_direction(elevation, azimuth):
    """Towards the sun, x east, y up, z south; azimuth from the north by the east, degrees."""
    e, a = np.radians(elevation), np.radians(azimuth)
    return np.array([np.cos(e) * np.sin(a), np.sin(e), -np.cos(e) * np.cos(a)])
