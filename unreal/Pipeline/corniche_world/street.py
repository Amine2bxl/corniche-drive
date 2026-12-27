"""What stands along the road: posts of guard rails, bars of balustrades, street lamps, lights of the tunnels. Instances of modules.py; a lamp also stops a car, with the trunk of woods.py."""
import numpy as np

from . import frame, layout
from .city import Instances
from .layout import BALUSTRADE, DROP, RAIL, TUBE, WALL

LAMPS = 28.0                 # metres between two lamps, on alternating sides


def _towards_road(road, side, station):
    return np.array([-side.sign * road.rx[station], -side.sign * road.rz[station]])


def run(out=frame.IMPORT / "world"):
    road, pieces, posts, chance = layout.get(), Instances(), Instances(), np.random.default_rng(7)
    metal, green = (0.62, 0.64, 0.66), (0.78, 0.80, 0.78)

    def put(module, side, station, lateral, height, colour=metal, scale=(1.0, 1.0, 1.0)):
        x, z = road.place(station, side.sign * lateral)
        pieces.add(module, (x, height, z), _towards_road(road, side, station), colour, chance, scale)

    for side in road.sides:
        drop = side.kind == DROP
        for q in np.where(drop & (side.guard == RAIL))[0][::1]:
            if q % 8 == 0:
                put("post", side, q, side.edge[q] + 0.075, side.level[q])
        for q in np.where(drop & (side.guard == BALUSTRADE))[0]:
            after = (q + 1) % road.count
            if q % 2 == 0 and drop[after]:
                # Between the two rails of the balustrade, following the slope step by step.
                put("bars", side, after, side.edge[after] + 0.13, side.level[after] + 0.11, green, (2.0 * road.step * (side.sign * road.curve[after] * side.edge[after] + 1.0), 1.0, 1.0))

    # Lamps: in towns, on the pavement or behind the parapet; lanterns where the street is narrow and old.
    every = int(round(LAMPS / road.step))
    old = (road.x > 1500) & ~road.circuit & (road.half < 4.3)
    for k, q in enumerate(range(0, road.count, every)):
        side = road.sides[k % 2]
        if road.tunnel[q] or road.town[q] < 0.55:
            continue
        lantern = bool(old[q])
        lateral = side.edge[q] - (0.30 if side.kind[q] in (WALL, DROP) or side.kerb[q] > 0.05 else -0.25)
        put("lantern" if lantern else "lamp", side, q, lateral, side.level[q], (1.0, 1.0, 1.0))
        x, z = road.place(q, side.sign * lateral)
        posts.add("trunk", (x, side.level[q], z), _towards_road(road, side, q), (1.0, 1.0, 1.0), chance, (0.09, 3.0, 0.09))

    # Tunnels: a line of lights on each side of the vault.
    for q in np.where(road.tunnel)[0]:
        if q % 16 == 0:
            for side in road.sides:
                x, z = road.place(q, side.sign * 2.1)
                pieces.add("tunnel_light", (x, road.y[q] + TUBE - 0.32, z), (road.rx[q], road.rz[q]), (1.0, 1.0, 1.0), chance)
    print(f"street: {pieces.count()} pieces: " + ", ".join(f"{name} {len(rows)}" for name, rows in sorted(pieces.rows.items())))
    return [*pieces.write(out / "instances", "street"), *posts.write(out / "instances", "posts")]
