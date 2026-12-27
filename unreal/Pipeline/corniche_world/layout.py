"""The road in detail: its surface every half metre, and what stands on each side of it.

The side of the road is not decided by hand: the survey says where the hill rises straight from the edge (retaining wall), where it falls away (parapet, guard rail or balustrade),
and where the ground simply goes on (verge). Roads and pavements, walls, terrain and street furniture all start from the same numbers, so that they meet.
"""
import dataclasses

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import binary_closing, binary_opening, gaussian_filter, gaussian_filter1d, maximum_filter1d, uniform_filter1d

from . import frame, relief, route, sources

PIECE = 130                  # stations in one piece of road, about 65 m: five times the pattern of the centre line (3 m painted, 10 m free)
OPEN, WALL, DROP, TUNNEL = 0, 1, 2, 3
PARAPET, RAIL, BALUSTRADE = 0, 1, 2
PROBES = np.arange(0.0, 6.01, 0.5)
TUBE = 5.45                  # height of the vault


@dataclasses.dataclass
class Side:
    """One side of the road, one value for each station."""
    sign: int                # -1 left, 1 right
    edge: np.ndarray         # distance from the centre line to the outer edge of the shoulder or pavement
    level: np.ndarray        # height of that edge
    kerb: np.ndarray         # height of the kerb, 0 in the country
    kind: np.ndarray         # OPEN, WALL, DROP or TUNNEL
    wall: np.ndarray         # height of the retaining wall above the edge
    guard: np.ndarray        # PARAPET, RAIL or BALUSTRADE where the ground falls away
    foot: np.ndarray         # how far down the wall under the road goes
    rise: np.ndarray         # [n, len(PROBES)] ground beyond the edge, relative to it


def built(x, z):
    """Share of the ground covered by buildings within about 60 m. A street of a town is above 0.2, a hillside with villas around 0.08."""
    size = 20.0
    cells = np.zeros((int((frame.Z1 - frame.Z0) / size), int((frame.X1 - frame.X0) / size)))
    for building in sources.buildings():
        px, pz = building["outline"].T
        area = 0.5 * abs(np.dot(px, np.roll(pz, 1)) - np.dot(pz, np.roll(px, 1)))
        column, row = int((building["centre"][0] - frame.X0) / size), int((building["centre"][1] - frame.Z0) / size)
        if 0 <= row < cells.shape[0] and 0 <= column < cells.shape[1]:
            cells[row, column] += area / size ** 2
    return relief.at(gaussian_filter(cells, 1.6), x - 0.5 * size, z - 0.5 * size, size)


def _ease(low, high, value):
    t = np.clip((value - low) / (high - low), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _loop(function, mask, reach):
    """Morphology on a closed line."""
    pad = 4 * reach
    return function(np.concatenate([mask[-pad:], mask, mask[:pad]]), np.ones(2 * reach + 1, bool))[pad:-pad]


class Layout:
    def __init__(self):
        samples = route.load()
        count = len(samples)
        self.pieces = round(count * 2.0 / 65.0)
        self.count = self.pieces * PIECE
        self.step = count * 2.0 / self.count                                  # metres between two stations, within a per mille of 0.5
        u = np.arange(self.count) * (count / self.count)
        self.sample = u                                                       # position in the samples of the route
        line = CubicSpline(np.arange(count + 1), np.vstack([samples[:, :6], samples[:1, :6]]), bc_type="periodic")
        here, ahead = line(u), line(u, 1)
        self.x, self.y, self.z, self.width, self.bank, self.crown = here.T
        run = np.hypot(ahead[:, 0], ahead[:, 2])
        self.tx, self.tz, self.slope = ahead[:, 0] / run, ahead[:, 2] / run, ahead[:, 1] / run
        self.rx, self.rz = -self.tz, self.tx                                  # unit vector to the right
        self.curve = np.interp(u, np.arange(count + 1), np.append(samples[:, 7], samples[0, 7]))
        self.tunnel = samples[np.round(u).astype(int) % count, 6] == 1.0
        self.half = 0.5 * self.width

        # Pavements, kerbs and balustrades belong to the streets of a town; a road between villas has none. Monaco is all town.
        x, y, z = samples[:, 0], samples[:, 1], samples[:, 2]
        circuit = (x > 1500) & (z > -350) & (z < 900) & (y < 62)
        town = _ease(0.13, 0.21, uniform_filter1d(built(x, z), 61, mode="wrap"))
        town[circuit | ((x > 1500) & (y < 75))] = 1.0
        for _ in range(2):
            town = uniform_filter1d(town, 13, mode="wrap")
        self.town = np.interp(u, np.arange(count + 1), np.append(town, town[0]))
        self.circuit = circuit[np.round(u).astype(int) % count]
        self.sides = [self._side(-1), self._side(1)]

    def surface(self, station, lateral):
        """Height of the carriageway at a lateral distance, positive to the right."""
        return self.y[station] - self.bank[station] * lateral - self.crown[station] * (np.sqrt(lateral ** 2 + 0.25) - 0.5)

    def place(self, station, lateral):
        return self.x[station] + self.rx[station] * lateral, self.z[station] + self.rz[station] * lateral

    def _side(self, sign):
        every = np.arange(self.count)
        margin = np.where(self.tunnel, 0.8, 1.05 + 0.7 * self.town)
        edge = self.half + gaussian_filter1d(margin, 4.0, mode="wrap")
        kerb = np.where(self.tunnel, 0.14, 0.13 * _ease(0.25, 0.6, self.town))
        kerb = gaussian_filter1d(kerb, 3.0, mode="wrap") * (kerb > 0.0)
        # A pavement drains towards the road, a shoulder away from it.
        level = self.surface(every, sign * self.half) + kerb + (edge - self.half) * np.where(kerb > 0.01, 0.02, -0.04)

        x, z = self.place(every[:, None], sign * (edge[:, None] + PROBES))
        rise = relief.at(relief.ground(), x, z) - level[:, None]
        rise = np.where(self.tunnel[:, None], 0.0, rise)

        # The hill starts within a metre of the edge: a wall holds it. Further out, the terrain itself is the bank.
        high = rise[:, 2:4].max(1)
        wall = _loop(binary_opening, _loop(binary_closing, (high > 0.7) & ~self.tunnel, 10), 8) & ~self.tunnel
        fall = rise[:, 1:6].min(1)
        drop = _loop(binary_opening, _loop(binary_closing, (fall < -1.0) & (high < 0.7) & ~self.tunnel, 12), 6) & ~wall & ~self.tunnel
        kind = np.where(self.tunnel, TUNNEL, np.where(wall, WALL, np.where(drop, DROP, OPEN)))

        # Top of the wall: the ground behind it, evened out along the road, going down at both ends. Above six metres the hill is rock, not masonry.
        height = np.where(wall, np.clip(np.maximum(high, 0.5), 0.5, 6.0), 0.0)
        known = gaussian_filter1d(wall.astype(float), 26.0, mode="wrap")
        height = np.where(wall, gaussian_filter1d(height, 26.0, mode="wrap") / np.maximum(known, 1e-3), 0.0)
        # Masons work with a line: thirteen metres and more without a wave, and a slope at each end.
        inside = self._run(wall)
        height = np.where(wall, 0.25 + (height - 0.25 + 0.12) * _ease(0.0, 12.0, inside), 0.0)

        guard = np.where(self.town >= 0.5, BALUSTRADE, np.where(self.y < 215.0, PARAPET, RAIL))
        foot = np.where(drop, np.clip(-maximum_filter1d(-rise[:, :7].min(1), 9, mode="wrap"), -14.0, -0.6) - 0.6, -0.6)
        return Side(sign, edge, level, kerb, kind, height, guard, foot, rise)

    @staticmethod
    def _run(mask):
        """Distance in stations to the nearest place where the mask stops."""
        n = len(mask)
        out = np.where(np.concatenate([mask] * 3), 1e9, 0.0)
        for i in range(1, 3 * n):
            out[i] = min(out[i], out[i - 1] + 1.0)
        for i in range(3 * n - 2, -1, -1):
            out[i] = min(out[i], out[i + 1] + 1.0)
        return out[n:2 * n]


_layout = None


def get():
    global _layout
    if _layout is None:
        _layout = Layout()
    return _layout


def run():
    road = get()
    names = ("open", "wall", "drop", "tunnel")
    print(f"layout: {road.pieces} pieces of {PIECE} stations, {road.step:.4f} m apart, {100 * (road.town > 0.5).mean():.0f} % in town")
    for side in road.sides:
        share = [f"{name} {100 * (side.kind == k).mean():.0f} %" for k, name in enumerate(names)]
        print(f"layout: {'left' if side.sign < 0 else 'right'}: {', '.join(share)}; walls {side.wall[side.kind == WALL].mean():.1f} m high on average, up to {side.wall.max():.1f} m")
    return []
