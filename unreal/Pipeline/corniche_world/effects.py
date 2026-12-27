"""The shapes that the effects of driving are drawn with: one rectangle for each kind of thing that hangs in the air or lies on the road, and a box full of rain.

The game places, turns and stretches the rectangles every picture (Source/Corniche/Private/CornicheEffects.cpp); the drops are moved by their material (Shaders/Rain.hlsl).
"""
import numpy as np

from . import frame, glb

BOX, DROPS, CORNER = 15.0, 8000, 0.005          # metres, how many, half a side of a drop in the file: as in Rain.hlsl
SQUARE = np.array([(-1, -1), (-1, 1), (1, 1), (1, -1)], float)                 # turns so that the front looks up
FACES = np.array([(0, 1, 2), (0, 2, 3)])


def rectangle(slot):
    """Two metres by two, facing up: x becomes the long side, z the short one."""
    points = np.stack([SQUARE[:, 0], np.zeros(4), SQUARE[:, 1]], 1)
    return glb.Mesh(f"SM_{slot}", points, np.tile([0.0, 1.0, 0.0], (4, 1)), [0.5 + 0.5 * SQUARE, np.zeros((4, 2))], {slot: FACES}, np.full((4, 4), 255, np.uint8))


def rain():
    """Every drop knows its corner (UV0) and two numbers of its own (UV1): from how much rain on it falls, and how pale it is."""
    chance = np.random.default_rng(31)
    seats = np.repeat(chance.uniform(-0.5 * BOX, 0.5 * BOX, (DROPS, 3)), 4, 0)
    corners = np.tile(SQUARE, (DROPS, 1))
    points = seats + CORNER * np.stack([corners[:, 0], np.zeros(len(corners)), corners[:, 1]], 1)
    faces = (FACES[None] + 4 * np.arange(DROPS)[:, None, None]).reshape(-1, 3)
    return glb.Mesh("SM_Rain", points, np.tile([0.0, 1.0, 0.0], (len(points), 1)), [0.5 + 0.5 * corners, np.repeat(chance.random((DROPS, 2)), 4, 0)], {"Rain": faces}, np.full((len(points), 4), 255, np.uint8))


def run():
    folder = frame.IMPORT / "world/effects"
    folder.mkdir(parents=True, exist_ok=True)
    made = []
    for mesh in (rectangle("Puff"), rectangle("Mark"), rectangle("Glow"), rain()):
        made.append(folder / f"{mesh.name}.glb")
        glb.write(made[-1], [mesh])
    print(f"effects: {len(made)} shapes, {DROPS} drops")
    return made
