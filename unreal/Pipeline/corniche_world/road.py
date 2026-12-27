"""Road, pavements, walls, parapets, guard rails and tunnels: one mesh for each piece of about 65 m, with a second one for collisions.

Texture coordinates are in metres: across from the centre line and along from the start of the piece, which holds a whole number of patterns of the centre line.
Vertex colours: red = built-up area, green = tunnel, blue = tightness of the bend (1 at 25 m of radius), alpha = racing circuit.
"""
import concurrent.futures

import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import frame, glb, layout, relief, terrain
from .layout import BALUSTRADE, DROP, OPEN, PARAPET, PIECE, RAIL, TUBE, TUNNEL, WALL
from .sweep import Builder

COLUMNS = 9
PARAPET_HEIGHT, PARAPET_WIDTH = 0.78, 0.34
COPING, OVERHANG = 0.12, 0.05
BEAM = ((0.0, 0.43), (0.05, 0.48), (0.05, 0.54), (0.0, 0.585), (0.05, 0.63), (0.05, 0.69), (0.0, 0.74))     # W profile of a steel guard rail
VAULT = ((0.0, 0.0), (0.0, 3.4), (0.5, 4.4), (1.7, 5.15))                                                   # half of the tunnel, inwards from its wall


class Piece:
    def __init__(self, number):
        road = layout.get()
        self.number, self.road = number, road
        self.q = np.arange(number * PIECE - 1, (number + 1) * PIECE + 2)                                    # one station more at each end
        self.w = self.q % road.count
        self.along = (np.arange(PIECE + 1) * (65.0 / PIECE))
        middle = self.w[len(self.w) // 2]
        self.origin = np.round([road.x[middle], road.y[middle], road.z[middle]])
        i = self.w[1:-1]
        self.colour = np.stack([road.town[i], road.tunnel[i].astype(float), np.minimum(np.abs(road.curve[i]) * 25.0, 1.0), road.circuit[i].astype(float)], 1)

    def points(self, lateral, height):
        """Lines at lateral distances and heights, each [stations + 2] or [stations + 2, points]."""
        road, w = self.road, self.w
        lateral, height = np.broadcast_arrays(np.asarray(lateral, float), np.asarray(height, float))
        x, z = road.x[w][:, None] + road.rx[w][:, None] * lateral, road.z[w][:, None] + road.rz[w][:, None] * lateral
        return np.stack([x, height, z], -1)

    def uv(self, across):
        """Across in metres, along in metres."""
        across = np.broadcast_to(np.asarray(across, float), (PIECE + 3, np.shape(across)[-1]))[1:-1]
        return np.stack([across, np.broadcast_to(self.along[:, None], across.shape)], -1)

    def upright(self, height):
        """Along, then up: for walls."""
        height = np.broadcast_to(np.asarray(height, float), (PIECE + 3, np.shape(height)[-1]))[1:-1]
        return np.stack([np.broadcast_to(self.along[:, None], height.shape), height], -1)


def _between(mask):
    """Intervals whose two ends both hold."""
    return mask[1:-2] & mask[2:-1]


def _ends(mask):
    """Stations of the piece where a stretch starts, and where one stops."""
    whole = mask[:-1] & mask[1:]
    return np.where(whole[1:] & ~whole[:-1])[0], np.where(whole[:-1] & ~whole[1:])[0]


def _cap(p, builder, material, mask, side, lateral, height):
    """Closes both ends of what has been pulled along the road: a flat face with the outline of the profile, drawn as in `sweep`."""
    points = p.points(side.sign * lateral, height)[1:-1]
    for stations, ahead in zip(_ends(mask), (-1.0, 1.0)):
        for i in stations:
            corners = points[i]
            normal = np.array([p.road.tx[p.w[i + 1]], 0.0, p.road.tz[p.w[i + 1]]]) * ahead
            faces = np.array([[0, k, k + 1] for k in range(1, len(corners) - 1)])
            if np.cross(corners[1] - corners[0], corners[2] - corners[0]) @ normal < 0:
                faces = faces[:, ::-1]
            builder.add(material, corners, np.repeat(normal[None], len(corners), 0), [np.stack([lateral[i + 1], height[i + 1] - height[i + 1, 0]], 1)], faces, p.colour[i])


def _column(*values):
    """Lines side by side: numbers or [stations] arrays into [stations, points]."""
    return np.stack(np.broadcast_arrays(*[np.asarray(v, float) for v in values]), -1)


def build(number):
    """The visible mesh and the collision mesh of one piece."""
    p = Piece(number)
    road, w = p.road, p.w
    show, hit = Builder(p.origin, uvs=2), Builder(p.origin)

    across = np.linspace(-1.0, 1.0, COLUMNS) * road.half[w][:, None]
    lines = p.points(across, road.surface(w[:, None], across))
    extra = np.stack([np.broadcast_to(road.half[w][1:-1, None], (PIECE + 1, COLUMNS)), np.zeros((PIECE + 1, COLUMNS))], -1)
    show.sweep("Road", lines, [p.uv(across), extra], smooth=True, colours=p.colour)
    hit.sweep("Asphalt", lines, [p.uv(across)], smooth=True)

    for side in road.sides:
        _border(p, side, show, hit)
        _wall(p, side, show, hit)
        _drop(p, side, show, hit)
        _tube(p, side, show, hit)
    name = f"{number:03d}"
    return show.mesh(f"SM_Road_{name}"), hit.mesh(f"COL_Road_{name}")


def _border(p, side, show, hit):
    """Kerb and pavement in town, shoulder in the country, and the verge that the car can drive on."""
    road, w, s, flip = p.road, p.w, side.sign, side.sign < 0
    half, edge, level, kerb = road.half[w], side.edge[w], side.level[w], side.kerb[w]
    foot = road.surface(w, s * half)
    margin = edge - half
    top = foot + kerb
    kerbed = kerb > 0.02
    lateral = _column(half, half + 0.012, half + 0.02, half + 0.16)
    height = _column(foot, top - 0.015, top, top)
    present = _between(kerbed)
    lines = p.points(s * lateral, height)
    show.sweep("Kerb", lines, [np.stack([p.uv(_column(0.0, 0.10, 0.12, 0.26))[..., 0], p.uv(_column(0.0, 0.1, 0.12, 0.26))[..., 1]], -1)], present, flip, colours=p.colour)
    hit.sweep("Kerb", p.points(s * _column(half, half + 0.05, half + 0.16), _column(foot, top, top)), [p.uv(_column(0.0, 0.1, 0.2))], present, flip)

    inner = np.where(kerbed, 0.16, 0.0)
    lateral = _column(half + inner, half + 0.5 * (inner + margin), edge)
    height = _column(np.where(kerbed, top, foot), 0.5 * (np.where(kerbed, top, foot) + level), level)
    lines = p.points(s * lateral, height)
    show.sweep("Pavement", lines, [p.uv(s * lateral)], None, flip, smooth=True, colours=p.colour)
    for present, material in ((_between(kerbed), "Paving"), (~_between(kerbed), "Gravel")):
        hit.sweep(material, lines, [p.uv(s * lateral)], present, flip, smooth=True)
    # Lip that goes into the ground where nothing stands on the edge.
    free = side.kind[w] == OPEN
    show.sweep("Pavement", p.points(s * _column(edge, edge + 0.12, edge + 0.3), _column(level, level - 0.03, level - 0.4)), [p.uv(s * _column(edge, edge + 0.12, edge + 0.3))], ~_between(~free), flip, smooth=True, colours=p.colour)

    # Ground beside the road, as the terrain step shaped it: gravel, then grass.
    ground, _ = terrain.shaped()
    reach = np.array([0.0, 0.6, 1.2, 2.0, 3.0, 4.5, 6.0])
    # Inside a hairpin there is no room for all of it.
    room = np.where(s * road.curve[w] > 1e-4, 0.85 / np.maximum(np.abs(road.curve[w]), 1e-4) - edge, 99.0)
    lateral = edge[:, None] + reach * np.clip(room / reach[-1], 0.05, 1.0)[:, None]
    x, z = road.place(w[:, None], s * lateral)
    height = relief.at(ground, x, z)
    height[:, 0] = level
    lines, present = p.points(s * lateral, height), ~_between(~free)
    hit.sweep("Gravel", lines[:, :4], [p.uv(lateral[:, :4])], present, flip, smooth=True)
    hit.sweep("Grass", lines[:, 3:], [p.uv(lateral[:, 3:])], present, flip, smooth=True)


def _wall(p, side, show, hit):
    """Retaining wall: a face that leans back, a coping stone, and the earth behind it."""
    w, s, flip = p.w, side.sign, side.sign < 0
    present = _between(side.kind[w] == WALL)
    if not present.any():
        return
    edge, level, tall = side.edge[w], side.level[w], np.maximum(side.wall[w], 0.2)
    lean = 0.07 * tall
    face = tall - COPING
    show.sweep("Wall", p.points(s * _column(edge - 0.02, edge + lean), _column(level - 0.3, level + face)), [p.upright(_column(-0.3, face))], present, flip, colours=p.colour)
    front, back, top = edge + lean - OVERHANG, edge + lean + 0.42, level + tall
    lateral, height = _column(edge + lean, front, front, front + 0.02, back, back), _column(level + face, level + face, top - 0.02, top, top, top - 0.3)
    show.sweep("Coping", p.points(s * lateral, height), [p.upright(_column(0.0, OVERHANG, OVERHANG + 0.1, OVERHANG + COPING, 0.6, 0.9))], present, flip, colours=p.colour)
    lateral = _column(back - 0.02, 0.5 * (back + edge + 1.7), edge + 1.7)
    show.sweep("Verge", p.points(s * lateral, _column(top - 0.05, top - 0.04, top - 0.25)), [p.uv(s * lateral)], present, flip, smooth=True, colours=p.colour)
    hit.sweep("Concrete", p.points(s * _column(edge - 0.02, edge + lean), _column(level - 0.3, level + tall)), [p.upright(_column(0.0, tall))], present, flip)
    _cap(p, show, "Wall", side.kind[w] == WALL, side, _column(edge - 0.02, front, back, back), _column(level - 0.3, top, top, level - 0.3))


def _drop(p, side, show, hit):
    """Where the ground falls away: something to hold the car, and the wall that carries the road."""
    w, s, flip = p.w, side.sign, side.sign < 0
    drop, guard = side.kind[w] == DROP, side.guard[w]
    present = _between(drop)
    if not present.any():
        return
    edge, level, foot = side.edge[w], side.level[w], side.foot[w]
    out = edge + PARAPET_WIDTH
    stone = present & _between(guard == PARAPET)
    show.sweep("Wall", p.points(s * _column(edge, edge + 0.01), _column(level - 0.05, level + PARAPET_HEIGHT - COPING)), [p.upright(_column(0.0, PARAPET_HEIGHT - COPING))], stone, flip, colours=p.colour)
    lateral = _column(edge + 0.01, edge - OVERHANG, edge - OVERHANG, edge - 0.03, out + 0.03, out + OVERHANG, out + OVERHANG, out)
    high = level + PARAPET_HEIGHT
    height = _column(high - COPING, high - COPING, high - 0.02, high, high, high - 0.02, high - COPING, high - COPING)
    show.sweep("Coping", p.points(s * lateral, height), [p.upright(_column(0.0, 0.05, 0.15, 0.17, 0.5, 0.52, 0.62, 0.67))], stone, flip, colours=p.colour)
    show.sweep("Wall", p.points(s * _column(out, out), _column(level + PARAPET_HEIGHT - COPING, level)), [p.upright(_column(PARAPET_HEIGHT - COPING, 0.0))], stone, flip, colours=p.colour)

    _cap(p, show, "Wall", drop & (guard == PARAPET), side, _column(edge - OVERHANG, edge - OVERHANG, out + OVERHANG, out + OVERHANG), _column(level - 0.05, high, high, level - 0.05))
    _cap(p, show, "Wall", drop, side, _column(edge - 0.3, out, out + 0.04 * np.abs(foot), edge - 0.3), _column(level, level, level + foot, level + foot))

    # Without a parapet the road ends with a concrete edge.
    plain = present & ~_between(guard == PARAPET)
    show.sweep("Concrete", p.points(s * _column(edge - 0.02, out, out), _column(level + 0.03, level + 0.03, level - 0.35)), [p.upright(_column(0.0, 0.36, 0.7))], plain, flip, colours=p.colour)
    # The wall under the road, leaning outwards like all of them on these hills.
    show.sweep("Wall", p.points(s * _column(out - 0.01, out + 0.04 * np.abs(foot)), _column(level + 0.02, level + foot)), [p.upright(_column(0.0, foot))], present, flip, colours=p.colour)

    rail = present & _between(guard == RAIL)
    lateral, height = np.array([edge - 0.02 - o for o, _ in BEAM]).T, np.array([level + h for _, h in BEAM]).T
    if rail.any():
        lines = p.points(s * lateral, height)
        show.sweep("Rail", lines, [p.upright(_column(*[0.06 * k for k in range(len(BEAM))]))], rail, flip, smooth=True, colours=p.colour)
        show.sweep("Rail", p.points(s * (lateral + 0.004), height), [p.upright(_column(*[0.06 * k for k in range(len(BEAM))]))], rail, not flip, smooth=True, colours=p.colour)
    town = present & _between(guard == BALUSTRADE)
    if town.any():
        a, b = edge + 0.10, edge + 0.16
        for low, tall in ((0.10, 0.04), (0.98, 0.05)):
            lateral = _column(a, a, b, b, a)
            height = level[:, None] + np.array([low, low + tall, low + tall, low, low])
            show.sweep("Railing", p.points(s * lateral, height), [p.upright(_column(0.0, 0.05, 0.1, 0.15, 0.2))], town, flip, colours=p.colour)

    # What a car leans on: one upright face, a little taller than the obstacle, so that nothing climbs over it.
    for mask, material in ((stone, "Concrete"), (rail | town, "Metal")):
        hit.sweep(material, p.points(s * _column(edge, edge, out), _column(level - 0.1, level + 1.1, level + 1.1)), [p.upright(_column(0.0, 1.2, 1.5))], mask, flip)


def _tube(p, side, show, hit):
    """Half of a tunnel, from its pavement to the top of the vault, and the shell that shows where it comes out of the hill."""
    w, s, flip = p.w, side.sign, side.sign < 0
    present = _between(side.kind[w] == TUNNEL)
    if not present.any():
        return
    edge, base = side.edge[w], p.road.y[w]
    lateral = _column(*[edge - i for i, _ in VAULT], 0.0)
    height = _column(side.level[w], *[base + h for _, h in VAULT[1:]], base + TUBE)
    run = np.concatenate([[0.0], np.cumsum([np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(VAULT, VAULT[1:])]), [8.6]])
    show.sweep("Tunnel", p.points(s * lateral, height), [p.upright(_column(*run))], present, flip, colours=p.colour)
    show.sweep("Concrete", p.points(s * _column(0.0, edge + 0.6, edge + 0.6), _column(base + TUBE + 0.6, base + TUBE + 0.4, base - 1.5)), [p.upright(_column(0.0, 5.0, 12.0))], present, flip, colours=p.colour)
    hit.sweep("Concrete", p.points(s * _column(edge, edge, 0.0), _column(base - 0.1, base + 3.4, base + TUBE)), [p.upright(_column(0.0, 3.4, 8.0))], present, flip)


def portals():
    """Stone front of each tunnel mouth, in one mesh each. It is as high and as wide as the hill that it holds back."""
    road, (ground, _), out = layout.get(), terrain.shaped(), []
    for first, last in terrain._runs(road.tunnel):
        for q, ahead in ((first, -1.0), (last, 1.0)):
            origin = np.array([road.x[q], road.y[q], road.z[q]])
            forward = np.array([road.tx[q], 0.0, road.tz[q]]) * ahead
            right = np.array([-forward[2], 0.0, forward[0]])
            up = np.array([0.0, 1.0, 0.0])
            wide = float(road.sides[0].edge[q]) + 0.02
            builder = Builder(origin)
            at = lambda u, v, d: origin + right * u + up * v + forward * d
            deep, frame_high = 0.9, TUBE + 1.0
            arch = [(-wide, -0.3)] + [(-wide + i, h) for i, h in VAULT[1:]] + [(0.0, TUBE)] + [(wide - i, h) for i, h in reversed(VAULT[1:])] + [(wide, -0.3)]
            for (a, b), (c, d) in zip(arch, arch[1:]):
                builder.quad("Coping", [at(a, b, deep), at(c, d, deep), at(c, d, -0.4), at(a, b, -0.4)], [[0, 0], [1, 0], [1, 1.3], [0, 1.3]])      # inside of the arch

            # Top of the front: over the ground just behind it, and never lower than the arch needs.
            u = np.unique(np.concatenate([np.arange(-wide - 9.0, wide + 9.01, 0.75), [-wide - 0.6, -wide, 0.0, wide, wide + 0.6], [a for a, _ in arch]]))
            behind = np.max([relief.at(ground, *(origin + np.outer(u, right) - forward * d)[:, [0, 2]].T) for d in (0.5, 1.5, 2.5)], 0) - origin[1]
            top = np.clip(gaussian_filter1d(behind, 1.5) + 0.6, 0.0, 10.0)
            held = np.abs(u) <= wide + 0.6 + 1e-6
            top[held] = np.maximum(top[held], frame_high)
            ends = [next((k for k in (range(len(u) // 2, -1, -1) if s < 0 else range(len(u) // 2, len(u))) if not held[k] and top[k] < 1.2), 0 if s < 0 else len(u) - 1) for s in (-1, 1)]
            vault = lambda x, inside: np.interp(x, [a for a, _ in arch[1:-1]], [h for _, h in arch[1:-1]]) if inside else -0.6
            for k in range(ends[0], ends[1]):
                (u0, u1), (t0, t1) = u[k:k + 2], top[k:k + 2]
                inside = abs(0.5 * (u0 + u1)) < wide
                b0, b1 = vault(u0, inside), vault(u1, inside)
                builder.quad("Wall", [at(u1, b1, deep), at(u0, b0, deep), at(u0, t0, deep), at(u1, t1, deep)], [[u1, b1], [u0, b0], [u0, t0], [u1, t1]])
                builder.quad("Coping", [at(u1, t1, deep + 0.06), at(u0, t0, deep + 0.06), at(u0, t0, -1.6), at(u1, t1, -1.6)], [[u1, 0], [u0, 0], [u0, 1.6], [u1, 1.6]])
            for k, face in ((ends[0], -1.0), (ends[1], 1.0)):
                corners = [at(u[k], -0.6, deep), at(u[k], -0.6, -1.6), at(u[k], top[k], -1.6), at(u[k], top[k], deep)]
                builder.quad("Wall", corners if np.cross(corners[1] - corners[0], corners[2] - corners[0]) @ right * face > 0 else corners[::-1], [[0, 0], [2.5, 0], [2.5, top[k]], [0, top[k]]])
            out.append(builder.mesh(f"SM_Portal_{len(out):02d}"))
    return out


def run(out=frame.IMPORT / "world/road", pieces=None):
    road = layout.get()
    terrain.shaped()

    def one(number):
        show, hit = build(number)
        return glb.write(out / f"{show.name}.glb", [show, hit]), show.triangles, hit.triangles

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        paths, *counts = zip(*pool.map(one, pieces or range(road.pieces)))
    counts, fronts = np.array(counts).T, portals()
    print(f"road: {len(counts)} pieces, {counts[:, 0].sum() / 1e6:.2f} million triangles to see and {counts[:, 1].sum() / 1e6:.2f} million to touch, {len(fronts)} tunnel mouths")
    return [*paths, *(glb.write(out / f"{mesh.name}.glb", [mesh]) for mesh in fronts)]
