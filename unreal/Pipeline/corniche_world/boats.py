"""Boats of the harbours, each drawn once: bow towards +z, water at y = 0, the middle of the hull at the origin, metres.

"Boat" takes its colour from the points like "Module" of modules.py, multiplied by the colour of the placement where alpha is 1: that is the hull, the tubes of a rubber boat or the cover of a small one.
Where alpha is 0.2 to 0.4 there is light behind a window at night, little or much. "BoatLight" shines from dusk to dawn. Both rock on the water, as far as UV0 says.
"""
import numpy as np
from scipy.spatial import cKDTree

from . import frame, glb
from .modules import Module
from .sweep import unit

WHITE, CREAM, TEAK, DARK, STEEL = (0.92, 0.92, 0.90), (0.84, 0.80, 0.72), (0.63, 0.48, 0.34), (0.13, 0.13, 0.14), (0.86, 0.87, 0.88)
GLASS, RUBBER, ROPE, NAVY, BOTTOM = (0.09, 0.10, 0.12), (0.17, 0.17, 0.18), (0.80, 0.77, 0.68), (0.10, 0.14, 0.24), (0.16, 0.17, 0.22)
PANE, HOME = 0.035, 0.3                         # roughness of glass; alpha of windows with light behind them


def _ramp(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


class Boat(Module):
    def __init__(self, name, length, beam, roll=None, rise=0.025):
        super().__init__(name)
        self.size = (length, beam)
        self.rock = (0.017 * min(1.0, (7.0 / length) ** 0.8) if roll is None else roll, rise)              # a small boat leans by one degree, a yacht of 50 m by a fifth of that
        self.rows = self.top = None             # points of the hull on the +x side, [heights, n, 3] from the stern to the bow; the last row is the deck edge

    # ---- surfaces

    def _paint(self, count, colour, tinted, rough, metal):
        """Like that of a module, but `tinted` may be a number."""
        return np.broadcast_to(np.array([*colour, float(tinted)]), (count, 4)), np.broadcast_to(np.array([rough, metal]), (count, 2))

    def add(self, material, positions, normals, uvs, faces, colours=None):
        super().add(material, positions, normals, [np.broadcast_to(self.rock, (len(positions), 2)), uvs[1]], faces, colours)

    def skin(self, net, colour=WHITE, tinted=False, rough=0.2, metal=0.0, inside=None, mirror=True, each=None, material="Boat", inner=False):
        """A curved sheet through a net of points [rows, columns, 3], its good side away from the point `inside` (towards it for `inner`), and the same on the other side of the boat.

        `each` gives every mesh of the net a finish of its own: a table [rows - 1, columns - 1] of numbers in a list of (colour, tinted, rough).
        """
        net = np.asarray(net, float)
        rows, columns = net.shape[:2]
        normals = np.cross(np.gradient(net, axis=0), np.gradient(net, axis=1))
        size = np.linalg.norm(normals, axis=-1)
        lost = size < 1e-7
        if lost.any():
            # Where two points are one, as on the stem: the direction of the nearest point that has one.
            normals[lost] = normals[~lost][cKDTree(net[~lost]).query(net[lost])[1]]
        normals = unit(normals)
        turned = (np.sum(normals * (net - (np.zeros(3) if inside is None else np.asarray(inside, float)))) < 0) != inner
        if turned:
            normals = -normals
        j, i = np.meshgrid(np.arange(rows - 1), np.arange(columns - 1), indexing="ij")
        a = (j * columns + i).reshape(-1)
        quads = np.stack([a, a + columns, a + columns + 1, a + 1], 1)
        table, finishes = each or (np.zeros(len(quads), int), [(colour, tinted, rough)])
        for k, (colour, tinted, rough) in enumerate(finishes):
            some = quads[np.reshape(table, -1) == k]
            if not len(some):
                continue
            used, places = np.unique(some, return_inverse=True)
            points, directions, quads_here = net.reshape(-1, 3)[used], normals.reshape(-1, 3)[used], places.reshape(-1, 4)
            faces = np.concatenate([quads_here[:, [0, 1, 2]], quads_here[:, [0, 2, 3]]])
            areas = np.linalg.norm(np.cross(points[faces[:, 1]] - points[faces[:, 0]], points[faces[:, 2]] - points[faces[:, 0]]), axis=1)
            faces = faces[areas > 1e-7]
            if turned:
                faces = faces[:, ::-1]
            paint, finish = self._paint(len(points), colour, tinted, rough, metal)
            for side in (1.0, -1.0) if mirror else (1.0,):
                flip = np.array([side, 1.0, 1.0])
                self.add(material, points * flip, directions * flip, [np.zeros((len(points), 2)), finish], faces if side > 0 else faces[:, ::-1], paint)

    def across(self, line, up=True, colour=WHITE, tinted=False, rough=0.5, camber=0.0, material="Boat", metal=0.0):
        """A deck from side to side below the line [n, 3] on the +x side; `camber` lifts its middle."""
        line = np.asarray(line, float)
        s = np.array([1.0, 0.5, 0.0, -0.5, -1.0])
        net = np.stack([np.stack([line[:, 0] * k, line[:, 1] + camber * (1.0 - k * k), line[:, 2]], 1) for k in s])
        middle = net.mean((0, 1)) - (0.0, 50.0 if up else -50.0, 0.0)
        self.skin(net, colour, tinted, rough, metal, inside=middle, mirror=False, material=material)

    def ball(self, centre, radius, colour=WHITE, rough=0.35, squash=1.0, turns=14):
        a, b = np.meshgrid(np.linspace(0, np.pi, turns // 2 + 1), np.linspace(0, 2 * np.pi, turns + 1), indexing="ij")
        net = np.stack([np.sin(a) * np.cos(b), squash * np.cos(a), np.sin(a) * np.sin(b)], -1) * radius + centre
        self.skin(net, colour, rough=rough, inside=centre, mirror=False)

    def solid(self, low, high, colour=WHITE, tinted=False, rough=0.4, metal=0.0, turn=0.0, about=None):
        self.block(low, high, colour, tinted, rough, metal, turn, about, material="Boat")

    def bar(self, path, radius, colour=STEEL, rough=0.18, metal=1.0, sides=6, tinted=False, caps=True, both=False):
        for side in (1.0, -1.0) if both else (1.0,):
            self.tube(np.asarray(path, float) * (side, 1.0, 1.0), radius, colour, tinted, rough, metal, sides, "Boat", caps)

    def lamp(self, low, high, share=0.10, warm=(1.0, 0.86, 0.66)):
        """A strip that glows from dusk to dawn, `share` of 20,000 candelas per square metre."""
        self.block(low, high, tuple((share * np.array(warm)) ** (1.0 / 2.2)), False, 0.5, 0.0, material="BoatLight")

    # ---- hull

    def hull(self, low, high, stern=0.90, middle=0.40, rake=0.12, flare=0.25, tail=0.0, boot=0.12, full=(1.8, 2.7), lift=0.0, band=None, bottom=BOTTOM, stripe=NAVY, tinted=True, colour=(1.0, 1.0, 1.0)):
        """Sides and transom. The deck edge is `low` above the water at the stern and `high` at the bow; `stern` is its width there, `rake` how far the bow leans out, both as shares; `band` paints a strip below the deck edge."""
        length, beam = self.size
        u = 1.0 - (1.0 - np.linspace(0.0, 1.0, 45)) ** 1.6
        edge = low + (high - low) * u ** 1.8 + lift * (1.0 - u) ** 2.5
        levels = [np.full_like(u, -0.5), np.zeros_like(u), np.full_like(u, boot), *(boot + share * (edge - boot) for share in (0.22, 0.45, 0.66, 0.84, 1.0))]
        net = []
        for y in levels:
            v = np.clip(y / edge, 0.0, 1.0)
            end, start = 0.5 * length - rake * length * (1.0 - v) ** 1.3, -0.5 * length + tail * v
            power = full[0] + (full[1] - full[0]) * v
            shape = np.where(u < middle, stern + (1.0 - stern) * np.sin(0.5 * np.pi * np.minimum(u / middle, 1.0)), 1.0 - np.clip((u - middle) / (1.0 - middle), 0.0, 1.0) ** power)
            wide = 0.5 * beam * shape * (1.0 - flare * (1.0 - v) ** 1.4 * (0.35 + 0.65 * u)) * np.where(y < 0.0, 0.9, 1.0)
            net.append(np.stack([wide, y, start + (end - start) * u], 1))
        net = np.array(net)
        finishes = [(bottom, False, 0.5), (stripe, False, 0.25), (colour, tinted, 0.10), (band or colour, tinted and band is None, 0.12)]
        table = np.repeat([0, 1, 2, 2, 2, 2, 3], net.shape[1] - 1).reshape(7, -1)
        inside = (0.0, 0.4 * low, -0.1 * length)
        self.skin(net, inside=inside, each=(table, finishes))
        # The transom, flat from side to side.
        back = net[:, 0]
        self.skin(np.stack([back, back * (0.0, 1.0, 1.0), back * (-1.0, 1.0, 1.0)], 1), inside=(0.0, 0.4 * low, 0.0), mirror=False, each=(np.repeat([0, 1, 2, 2, 2, 2, 3], 2).reshape(7, 2), finishes))
        self.rows, self.top = net, net[-1]

    def edge(self, inset=0.0, rise=0.0, first=0.0, last=1.0, count=None):
        """Points along the deck edge between two shares of the length, moved inwards and upwards."""
        z0, z1 = self.top[0, 2], self.top[-1, 2]
        z = self.top[:, 2] if count is None else np.linspace(z0 + first * (z1 - z0), z0 + last * (z1 - z0), count)
        z = z[(z >= z0 + first * (z1 - z0) - 1e-6) & (z <= z0 + last * (z1 - z0) + 1e-6)]
        x, y = (np.interp(z, self.top[:, 2], self.top[:, k]) for k in (0, 1))
        return np.stack([np.maximum(x - inset, 0.0), y + rise, np.minimum(z, z1 - inset)], 1)

    def deck(self, drop=0.0, inset=0.10, colour=TEAK, cap=WHITE, camber=0.0, first=0.0, last=1.0, rough=0.6):
        """The floor inside the hull, `drop` below its edge, with the inner side of the bulwark and what lies on top of it."""
        outer, inner = self.edge(first=first, last=last), self.edge(inset, first=first, last=last)
        self.skin(np.stack([outer, inner]), cap, rough=0.25, inside=(0.0, -50.0, 0.0))
        floor = inner - (0.0, drop, 0.0)
        stem = self.rows[:, -1]
        floor[:, 2] = np.minimum(floor[:, 2], np.interp(floor[:, 1], stem[:, 1], stem[:, 2]) - 0.05)
        floor[:, 0] = np.clip(np.minimum(floor[:, 0], self.room(floor[:, 2], floor[:, 1]) - 0.04), 0.0, None)
        if drop > 0.02:
            far = np.array([100.0, 0.0, 0.0])
            self.skin(np.stack([inner, floor]), WHITE, rough=0.3, inside=far)
            back = np.stack([inner[0], floor[0]])
            self.skin(np.stack([back, back * (-1.0, 1.0, 1.0)], 1), WHITE, rough=0.3, inside=(0.0, 0.0, -1e3), mirror=False)
        self.across(floor, colour=colour, rough=rough, camber=camber)
        return floor

    # ---- what stands on deck

    @staticmethod
    def plan(back, front, half, nose, square=2.6, narrow=1.0):
        """Half the outline of a deckhouse seen from above, from its back corner along the side and round the front to the middle: [n, (x, z)]. `narrow` is its width where the front begins."""
        a = np.linspace(0.0, 0.5 * np.pi, 22)
        x, z = half * narrow * np.cos(a) ** (2.0 / square), front - nose + nose * np.sin(a) ** (2.0 / square)
        side = np.linspace(back, front - nose, 12)[:-1]
        x[-1] = 0.0
        return np.concatenate([np.stack([half + (half * narrow - half) * _ramp(side, back, front - nose), side], 1), np.stack([x, z], 1)])

    def house(self, plan, bottom, top, lean=(0.6, 0.2), tumble=0.06, glass=(0.35, 0.85), pitch=1.5, post=0.14, colour=WHITE, tinted=False, back=0.8, solid=0.0):
        """A deckhouse over a plan: walls that lean inwards, a band of dark glass between two shares of its height, divided every `pitch` metres; `lean` is how far its front goes back and its back goes forward over the height. Returns the plan at its top."""
        plan = np.asarray(plan, float)
        run = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(plan, axis=0).T))])
        cuts, kinds = [0.0], []
        count = max(1, int(round((run[-1] - post) / pitch)))
        pane = (run[-1] - 0.5 * post) / count - post
        for k in range(count):
            a = k * (pane + post)
            cuts += [a + post, *(a + post + np.linspace(0.0, pane, 4)[1:])]
            # Light behind the windows of the sides; whoever steers wants none in front.
            ahead = np.interp(a + post + pane, run, plan[:, 1]) - np.interp(a + post, run, plan[:, 1]) < 0.6 * pane
            kinds += [0, *([0 if a + 0.5 * pane < solid * run[-1] else 2 if ahead else (1, 3, 4)[(5 * k * k + 3 * k) % 7 % 3]] * 3)]
        cuts.append(run[-1])
        kinds.append(0)
        x, z = (np.interp(cuts, run, plan[:, k]) for k in (0, 1))
        levels = [0.0, 1.0] if glass is None else [0.0, glass[0], glass[1], 1.0]
        start, span = plan[0, 1], plan[-1, 1] - plan[0, 1]
        at = lambda x, z, v: np.stack([x * (1.0 - tumble * v), np.full_like(x, bottom + v * (top - bottom)), start + lean[1] * v + (z - start) * (1.0 - v * (lean[0] + lean[1]) / span)], 1)
        net = np.stack([at(x, z, v) for v in levels])
        table = np.zeros((len(levels) - 1, len(cuts) - 1), int)
        if glass is not None:
            table[1] = kinds
        middle = (0.0, bottom, 0.5 * (plan[0, 1] + plan[-1, 1]))
        finishes = [(colour, tinted, 0.16), (GLASS, HOME, PANE), (GLASS, False, PANE), (GLASS, HOME - 0.1, PANE), (GLASS, HOME + 0.1, PANE)]
        self.skin(net, inside=middle, each=(table, finishes))
        # The back, mostly a sliding door of glass.
        rear = net[:, 0]
        shares = np.array([1.0, back, 0.02, -0.02, -back, -1.0])
        doors = np.zeros((len(levels) - 1, 5), int)
        if back and glass is not None:
            doors[:2, [1, 3]] = 1
        self.skin(np.stack([rear * (k, 1.0, 1.0) for k in shares], 1), inside=(0.0, bottom, plan[-1, 1]), mirror=False, each=(doors, finishes))
        return at(plan[:, 0], plan[:, 1], 1.0)[:, [0, 2]]

    @staticmethod
    def grown(plan, side, aft, ahead):
        """A plan that reaches out over what is below it."""
        plan = np.asarray(plan, float)
        half, span = plan[:, 0].max(), plan[-1, 1] - plan[0, 1]
        far = (plan[:, 1] - plan[0, 1]) / span
        return np.stack([plan[:, 0] * (1.0 + side / half), plan[:, 1] - aft * (1.0 - _ramp(far, 0.0, 0.6)) + ahead * _ramp(far, 0.5, 1.0)], 1)

    def plate(self, plan, y, thick, colour=WHITE, floor=None, camber=0.0, tinted=False, slope=0.0):
        """A deck or a roof: both faces and a rounded rim. `slope` lowers its front."""
        plan = np.asarray(plan, float)
        low = y - slope * _ramp(plan[:, 1], plan[0, 1], plan[-1, 1])
        rows = [np.stack([plan[:, 0] * k, low + h * thick, plan[:, 1]], 1) for k, h in ((0.985, 0.0), (1.0, 0.3), (1.0, 0.7), (0.985, 1.0))]
        middle = (0.0, y + 0.5 * thick, plan[:, 1].mean())
        self.skin(np.array(rows), colour, tinted, 0.18, inside=middle)
        ends = np.array([row[0] for row in rows])
        self.skin(np.stack([ends, ends * (-1.0, 1.0, 1.0)], 1), colour, tinted, 0.18, inside=(0.0, y, plan[-1, 1]), mirror=False)
        self.across(rows[3], colour=floor or colour, rough=0.6 if floor else 0.2, camber=camber, tinted=tinted and floor is None)
        self.across(rows[0], up=False, colour=colour, rough=0.3, tinted=tinted)

    def parapet(self, plan, y, height, first=0.0, last=1.0, colour=WHITE, thick=0.08, lean=0.0, tinted=False):
        """A low wall along part of a plan."""
        plan = np.asarray(plan, float)
        far = (plan[:, 1] - plan[0, 1]) / (plan[-1, 1] - plan[0, 1])
        some = plan[(far >= first - 1e-6) & (far <= last + 1e-6)]
        half = plan[:, 0].max()
        rise = height * _ramp(some[:, 1], some[0, 1], some[0, 1] + 1.6 * height + 0.2)
        outer = [np.stack([some[:, 0] * (1.0 + lean * v / half), y + v * rise, some[:, 1]], 1) for v in (0.0, 1.0)]
        inner = [line * (1.0 - thick / half, 1.0, 1.0) - (0.0, 0.0, thick) * (np.asarray(some[:, 1] > some[0, 1] + 0.8 * (some[-1, 1] - some[0, 1]))[:, None]) for line in outer]
        middle = (0.0, y, some[:, 1].mean())
        self.skin(np.array(outer), colour, tinted, 0.16, inside=middle)
        self.skin(np.array(inner), colour, False, 0.3, inside=middle, inner=True)
        self.skin(np.stack([outer[1], inner[1]]), colour, tinted, 0.2, inside=(0.0, -50.0, 0.0))

    def rail(self, line, height=0.9, step=1.6, wires=(0.5,), radius=0.018, both=True):
        """Stainless rail along a line of points on the +x side."""
        line = np.asarray(line, float)
        run = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        at = lambda s: np.stack([np.interp(s, run, line[:, k]) for k in range(3)], -1)
        for share in (1.0, *wires):
            self.bar(at(np.linspace(0.0, run[-1], max(3, int(run[-1] / 0.8)))) + (0.0, share * height, 0.0), radius if share == 1.0 else 0.5 * radius, both=both, sides=6 if share == 1.0 else 4, caps=False)
        for s in np.linspace(0.0, run[-1], max(2, int(round(run[-1] / step)) + 1)):
            foot = at(s)
            self.bar([foot, foot + (0.0, height, 0.0)], 0.8 * radius, both=both, sides=5, caps=False)

    def fenders(self, shares, radius, height, colour=WHITE):
        for share in shares:
            x, y, z = self.edge(first=share, last=share + 1e-3, count=2)[0]
            y0 = max(0.10, 0.30 * y - 0.5 * height)
            for side in (1.0, -1.0):
                self.tube(np.array([(side * (x + 0.9 * radius), y0 + height * k, z) for k in (0.0, 0.08, 0.2, 0.8, 0.92, 1.0)]), radius * np.array([0.25, 0.75, 1.0, 1.0, 0.75, 0.25]), colour, False, 0.45, 0.0, 10, "Boat")
                self.bar([(side * (x + 0.9 * radius), y0 + height, z), (side * (x - 0.04), y + 0.02, z)], 0.012, ROPE, 0.8, 0.0, 4, caps=False)

    def panes(self, first, last, low, high, count, gap=0.12, slant=0.3):
        """Windows in the hull, between two shares of its length and two of its height; `slant` leans their ends."""
        z0, span = self.top[0, 2], self.top[-1, 2] - self.top[0, 2]
        for k in range(count):
            a, b = (z0 + span * (first + (last - first) * (k + s * (1.0 - gap) + 0.5 * gap) / count) for s in (0.0, 1.0))
            lines = []
            for v in np.linspace(0.0, 1.0, 5):
                z = np.linspace(a, b, max(5, int(3.0 * (b - a)))) + slant * (v - 0.5) * (high - low) * self.top[0, 1]
                x, y = self._side(z, low + v * (high - low))
                lines.append(np.stack([x + 0.018, y, z], 1))
            self.skin(np.array(lines), GLASS, HOME, PANE, inside=(0.0, 0.0, 0.5 * (a + b)))

    def bulkhead(self, z, floor, camber=0.0, colour=WHITE):
        """The wall across the boat where the foredeck ends and the cockpit begins, seen from the stern."""
        high = float(np.interp(z, self.top[:, 2], self.top[:, 1]))
        lines = []
        for v in (0.0, 0.5, 1.0):
            y = floor + v * (high - floor)
            half = float(self.room(z, y)[0]) - 0.03 * (1.0 - v)
            lines.append([(half * k, y + camber * v * (1.0 - k * k) * (v == 1.0), z) for k in (1.0, 0.5, 0.0, -0.5, -1.0)])
        self.skin(np.array(lines), colour, rough=0.3, inside=(0.0, floor, z + 10.0), mirror=False)

    def pad(self, z0, z1, half, thick, camber=0.0, colour=CREAM, rough=0.75, lift=0.0):
        """Something flat that lies on the foredeck and follows it: a mattress, a hatch."""
        z, x = np.linspace(z0, z1, 6), half * np.array([1.0, 0.94, 0.5, 0.0])
        width, height = (np.interp(z, self.top[:, 2], self.top[:, k])[:, None] for k in (0, 1))
        y = height + camber * (1.0 - (x[None] / width) ** 2) + lift
        top = np.stack([np.broadcast_to(x[None], y.shape), y + thick * np.array([0.75, 1.0, 1.0, 1.0]), np.broadcast_to(z[:, None], y.shape)], -1)
        foot = top[:, 0] - (0.0, 0.75 * thick + 0.05, 0.0)
        middle = (0.0, float(height.min()) - 5.0, 0.5 * (z0 + z1))
        self.skin(top, colour, rough=rough, inside=middle)
        self.skin(np.stack([top[:, 0], foot], 1), colour, rough=rough, inside=(0.0, float(y.mean()), 0.5 * (z0 + z1)))
        for k, way in ((0, 10.0), (-1, -10.0)):
            self.skin(np.stack([top[k], top[k] - (0.0, thick + 0.08, 0.0)]), colour, rough=rough, inside=(0.0, float(y.mean()), 0.5 * (z0 + z1) + way))

    def room(self, z, y):
        """Half the width of the hull at some places along it and at some heights."""
        z, y = np.atleast_1d(np.asarray(z, float)), np.atleast_1d(np.asarray(y, float))
        return self._side(z, y / np.interp(z, self.top[:, 2], self.top[:, 1]))[0]

    def _side(self, z, share):
        """Where the hull is at some places along it and at a share of its height: how far out, how high."""
        rows = self.rows
        at = [np.stack([np.interp(z, row[:, 2], row[:, 0]), np.interp(z, row[:, 2], row[:, 1])], 1) for row in rows]
        heights = np.array([row[:, 1] for row in at])
        want = share * heights[-1]
        k = np.clip(np.sum(heights < want, axis=0), 1, len(rows) - 1)
        i = np.arange(len(z))
        lower, upper = np.array(at)[k - 1, i], np.array(at)[k, i]
        t = (want - lower[:, 1]) / np.maximum(upper[:, 1] - lower[:, 1], 1e-6)
        return lower[:, 0] + t * (upper[:, 0] - lower[:, 0]), want

    def outboard(self, z, y, count=1, colour=DARK, big=1.0):
        for k in range(count):
            x = (k - 0.5 * (count - 1)) * 0.75 * big
            s = big
            self.tube([(x, y + 0.02 * s, z - 0.16 * s), (x, y + 0.25 * s, z - 0.19 * s), (x, y + 0.52 * s, z - 0.21 * s), (x, y + 0.72 * s, z - 0.17 * s)], np.array([0.16, 0.23, 0.24, 0.13]) * s, colour, False, 0.18, 0.0, 12, "Boat")
            self.solid((x - 0.09 * s, -0.5, z - 0.30 * s), (x + 0.09 * s, y + 0.05 * s, z - 0.10 * s), colour, rough=0.3)

    def radar(self, x, y, z, width=1.3):
        self.solid((x - 0.13, y, z - 0.13), (x + 0.13, y + 0.18, z + 0.13), WHITE, rough=0.3)
        self.solid((x - 0.5 * width, y + 0.20, z - 0.05), (x + 0.5 * width, y + 0.30, z + 0.05), WHITE, rough=0.3)

    def wheel(self, centre, radius=0.2, turn=60.0, colour=DARK):
        a = np.linspace(0.0, 2 * np.pi, 17)
        c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
        ring = np.stack([radius * np.cos(a), radius * np.sin(a) * s, -radius * np.sin(a) * c], 1) + centre
        self.bar(ring, 0.014, colour, 0.4, 0.0, 5, caps=False)
        self.bar([ring[0], ring[8]], 0.01, STEEL, sides=4, caps=False)


# ---- small boats

def _console(m, y, z, wide=0.62, tall=1.0, shield=0.45, colour=WHITE):
    m.solid((-0.5 * wide, y, z - 0.25), (0.5 * wide, y + tall, z + 0.25), colour, rough=0.25)
    m.solid((-0.5 * wide - 0.02, y + tall - 0.02, z + 0.12), (0.5 * wide + 0.02, y + tall + shield, z + 0.145), GLASS, rough=PANE, turn=-28.0, about=(y + tall, z + 0.13))
    m.wheel((0.0, y + 0.88 * tall, z - 0.33))


def rib():
    m = Boat("rib", 5.8, 2.4)
    m.hull(0.42, 0.62, stern=0.95, middle=0.5, rake=0.10, flare=0.35, boot=0.05, colour=(0.80, 0.80, 0.80), tinted=False, stripe=(0.75, 0.75, 0.75))
    m.deck(0.18, 0.25, colour=(0.62, 0.63, 0.64), rough=0.7)
    line = m.edge(0.10, 0.02)
    a, line = np.linspace(0.0, 0.5 * np.pi, 8), line[line[:, 0] > 0.42][::3]
    bow = np.stack([line[-1, 0] * np.cos(a), np.full(8, line[-1, 1] + 0.01), line[-1, 2] + 0.44 * np.sin(a)], 1)
    path = np.concatenate([[(line[0, 0], line[0, 1], line[0, 2] - 0.35)], line[:-1], bow])
    around = np.concatenate([path, path[-2::-1] * (-1.0, 1.0, 1.0)])
    radii = np.full(len(around), 0.235)
    radii[[0, -1]] = 0.08
    m.bar(around, radii, (1.0, 1.0, 1.0), 0.55, 0.0, 12, tinted=True)
    m.bar((around[1:-1] - (0.0, 0.0, -0.3)) * (1.17, 1.0, 1.06) + (0.0, -0.02, -0.3), 0.032, DARK, 0.6, 0.0, 5)
    _console(m, 0.28, 0.15)
    m.solid((-0.42, 0.28, -0.95), (0.42, 0.80, -0.55), (0.30, 0.31, 0.33), rough=0.6)
    m.solid((-0.42, 0.80, -1.02), (0.42, 1.15, -0.92), (0.30, 0.31, 0.33), rough=0.6)
    m.solid((-0.55, 0.28, 1.05), (0.55, 0.58, 1.85), (0.30, 0.31, 0.33), rough=0.6)
    m.bar([(0.72, 0.5, -2.35), (0.72, 1.75, -2.55), (0.55, 1.9, -2.58), (-0.55, 1.9, -2.58), (-0.72, 1.75, -2.55), (-0.72, 0.5, -2.35)], 0.025)
    m.outboard(-2.9, 0.62, 1, big=1.05)
    return m.done()


def pointu():
    """The fishing boat of this coast: pointed at both ends, with a post at the bow and an engine under a box."""
    m = Boat("pointu", 5.6, 2.15)
    m.hull(0.55, 0.98, stern=0.10, middle=0.46, rake=0.05, flare=0.30, boot=0.10, full=(1.9, 2.3), lift=0.28, band=(0.90, 0.88, 0.80), stripe=(0.42, 0.12, 0.09), bottom=(0.42, 0.12, 0.09))
    m.deck(0.30, 0.07, colour=(0.66, 0.52, 0.36), cap=(0.62, 0.44, 0.28))
    bow = m.edge(0.05, 0.015, first=0.70)
    m.across(bow, colour=(0.70, 0.56, 0.40), camber=0.06)
    m.across(m.edge(0.05, 0.015, last=0.16), colour=(0.70, 0.56, 0.40), camber=0.05)
    m.solid((-0.06, 0.55, 2.66), (0.06, 1.38, 2.80), (0.62, 0.44, 0.28))
    m.solid((-0.05, 0.35, -2.86), (0.05, 1.10, -2.76), (0.62, 0.44, 0.28))
    m.solid((-0.33, 0.26, -0.75), (0.33, 0.82, 0.30), (0.90, 0.88, 0.80), rough=0.35)
    for z in (-1.35, 0.85):
        half = float(m.room([z - 0.13, z + 0.13], [0.52, 0.52]).min()) - 0.05
        m.solid((-half, 0.52, z - 0.13), (half, 0.565, z + 0.13), (0.66, 0.50, 0.34))
    m.bar([(0.0, 0.80, -2.72), (0.05, 0.92, -1.95)], 0.025, (0.62, 0.44, 0.28), 0.5, 0.0)
    m.bar([(0.55, 0.60, -1.5), (0.38, 0.62, 1.5)], 0.022, (0.75, 0.62, 0.45), 0.5, 0.0)
    m.fenders((0.35, 0.62), 0.10, 0.45, (0.85, 0.45, 0.15))
    return m.done()


def launch():
    m = Boat("launch", 6.6, 2.5)
    m.hull(0.72, 1.08, stern=0.92, middle=0.42, rake=0.13, flare=0.30, boot=0.07)
    m.deck(0.36, 0.13, colour=(0.80, 0.79, 0.76), rough=0.5)
    bow = m.edge(0.13, -0.07, first=0.64, last=0.965)
    m.across(bow, colour=CREAM, camber=0.03, rough=0.7)
    m.bulkhead(bow[0, 2] - 0.01, 0.38)
    _console(m, 0.38, 0.1, wide=0.75, tall=0.95, shield=0.5)
    m.solid((-0.45, 0.38, -1.05), (0.45, 0.92, -0.62), CREAM, rough=0.6)
    m.solid((-0.45, 0.92, -1.10), (0.45, 1.30, -1.00), CREAM, rough=0.6)
    m.solid((-0.95, 0.38, -2.85), (0.95, 0.76, -2.30), CREAM, rough=0.6)
    m.rail(m.edge(0.07, 0.0, first=0.66, last=0.99), 0.32, 0.8, (), 0.014)
    m.bar([(0.95, 0.75, -0.9), (0.90, 2.05, -0.55), (-0.90, 2.05, -0.55), (-0.95, 0.75, -0.9)], 0.022)
    m.solid((-1.0, 2.05, -1.35), (1.0, 2.10, 0.45), (0.18, 0.24, 0.38), rough=0.8)
    m.outboard(-3.32, 0.80, 1, big=1.1)
    m.fenders((0.25, 0.55), 0.10, 0.50)
    return m.done()


def covered():
    """An open boat under its winter cover, which has the colour of the placement."""
    m = Boat("covered", 6.8, 2.5)
    m.hull(0.74, 1.06, stern=0.92, middle=0.42, rake=0.13, flare=0.30, boot=0.07, tinted=False, colour=WHITE)
    line = m.edge()
    rows = []
    share = (line[:, 2] - line[0, 2]) / (line[-1, 2] - line[0, 2])
    ridge = 0.16 + 0.62 * np.exp(-((share - 0.44) / 0.17) ** 2) + 0.20 * np.exp(-((share - 0.14) / 0.10) ** 2)
    ridge = ridge * (1.0 - 0.9 * _ramp(share, 0.85, 1.0))
    wrinkle = 0.018 * np.sin(23.0 * share) + 0.012 * np.sin(51.0 * share + 1.0)
    for k, rise, out in ((1.0, -0.16, 0.035), (1.0, 0.0, 0.03), (0.9, 0.05, 0.0), (0.62, 0.42, 0.0), (0.32, 0.82, 0.0), (0.12, 0.97, 0.0), (0.0, 1.0, 0.0)):
        y = line[:, 1] + (rise if rise <= 0.0 else rise * ridge + wrinkle * np.sin(np.pi * min(rise * 1.2, 1.0)))
        rows.append(np.stack([line[:, 0] * k + out * (line[:, 0] > 0.02), y, line[:, 2] + (0.03 if k == 1.0 else 0.0) * share], 1))
    m.skin(np.array(rows), (1.0, 1.0, 1.0), True, 0.85, inside=(0.0, 0.3, 0.0))
    back = np.array(rows)[:, 0]
    m.skin(np.stack([back, back * (0.0, 1.0, 1.0), back * (-1.0, 1.0, 1.0)], 1), (1.0, 1.0, 1.0), True, 0.85, inside=(0.0, 0.3, 0.0), mirror=False)
    m.outboard(-3.42, 0.82, 1, big=1.1)
    m.fenders((0.30, 0.58), 0.10, 0.50, (0.20, 0.28, 0.50))
    return m.done()


def cruiser():
    m = Boat("cruiser", 9.6, 3.2)
    m.hull(1.05, 1.62, stern=0.92, middle=0.40, rake=0.14, flare=0.32, boot=0.09, tail=0.35)
    m.deck(0.50, 0.16, colour=TEAK, last=0.56)
    # The foredeck, rounded, with a sun pad and a hatch.
    bow = m.edge(0.0, 0.0, first=0.55)
    m.across(bow, colour=WHITE, camber=0.24, rough=0.25)
    m.bulkhead(bow[0, 2], 0.55, 0.24)
    m.pad(1.45, 3.0, 0.75, 0.11, 0.24)
    m.pad(3.25, 3.62, 0.22, 0.03, 0.24, GLASS, PANE)
    # Raked windscreen round the helm.
    plan = m.plan(-0.55, 1.35, 1.36, 1.25, 2.4)
    m.house(plan, 1.20, 2.02, lean=(1.05, 0.0), tumble=0.13, glass=(0.12, 0.93), pitch=1.7, post=0.05, back=0.0, colour=(0.80, 0.80, 0.80))
    for x in (-0.55, 0.55):
        m.solid((x - 0.30, 0.55, -0.45), (x + 0.30, 1.22, 0.02), CREAM, rough=0.65)
        m.solid((x - 0.30, 1.22, -0.52), (x + 0.30, 1.72, -0.40), CREAM, rough=0.65)
    m.solid((-1.25, 0.55, -3.65), (1.25, 0.98, -2.55), CREAM, rough=0.7)
    m.solid((0.75, 0.55, -2.50), (1.30, 0.98, -0.95), CREAM, rough=0.7)
    # Radar arch over the cockpit.
    arch = np.array([(1.42, 1.05, -1.75), (1.36, 1.75, -1.45), (1.10, 2.28, -1.15), (0.55, 2.46, -1.05), (0.0, 2.50, -1.02)])
    for shift in (0.0, 0.22):
        path = np.concatenate([arch, arch[-2::-1] * (-1.0, 1.0, 1.0)]) - (0.0, 0.0, shift)
        m.bar(path, 0.085, WHITE, 0.2, 0.0, 10)
    m.radar(0.0, 2.58, -1.12, 0.6)
    m.bar([(0.85, 2.35, -1.2), (0.95, 4.1, -1.6)], 0.010, WHITE, 0.4, 0.0, 4)
    m.solid((-1.35, 0.26, -5.35), (1.35, 0.34, -4.55), TEAK, rough=0.6)
    m.panes(0.52, 0.80, 0.56, 0.74, 3)
    m.rail(m.edge(0.10, 0.0, first=0.55, last=0.995), 0.62, 1.0, (0.5,), 0.015)
    m.fenders((0.22, 0.42, 0.62), 0.13, 0.60, NAVY)
    m.lamp((-1.15, 1.02, -2.52), (1.15, 1.04, -2.50), 0.02)
    return m.done()


def sloop():
    m = Boat("sloop", 12.0, 3.9)
    m.hull(1.05, 1.38, stern=0.80, middle=0.44, rake=0.07, flare=0.20, boot=0.10, tail=0.25, full=(1.7, 2.1), stripe=NAVY)
    m.across(m.edge(0.0, 0.0), colour=(0.86, 0.85, 0.82), camber=0.10, rough=0.55)
    m.bar(m.edge(0.05, 0.02), 0.03, (0.62, 0.46, 0.30), 0.5, 0.0, 5, both=True)
    m.house(m.plan(-1.7, 3.1, 1.05, 2.6, 2.1, 0.92), 1.15, 1.68, lean=(1.0, 0.05), tumble=0.16, glass=(0.30, 0.74), pitch=1.15, post=0.32, back=0.35, colour=WHITE)
    roof = m.plan(-1.68, 2.1, 0.90, 2.3, 2.1, 0.92)
    m.plate(roof, 1.66, 0.05, (0.88, 0.87, 0.84), camber=0.05)
    m.solid((-0.28, 1.72, 0.55), (0.28, 1.78, 1.10), GLASS, rough=PANE)
    # Cockpit: benches, wheel, table and a hood over the companionway.
    m.solid((-1.25, 1.05, -5.2), (1.25, 1.17, -1.75), TEAK, rough=0.65)
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.62, side * 1.22))
        m.solid((x0, 1.17, -4.6), (x1, 1.52, -1.95), WHITE, rough=0.3)
        m.solid((x0 + 0.03, 1.52, -4.55), (x1 - 0.03, 1.58, -2.0), NAVY, rough=0.8)
    m.solid((-0.16, 1.17, -4.35), (0.16, 1.95, -4.10), WHITE, rough=0.3)
    m.wheel((0.0, 1.98, -4.42), 0.48, 80.0, STEEL)
    a = np.linspace(0.0, 0.5 * np.pi, 9)
    hood = np.array([np.stack([1.02 * np.cos(a), 1.60 + high * np.sin(a), np.full(9, z)], 1) for z, high in ((-2.20, 0.74), (-1.90, 0.76), (-1.55, 0.72), (-1.42, 0.68), (-0.95, 0.24), (-0.80, 0.08))])
    m.skin(hood, inside=(0.0, 1.5, -1.6), each=(np.array([0, 0, 0, 1, 0]).repeat(8).reshape(5, 8), [(NAVY, False, 0.85), (GLASS, False, 0.12)]))
    m.skin(hood[:1].repeat(2, 0) - np.array([(0.0, 0.0, 0.0), (0.0, 0.0, -0.05)])[:, None], NAVY, rough=0.85, inside=(0.0, 1.5, -1.6))
    # Rig: mast, boom under its cover, furled foresail, stays.
    head, foot = 16.4, (0.0, 1.70, 0.85)
    m.tube([foot, (0.0, head, 0.70)], 0.085, (0.85, 0.86, 0.87), False, 0.32, 0.9, 10, "Boat")
    m.bar([(0.0, 2.72, 0.72), (0.0, 2.78, -3.75)], 0.07, (0.85, 0.86, 0.87), 0.32, 0.9, 8)
    m.tube([(0.0, 2.95, 0.70), (0.0, 3.06, -0.4), (0.0, 2.98, -2.0), (0.0, 2.92, -3.65)], np.array([0.24, 0.20, 0.16, 0.09]), NAVY, False, 0.85, 0.0, 10, "Boat")
    tip = m.top[-1] + (0.0, 0.05, -0.12)
    m.tube([tip, tip + (np.array([0.0, 15.7, 0.78]) - tip) * 0.05, tip + (np.array([0.0, 15.7, 0.78]) - tip) * 0.5, (0.0, 15.7, 0.78)], np.array([0.03, 0.10, 0.075, 0.02]), (0.90, 0.89, 0.86), False, 0.8, 0.0, 8, "Boat")
    for y, wide in ((6.6, 0.95), (11.2, 0.75)):
        m.bar([(-wide, y, 0.62), (0.0, y + 0.04, 0.78), (wide, y, 0.62)], 0.022, (0.85, 0.86, 0.87), 0.32, 0.9, 5)
    for side in (1.0, -1.0):
        m.bar([(side * 1.80, 1.22, 0.45), (side * 0.95, 6.6, 0.62), (side * 0.75, 11.2, 0.62), (0.0, head - 0.4, 0.70)], 0.006, sides=4, caps=False)
        m.bar([(side * 1.80, 1.22, 0.25), (0.0, 6.5, 0.76)], 0.006, sides=4, caps=False)
    m.bar([(0.0, 1.15, -5.75), (0.0, head, 0.66)], 0.006, sides=4, caps=False)
    m.bar([(0.0, head, 0.70), (0.0, head + 0.9, 0.70)], 0.006, sides=4)
    m.solid((-0.02, head + 0.1, 0.45), (0.02, head + 0.13, 0.95), DARK)
    for first, last in ((0.02, 0.98),):
        m.rail(m.edge(0.09, 0.02, first=first, last=last), 0.60, 1.9, (0.5,), 0.010)
    m.solid((-0.9, 0.42, -6.1), (0.9, 0.48, -5.72), TEAK, rough=0.6)
    m.panes(0.52, 0.70, 0.56, 0.72, 2, 0.4)
    m.fenders((0.30, 0.48, 0.64), 0.13, 0.62)
    return m.done()


# ---- motor yachts

def flybridge():
    m = Boat("flybridge", 16.0, 4.7)
    m.hull(1.45, 2.25, stern=0.92, middle=0.40, rake=0.13, flare=0.34, boot=0.12, tail=0.5)
    m.deck(0.55, 0.16, colour=TEAK, last=0.36)
    side = m.edge(0.0, 0.0, first=0.35)
    m.across(side, colour=WHITE, camber=0.20, rough=0.3)
    m.bulkhead(side[0, 2], 0.90, 0.20)
    plan = m.plan(-3.3, 3.3, 1.88, 3.2, 2.5, 0.96)
    roof = m.house(plan, 1.35, 3.28, lean=(2.0, 0.0), tumble=0.10, glass=(0.36, 0.90), pitch=1.9, post=0.10, back=0.86)
    deck = m.grown(roof, 0.28, 2.5, 0.15)
    m.plate(deck, 3.24, 0.16, WHITE, floor=TEAK, camber=0.02)
    m.lamp((-1.5, 3.215, -5.1), (1.5, 3.235, -5.0), 0.10)
    m.lamp((-1.5, 3.215, -3.75), (1.5, 3.235, -3.65), 0.10)
    m.parapet(deck, 3.38, 0.62, first=0.22, lean=0.10)
    # Flybridge: helm, seats, table, arch with radar and a bimini.
    m.solid((-1.0, 3.40, 0.35), (1.0, 4.18, 0.75), WHITE, rough=0.25)
    m.solid((-1.25, 4.06, 1.08), (1.25, 4.48, 1.11), GLASS, rough=PANE, turn=-35.0, about=(4.06, 1.1))
    m.wheel((0.55, 4.12, 0.27), 0.19)
    for x in (-0.55, 0.55):
        m.solid((x - 0.30, 3.40, -0.75), (x + 0.30, 3.98, -0.30), CREAM, rough=0.65)
        m.solid((x - 0.30, 3.98, -0.82), (x + 0.30, 4.45, -0.70), CREAM, rough=0.65)
    m.solid((-1.55, 3.40, -3.6), (-0.75, 3.85, -1.3), CREAM, rough=0.7)
    m.solid((-0.45, 3.40, -3.1), (0.65, 4.08, -2.2), TEAK, rough=0.4)
    m.solid((-1.5, 3.40, -5.1), (1.5, 3.72, -4.2), CREAM, rough=0.7)
    legs = np.array([(1.72, 3.40, -2.35), (1.62, 4.5, -2.85), (1.35, 5.18, -3.10), (0.7, 5.36, -3.16), (0.0, 5.40, -3.18)])
    for shift in (0.0, 0.3):
        m.bar(np.concatenate([legs, legs[-2::-1] * (-1.0, 1.0, 1.0)]) - (0.0, 0.0, shift), 0.10, WHITE, 0.2, 0.0, 10)
    m.solid((-1.45, 5.28, -3.1), (1.45, 5.34, -0.4), (0.88, 0.86, 0.80), rough=0.8)
    for x in (-1.4, 1.4):
        m.bar([(x, 5.28, -0.45), (x, 4.0, 0.35)], 0.02)
    m.radar(0.0, 5.48, -3.3, 1.2)
    m.ball((0.75, 5.72, -3.3), 0.22)
    m.bar([(-0.9, 5.4, -3.3), (-1.0, 8.0, -3.9)], 0.012, WHITE, 0.4, 0.0, 4)
    # Cockpit below the overhang, bathing platform, foredeck.
    m.solid((-1.6, 0.90, -7.2), (1.6, 1.38, -6.55), CREAM, rough=0.7)
    m.solid((-0.8, 0.90, -6.2), (0.8, 1.58, -5.3), TEAK, rough=0.4)
    m.solid((-2.0, 0.34, -9.0), (2.0, 0.44, -7.7), TEAK, rough=0.6)
    m.bar([(1.75, 1.45, -5.2), (1.72, 3.25, -5.35)], 0.035, both=True)
    m.pad(3.8, 5.6, 1.0, 0.13, 0.20)
    m.pad(5.95, 6.45, 0.26, 0.04, 0.20, GLASS, PANE)
    m.panes(0.42, 0.62, 0.42, 0.66, 1)
    m.panes(0.65, 0.80, 0.50, 0.66, 2)
    m.rail(m.edge(0.12, 0.0, first=0.40, last=0.995), 0.80, 1.5, (0.33, 0.66), 0.018)
    m.fenders((0.16, 0.32, 0.48, 0.62), 0.17, 0.85, NAVY)
    return m.done()


def sport():
    """A fast open yacht: a long foredeck, a low roof of black glass."""
    m = Boat("sport", 24.0, 5.8)
    m.hull(1.95, 2.95, stern=0.93, middle=0.42, rake=0.12, flare=0.34, boot=0.15, tail=1.0)
    m.deck(0.75, 0.20, colour=TEAK, last=0.34)
    fore = m.edge(0.0, 0.0, first=0.33)
    m.across(fore, colour=WHITE, camber=0.42, rough=0.25)
    m.bulkhead(fore[0, 2], 1.20, 0.42)
    plan = m.plan(-5.4, 5.6, 2.15, 6.0, 2.2, 0.98)
    roof = m.house(plan, 1.95, 4.15, lean=(4.2, 0.2), tumble=0.17, glass=(0.30, 0.94), pitch=2.7, post=0.09, back=0.90, colour=(0.80, 0.81, 0.82))
    top = m.grown(roof, 0.12, 2.6, 0.0)
    m.plate(top, 4.10, 0.14, WHITE, camber=0.12)
    m.solid((-1.0, 4.27, -3.2), (1.0, 4.33, -0.6), GLASS, rough=PANE)
    m.lamp((-1.6, 4.07, -7.3), (1.6, 4.09, -7.2), 0.12)
    m.lamp((-1.6, 4.07, -5.9), (1.6, 4.09, -5.8), 0.12)
    for side in (1.0, -1.0):
        for shift, inner in ((0.0, False), (-0.06, True)):
            m.skin(np.array([[(side * (2.22 + shift), 1.95, -8.4), (side * (2.18 + shift), 1.95, -5.3)], [(side * (1.90 + shift), 4.12, -6.7), (side * (1.86 + shift), 4.12, -5.1)]]), WHITE, rough=0.16, inside=(0.0, 3.0, -6.5), mirror=False, inner=inner)
    mast = np.array([(0.55, 4.2, -4.3), (0.42, 5.1, -4.9), (0.0, 5.35, -5.05)])
    m.bar(np.concatenate([mast, mast[-2::-1] * (-1.0, 1.0, 1.0)]), 0.13, WHITE, 0.2, 0.0, 10)
    m.radar(0.0, 5.45, -5.05, 1.5)
    m.ball((0.95, 4.72, -4.5), 0.34)
    m.ball((-0.95, 4.72, -4.5), 0.34)
    m.solid((-1.9, 1.20, -10.9), (1.9, 1.75, -9.3), CREAM, rough=0.7)
    m.solid((-1.9, 1.20, -8.9), (-1.1, 1.72, -6.0), CREAM, rough=0.7)
    m.solid((-0.8, 1.20, -8.3), (0.9, 1.92, -6.8), TEAK, rough=0.4)
    m.solid((-2.4, 0.42, -13.2), (2.4, 0.54, -11.3), TEAK, rough=0.6)
    m.pad(5.9, 8.3, 1.25, 0.14, 0.42)
    m.panes(0.36, 0.62, 0.42, 0.66, 1, 0.06)
    m.panes(0.66, 0.80, 0.52, 0.68, 3, 0.35)
    m.rail(m.edge(0.12, 0.0, first=0.56, last=0.995), 0.85, 1.6, (0.33, 0.66), 0.02)
    m.fenders((0.14, 0.28, 0.42, 0.56), 0.22, 1.1, NAVY)
    return m.done()


def _tier(m, plan, floor, ceiling, over, thick=0.22, lean=(1.6, 0.4), glass=(0.32, 0.86), pitch=2.2, floor_colour=TEAK, wall=0.0, first=0.0, tumble=0.05, slope=0.0, lights=True, rail=0.0, tinted=False):
    """One storey of a large yacht: the house, the deck above it that reaches out by `over` (to the side, aft, ahead), and what keeps people on that deck: a wall round its front, a rail aft. Returns the plan of that deck."""
    roof = m.house(plan, floor, ceiling, lean=lean, tumble=tumble, glass=glass, pitch=pitch, post=0.13, back=0.88, tinted=tinted)
    deck = m.grown(roof, *over)
    m.plate(deck, ceiling - 0.02, thick, WHITE, floor=floor_colour, slope=slope)
    if lights:
        z = deck[0, 1]
        half = 0.72 * deck[:, 0].max()
        for z in np.arange(deck[0, 1] + 0.5, plan[0, 1] - 0.3, 1.5):
            m.lamp((-half, ceiling - 0.055, z), (half, ceiling - 0.03, z + 0.10), 0.16)
    if wall:
        m.parapet(deck, ceiling + thick - 0.04, wall, first=first, lean=0.12)
    if rail:
        far = (deck[:, 1] - deck[0, 1]) / (deck[-1, 1] - deck[0, 1])
        line = deck[far <= first + 0.12] * (1.0, 1.0)
        fine = np.stack([line[:, 0] - 0.10, np.full(len(line), ceiling + thick), line[:, 1]], 1)
        m.rail(fine, rail, 1.5, (0.33, 0.66), 0.022)
        m.rail([(fine[0, 0], fine[0, 1], fine[0, 2] + 0.08), (0.0, fine[0, 1], fine[0, 2] + 0.08)], rail, 1.5, (0.33, 0.66), 0.022)
    return deck


def _aerials(m, y, z, size):
    """The mast of a yacht: a leaning tower with a crossbar, radars, domes and whips."""
    tower = [np.array([(0.42, y, z + 0.9), (0.42, y, z - 0.6)]), np.array([(0.26, y + 1.6 * size, z + 0.1), (0.26, y + 1.6 * size, z - 0.8)]), np.array([(0.16, y + 2.6 * size, z - 0.5), (0.16, y + 2.6 * size, z - 1.0)])]
    m.skin(np.array(tower) * (size, 1.0, 1.0), WHITE, rough=0.2, inside=(0.0, y, z))
    for k, sign in ((0, 1.0), (1, -1.0)):
        ring = np.array([row[k] for row in tower]) * (size, 1.0, 1.0)
        m.skin(np.stack([ring, ring * (-1.0, 1.0, 1.0)], 1), WHITE, rough=0.2, inside=(0.0, y, z - sign * 10.0), mirror=False)
    top = tower[2] * (size, 1.0, 1.0)
    m.across(top[::-1], colour=WHITE)
    m.solid((-1.5 * size, y + 1.55 * size, z - 0.75), (1.5 * size, y + 1.70 * size, z - 0.25), WHITE, rough=0.2)
    for side in (1.0, -1.0):
        m.ball((side * 1.25 * size, y + 2.05 * size, z - 0.5), 0.42 * size)
        m.bar([(side * 0.7 * size, y + 1.7 * size, z - 0.5), (side * 0.75 * size, y + 4.4 * size, z - 1.1)], 0.018, WHITE, 0.4, 0.0, 4)
    m.radar(0.0, y + 2.6 * size, z - 0.75, 1.9 * size)
    m.radar(0.0, y + 1.05 * size, z + 0.55, 1.4 * size)
    m.bar([(0.0, y + 2.9 * size, z - 0.9), (0.0, y + 4.0 * size, z - 1.1)], 0.03 * size, WHITE, 0.3, 0.0, 6)


def yacht():
    m = Boat("yacht", 33.0, 7.3)
    m.hull(2.45, 4.15, stern=0.93, middle=0.42, rake=0.11, flare=0.32, boot=0.20, tail=1.4)
    m.deck(0.85, 0.22, colour=TEAK, last=0.995)
    base = 2.45 - 0.85
    plan = m.plan(-8.6, 7.4, 2.75, 5.2, 2.5, 0.96)
    upper = _tier(m, plan, base, 4.55, (0.55, 4.6, 0.3), pitch=2.6, lean=(1.6, 0.4), wall=0.85, first=0.34, rail=0.9)
    second = m.plan(-6.2, 4.6, 2.35, 4.4, 2.4, 0.95)
    sun = _tier(m, second, 4.75, 7.05, (0.55, 3.4, 0.35), pitch=2.0, lean=(2.0, 0.4), wall=0.80, first=0.30, rail=0.9, glass=(0.36, 0.88))
    # Sun deck under a hard top.
    m.solid((-1.6, 7.25, 0.9), (1.6, 7.95, 1.6), WHITE, rough=0.3)
    m.solid((-1.9, 7.25, -6.0), (1.9, 7.65, -4.6), CREAM, rough=0.7)
    m.solid((-1.5, 7.25, -3.4), (-0.6, 7.70, -0.6), CREAM, rough=0.7)
    for x in (-1.75, 1.75):
        m.skin(np.array([[(x - 0.06, 7.2, -1.2), (x - 0.06, 7.2, -0.2)], [(x - 0.06, 9.35, -2.2), (x - 0.06, 9.35, -1.3)]]), WHITE, inside=(x + 5.0, 8.0, -1.0), mirror=False)
        m.skin(np.array([[(x + 0.06, 7.2, -1.2), (x + 0.06, 7.2, -0.2)], [(x + 0.06, 9.35, -2.2), (x + 0.06, 9.35, -1.3)]]), WHITE, inside=(x - 5.0, 8.0, -1.0), mirror=False)
    m.plate(m.plan(-4.3, 1.4, 2.0, 1.6, 2.6), 9.30, 0.18, WHITE, camber=0.05)
    _aerials(m, 9.48, -1.6, 0.85)
    m.lamp((-1.4, 9.27, -2.8), (1.4, 9.29, -2.7), 0.12)
    # After deck, bathing platform, foredeck with its tender.
    m.solid((-2.4, base, -15.1), (2.4, base + 0.5, -14.0), CREAM, rough=0.7)
    m.solid((-1.3, base, -13.0), (1.3, base + 0.72, -11.0), TEAK, rough=0.4)
    m.solid((-1.8, 4.77, -10.4), (1.8, 5.22, -9.4), CREAM, rough=0.7)
    m.solid((-3.1, 0.50, -18.3), (3.1, 0.64, -15.9), TEAK, rough=0.6)
    m.solid((-1.5, 2.6, 9.0), (1.5, 3.35, 11.4), CREAM, rough=0.75)
    m.solid((-0.5, 3.2, 13.0), (0.5, 3.65, 13.9), WHITE, rough=0.3)
    m.panes(0.40, 0.72, 0.38, 0.58, 5, 0.25)
    m.rail(m.edge(0.12, 0.0, first=0.60, last=0.985), 0.55, 1.7, (0.5,), 0.022)
    m.bar([(2.9, 2.4, -12.8), (2.75, 4.55, -12.9)], 0.06, both=True)
    m.fenders((0.12, 0.24, 0.36, 0.48, 0.60), 0.28, 1.4, NAVY)
    return m.done()


def superyacht():
    m = Boat("superyacht", 54.0, 9.8)
    m.hull(3.4, 6.1, stern=0.93, middle=0.42, rake=0.10, flare=0.30, boot=0.28, tail=2.6)
    m.deck(1.0, 0.28, colour=TEAK, last=0.995)
    base = 2.4
    main = m.plan(-15.0, 13.5, 3.75, 8.0, 2.5, 0.97)
    upper = _tier(m, main, base, 5.45, (0.85, 6.6, 0.4), 0.28, pitch=2.8, lean=(1.8, 0.6), wall=0.95, first=0.36, rail=1.0)
    second = m.plan(-12.0, 10.0, 3.35, 7.0, 2.4, 0.96)
    bridge = _tier(m, second, 5.72, 8.45, (0.80, 6.0, 0.6), 0.26, pitch=2.4, lean=(2.2, 0.6), wall=0.95, first=0.34, rail=1.0, glass=(0.34, 0.88))
    third = m.plan(-8.4, 5.6, 2.85, 5.6, 2.3, 0.95)
    sun = _tier(m, third, 8.70, 11.25, (0.75, 4.4, 0.4), 0.24, pitch=2.0, lean=(2.4, 0.6), wall=0.90, first=0.32, rail=1.0, glass=(0.36, 0.90))
    m.solid((-2.2, 11.45, -9.2), (2.2, 11.95, -7.2), CREAM, rough=0.7)
    a = np.linspace(0.0, 2 * np.pi, 25)
    m.bar(np.stack([1.35 * np.cos(a), np.full_like(a, 11.85), -4.9 + 1.35 * np.sin(a)], 1), 0.16, WHITE, 0.3, 0.0, 8, caps=False)
    m.solid((-0.95, 11.45, -5.85), (0.95, 11.80, -3.95), (0.30, 0.62, 0.68), rough=0.05)
    for x in (-2.35, 2.35):
        for s, other in ((-0.08, 5.0), (0.08, -5.0)):
            m.skin(np.array([[(x + s, 11.4, -2.6), (x + s, 11.4, -0.6)], [(x + s, 13.75, -4.0), (x + s, 13.75, -2.2)]]), WHITE, inside=(x + other, 12.5, -2.0), mirror=False)
    m.plate(m.plan(-6.4, 2.4, 2.7, 2.6, 2.6), 13.70, 0.22, WHITE, camber=0.08)
    m.lamp((-1.9, 13.665, -5.4), (1.9, 13.69, -5.25), 0.14)
    _aerials(m, 13.92, -2.4, 1.25)
    m.ball((0.0, 14.75, -4.9), 0.75)
    # Decks aft, garage door, platform, foredeck.
    m.solid((-3.2, base, -24.0), (3.2, base + 0.52, -22.4), CREAM, rough=0.7)
    m.solid((-1.6, base, -20.6), (1.6, base + 0.74, -17.6), TEAK, rough=0.4)
    m.solid((-1.5, 5.73, -16.9), (1.5, 6.46, -14.4), TEAK, rough=0.4)
    m.solid((-2.6, 5.73, -18.7), (2.6, 6.2, -17.7), CREAM, rough=0.7)
    m.solid((-2.2, 8.71, -13.6), (2.2, 9.16, -12.4), CREAM, rough=0.7)
    m.solid((-4.1, 0.62, -29.2), (4.1, 0.80, -25.6), TEAK, rough=0.6)
    m.lamp((-3.4, 1.55, -25.55), (3.4, 1.62, -25.50), 0.05)
    m.solid((-2.2, 4.2, 15.6), (2.2, 4.62, 19.0), CREAM, rough=0.75)
    m.solid((-0.8, 4.6, 21.6), (0.8, 5.25, 23.0), WHITE, rough=0.3)
    m.panes(0.32, 0.70, 0.36, 0.54, 9, 0.30)
    m.panes(0.72, 0.83, 0.46, 0.58, 4, 0.5)
    m.rail(m.edge(0.15, 0.0, first=0.70, last=0.985), 0.45, 1.9, (), 0.028)
    m.bar([(4.0, 3.4, -21.6), (3.85, 5.45, -21.7)], 0.09, both=True)
    m.bar([(3.6, 5.7, -17.4), (3.5, 8.45, -17.5)], 0.08, both=True)
    m.fenders((0.10, 0.20, 0.30, 0.40, 0.50, 0.60), 0.40, 2.0, NAVY)
    return m.done()


def giant():
    m = Boat("giant", 90.0, 14.6)
    m.hull(5.2, 9.0, stern=0.92, middle=0.42, rake=0.09, flare=0.28, boot=0.40, tail=4.5, full=(1.9, 2.9))
    m.deck(1.1, 0.35, colour=TEAK, last=0.995)
    base = 4.1
    main = m.plan(-27.0, 24.0, 5.75, 11.0, 2.5, 0.98)
    _tier(m, main, base, 7.35, (1.1, 10.0, 0.5), 0.34, pitch=3.2, lean=(1.6, 0.8), wall=1.05, first=0.36, rail=1.05)
    second = m.plan(-23.0, 19.0, 5.3, 10.0, 2.4, 0.97)
    _tier(m, second, 7.67, 10.65, (1.1, 9.0, 0.8), 0.32, pitch=3.0, lean=(2.0, 0.8), wall=1.05, first=0.34, rail=1.05)
    third = m.plan(-18.0, 14.5, 4.8, 9.0, 2.3, 0.96)
    _tier(m, third, 10.95, 13.85, (1.0, 7.5, 1.2), 0.30, pitch=2.6, lean=(2.6, 0.8), wall=1.0, first=0.34, rail=1.05, glass=(0.34, 0.90))
    fourth = m.plan(-12.0, 7.5, 4.1, 7.5, 2.3, 0.95)
    _tier(m, fourth, 14.13, 16.85, (0.9, 6.5, 0.5), 0.28, pitch=2.4, lean=(2.8, 0.8), wall=0.95, first=0.32, rail=1.05, glass=(0.36, 0.90))
    m.solid((-3.0, 17.1, -14.6), (3.0, 17.65, -12.0), CREAM, rough=0.7)
    m.solid((-1.6, 17.1, -9.6), (1.6, 17.62, -6.4), (0.30, 0.62, 0.68), rough=0.05)
    for x in (-3.3, 3.3):
        for s, other in ((-0.12, 5.0), (0.12, -5.0)):
            m.skin(np.array([[(x + s, 17.05, -4.4), (x + s, 17.05, -1.4)], [(x + s, 19.75, -6.2), (x + s, 19.75, -3.6)]]), WHITE, inside=(x + other, 18.0, -4.0), mirror=False)
    m.plate(m.plan(-9.0, 3.6, 3.8, 3.6, 2.6), 19.70, 0.28, WHITE, camber=0.10)
    m.lamp((-2.8, 19.66, -8.0), (2.8, 19.69, -7.8), 0.14)
    _aerials(m, 19.98, -3.2, 1.9)
    m.ball((2.2, 21.3, -6.4), 1.15)
    m.ball((-2.2, 21.3, -6.4), 1.15)
    # Helicopter deck on the bow: a circle, painted.
    y = 8.35
    m.plate(m.plan(24.8, 37.0, 5.1, 9.0, 2.0, 0.92), y - 0.35, 0.30, WHITE, floor=(0.35, 0.37, 0.40))
    inner = np.stack([3.6 * np.cos(np.linspace(-0.5 * np.pi, 0.5 * np.pi, 19)), np.full(19, y - 0.035), 30.2 + 3.6 * np.sin(np.linspace(-0.5 * np.pi, 0.5 * np.pi, 19))], 1)
    m.skin(np.stack([inner, (inner - (0.0, 0.0, 30.2)) * (0.93, 1.0, 0.93) + (0.0, 0.0, 30.2)]), WHITE, rough=0.5, inside=(0.0, -50.0, 30.0))
    for x0, x1, z0, z1 in ((-1.2, -0.8, 29.0, 31.4), (0.8, 1.2, 29.0, 31.4), (-0.8, 0.8, 30.0, 30.4)):
        m.solid((x0, y - 0.05, z0), (x1, y - 0.03, z1), WHITE, rough=0.5)
    for z, h in ((-38.5, base), (-30.5, 7.69), (-24.5, 10.97)):
        m.solid((-3.8, h, z - 1.4), (3.8, h + 0.55, z), CREAM, rough=0.7)
        m.solid((-1.8, h, z + 2.0), (1.8, h + 0.75, z + 5.0), TEAK, rough=0.4)
    m.solid((-6.0, 0.80, -48.0), (6.0, 1.05, -41.6), TEAK, rough=0.6)
    m.lamp((-5.0, 2.2, -41.55), (5.0, 2.3, -41.48), 0.05)
    m.panes(0.22, 0.70, 0.34, 0.48, 14, 0.35)
    m.panes(0.30, 0.66, 0.66, 0.76, 12, 0.35)
    m.panes(0.72, 0.84, 0.48, 0.58, 5, 0.5)
    m.rail(m.edge(0.2, 0.0, first=0.74, last=0.985), 0.4, 2.2, (), 0.035)
    for x, y0, y1, z in ((6.3, 5.2, 7.35, -34.0), (5.9, 7.7, 10.65, -29.5), (5.3, 11.0, 13.85, -23.0)):
        m.bar([(x, y0, z), (x - 0.15, y1, z - 0.1)], 0.13, both=True)
    m.fenders((0.10, 0.18, 0.26, 0.34, 0.42, 0.50, 0.58), 0.60, 2.8, NAVY)
    return m.done()


# ---- what belongs to them on the quay

def gangway():
    """From the stern to the quay behind it: one metre long towards -z, to be stretched."""
    m = Boat("gangway", 1.0, 0.6, 0.0, 0.0)
    m.solid((-0.26, 0.0, -1.0), (0.26, 0.06, 0.0), TEAK, rough=0.6)
    for x in (-0.28, 0.28):
        m.solid((x - 0.02, -0.03, -1.0), (x + 0.02, 0.09, 0.0), STEEL, rough=0.2, metal=1.0)
        m.bar([(x, 0.95, -0.95), (x, 0.95, -0.05)], 0.014)
        for z in (-0.95, -0.5, -0.05):
            m.bar([(x, 0.05, z), (x, 0.95, z)], 0.012)
    return m.done()


def rope():
    """A mooring line from its higher to its lower end: one metre down, one metre long towards -z, to be stretched."""
    m = Boat("rope", 1.0, 0.04, 0.0, 0.0)
    t = np.linspace(0.0, 1.0, 9)
    m.bar(np.stack([np.zeros(9), t * t - 2.0 * t, -t], 1), 0.016, ROPE, 0.85, 0.0, 5, caps=False)
    return m.done()


def buoy():
    m = Boat("buoy", 1.6, 1.6, 0.05, 0.05)
    m.tube([(0.0, -0.4, 0.0), (0.0, 0.0, 0.0), (0.0, 0.45, 0.0), (0.0, 0.62, 0.0)], np.array([0.6, 0.8, 0.8, 0.55]), WHITE, False, 0.4, 0.0, 20, "Boat")
    a = np.linspace(0.0, 2 * np.pi, 13)
    m.bar(np.stack([0.16 * np.cos(a), 0.80 + 0.16 * np.sin(a), np.zeros(13)], 1), 0.03, caps=False)
    return m.done()


DRAWINGS = (rib, pointu, launch, covered, cruiser, sloop, flybridge, sport, yacht, superyacht, giant)
SIZES = {"rib": (5.8, 2.4), "pointu": (5.6, 2.15), "launch": (6.6, 2.5), "covered": (6.8, 2.5), "cruiser": (9.6, 3.2), "sloop": (12.0, 3.9), "flybridge": (16.0, 4.7), "sport": (24.0, 5.8), "yacht": (33.0, 7.3), "superyacht": (54.0, 9.8), "giant": (90.0, 14.6)}


def build():
    return [draw() for draw in (*DRAWINGS, gangway, rope, buoy)]


def run(out=frame.IMPORT / "world/boats"):
    out.mkdir(parents=True, exist_ok=True)
    meshes = build()
    print(f"boats: {len(meshes)}, {sum(mesh.triangles for mesh in meshes) / 1e3:.0f} thousand triangles")
    return [glb.write(out / f"{mesh.name}.glb", [mesh]) for mesh in meshes]
