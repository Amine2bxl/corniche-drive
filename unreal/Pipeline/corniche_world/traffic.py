"""The other cars on the road: the three models of the web version, turned into the axes of our cars. The game places them (Source/Corniche/Private/CornicheTraffic.cpp).

Alpha of the points says what a surface is, in steps of 40: 0 a part with a colour of its own, 1 lacquer that takes the paint of the car, 2 glass, 3 head lamp, 4 tail lamp. UV1 = roughness, metal.
"""
import numpy as np

from . import frame, glb, packed

SOURCE = frame.REPOSITORY / "assets/models/props.glb"
KINDS = ("range", "etron", "jaguar")            # the order of corniche::Traffic
STEP, PLAIN, LACQUER, GLASS, HEAD, TAIL = 40, 0, 1, 2, 3, 4


def kind_of(mesh):
    return np.floor(mesh.colours[:, 3] / STEP + 0.5).astype(int)


def build():
    out = []
    for mesh in packed.read(SOURCE, KINDS):
        # There a car looks to the south, here along x; its right-hand side is z.
        points, normals = (np.stack([v[:, 2], v[:, 1], -v[:, 0]], 1) for v in (mesh.positions, mesh.normals))
        kind = kind_of(mesh)
        # White glass at the back belongs to the reversing lamps, and nobody reverses.
        kind[(kind == HEAD) & (points[:, 0] < 0.0)] = PLAIN
        # The e-tron has dark red covers over its tail lamps. Nothing shines through a surface here: the covers shine.
        kind[(mesh.colours == (1, 0, 0, 0)).all(1) & (points[:, 0] < -1.5)] = TAIL
        colours = np.zeros((len(points), 4), np.uint8)
        # The web version keeps light itself in its bytes, our materials those of a picture.
        colours[:, :3] = np.round(255.0 * (mesh.colours[:, :3] / 255.0) ** (1.0 / 2.2))
        colours[:, 3] = STEP * kind
        # Flat coordinates in metres: the engine wants some to work out tangents, the material needs none.
        out.append(glb.Mesh(f"SM_{mesh.name.capitalize()}", points, normals, [points[:, [0, 1]], mesh.uvs[0]], {"Traffic": mesh.parts["Mesh"]}, colours))
    return out


def run():
    folder = frame.IMPORT / "world/traffic"
    folder.mkdir(parents=True, exist_ok=True)
    made = []
    for mesh in build():
        made.append(folder / f"{mesh.name}.glb")
        glb.write(made[-1], [mesh])
        print(f"traffic: {mesh.name}, {mesh.triangles} triangles")
    return made
