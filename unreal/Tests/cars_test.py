"""Checks on the car pipeline that need neither Blender nor Unreal: python Tests/cars_test.py. Those on the generated meshes run when Import/cars is there."""
import json
import pathlib
import re
import sys
import unittest

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche_cars import shape, table  # noqa: E402
from corniche_world import glb  # noqa: E402

CARS = UNREAL / "Import/cars"
MATERIALS = json.loads((UNREAL / "Shaders/Materials.json").read_text(encoding="utf-8"))


def ball(rings=8):
    """A coarse sphere with exact normals."""
    down, round_ = np.meshgrid(np.linspace(0, np.pi, rings + 1), np.arange(2 * rings) * np.pi / rings, indexing="ij")
    points = np.stack([np.sin(down) * np.cos(round_), np.cos(down), np.sin(down) * np.sin(round_)], -1).reshape(-1, 3)
    at = lambda i, j: i * 2 * rings + j % (2 * rings)
    faces = [face for i in range(rings) for j in range(2 * rings) for face in ((at(i, j), at(i + 1, j + 1), at(i + 1, j)), (at(i, j), at(i, j + 1), at(i + 1, j + 1)))]
    return shape.cleaned(shape.Shape(points, points.copy(), np.array(faces)))


def open_edges(one):
    """How many edges of a mesh have no neighbour that runs the other way."""
    where = shape.places(one.points)[one.faces]
    edges = np.concatenate([where[:, [0, 1]], where[:, [1, 2]], where[:, [2, 0]]]).astype(np.int64)
    base = int(edges.max()) + 1
    there, back = np.sort(edges[:, 0] * base + edges[:, 1]), np.sort(edges[:, 1] * base + edges[:, 0])
    return len(np.setdiff1d(there, back)) + len(np.setdiff1d(back, there))


class Shapes(unittest.TestCase):
    def test_a_sphere_becomes_round_and_stays_closed(self):
        coarse = ball()
        fine = shape.refined(coarse, sag=0.0005)
        self.assertEqual(open_edges(coarse), 0)
        self.assertEqual(open_edges(fine), 0)
        away = lambda one: np.abs(np.linalg.norm(one.points[one.faces].mean(1), axis=1) - 1).max()
        self.assertGreater(away(coarse), 0.02)
        self.assertLess(away(fine), 0.006)
        self.assertGreater((shape.crosses(fine.points, fine.faces) * fine.points[fine.faces[:, 0]]).sum(1).min(), 0)

    def test_creases_stay_where_they_are(self):
        box = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)], float)
        faces = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
        cube = shape.smoothed(box, faces)
        self.assertEqual(len(cube.points), 24)
        fine = shape.refined(cube, longest=0.3)
        self.assertEqual(open_edges(fine), 0)
        ends = fine.points[np.concatenate([fine.faces[:, [0, 1]], fine.faces[:, [1, 2]], fine.faces[:, [2, 0]]])]
        self.assertLess(np.linalg.norm(ends[:, 0] - ends[:, 1], axis=1).max(), 0.3)
        self.assertTrue(((np.abs(fine.points) < 1e-9) | (np.abs(fine.points - 1) < 1e-9)).any(1).all(), "a flat face has moved")

    def test_pieces(self):
        one, two = ball(), ball()
        both = shape.joined([one, two.placed(two.points + [3.0, 0.0, 0.0])])
        self.assertEqual(sorted(np.bincount(shape.pieces(both)).tolist()), [len(one.faces), len(two.faces)])


class Table(unittest.TestCase):
    def test_axles_stand_where_the_simulation_has_them(self):
        for car in table.cars().values():
            for axle, side in zip(car.axles, (1, -1)):
                hub = car.seated([0.0, axle.source[1], axle.source[2]])
                self.assertAlmostEqual(hub[0], side * car.wheelbase / 2, 9)
                self.assertAlmostEqual(hub[1], axle.hub, delta=0.015, msg=f"{car.name}: the wheels do not stand in the middle of the arches")
            ends = car.seated([[0.0, 0.0, (car.axles[0].source[2] + car.axles[1].source[2]) / 2 + way * car.length / 2 / car.scale] for way in (1, -1)])
            self.assertAlmostEqual(ends[0, 0] - ends[1, 0], car.length, 9)

    def test_every_part_has_a_material_of_the_table(self):
        slots = {slot for groups in (table.OUTSIDE, table.INSIDE) for group in groups.values() for slot in group.values()}
        slots |= {slot for one in (table.STEERING, table.PANES, table.COVERS, table.RIM, table.CALIPER) for slot in one.values()}
        for car in table.cars():
            for slot in slots | set(table.PALETTE):
                if (car, slot) == ("RS6", "CarEngine"):
                    continue                    # its engine stays under the bonnet
                material, colour, rough, metal = table.dress(car, slot)
                self.assertIn(material, MATERIALS["slots"], f"{car}: {slot}")
                self.assertTrue(all(0 <= one <= 255 for one in colour) and 0 <= rough <= 1 and (0 <= metal <= 1 or metal in range(2, 10)), f"{car}: {slot}")

    def test_cameras_of_the_simulation_sit_in_the_cars(self):
        source = (UNREAL / "Source/CornicheCore/Private/Camera.cpp").read_text(encoding="utf-8")
        for name, car in table.cars().items():
            body = source[source.index(f"make{name}Cameras"):]
            for ours, theirs in (("eye", car.eye), ("gaze", car.gaze), ("hood", car.bonnet)):
                x, y, z = (float(one) for one in re.search(rf"s\.{ours} = \{{([^}}]+)\}}", body).group(1).split(","))
                forward, up, right = car.seated(theirs)
                np.testing.assert_allclose((x, y, z), (forward, -right, up), atol=0.0011, err_msg=f"{name}: {ours}")


@unittest.skipUnless(all((CARS / f"{name}.json").exists() for name in table.cars()), "no cars here: python -m corniche_cars")
class Made(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.facts = {name: json.loads((CARS / f"{name}.json").read_text(encoding="utf-8")) for name in table.cars()}
        cls.meshes = {name: {one["role"]: glb.read(CARS / f"{one['mesh']}.glb")[0] for one in facts["meshes"]} for name, facts in cls.facts.items()}

    def test_all_parts_are_there(self):
        roles = {"shell", "cabin", "glass", "steering", "paddleleft", "paddleright", "wheelfront", "wheelrear", "caliper0", "caliper1", "caliper2", "caliper3"}
        for name, facts in self.facts.items():
            self.assertEqual({one["role"] for one in facts["meshes"]}, roles, name)
            for one in facts["meshes"]:
                self.assertTrue(set(one["slots"]) <= set(MATERIALS["slots"]), f"{one['mesh']}: {one['slots']}")
                self.assertLessEqual(len(one["slots"]), 10, one["mesh"])

    def test_sizes(self):
        for name, car in table.cars().items():
            shell = self.meshes[name]["shell"]
            paint, shell = shell.positions[np.unique(shell.parts[f"{name}_Paint"])], shell.positions
            low, high = shell.min(0), shell.max(0)
            self.assertAlmostEqual(high[0] - low[0], car.length, delta=0.01, msg=name)
            self.assertAlmostEqual(np.ptp(shell[shell[:, 1] < 0.75, 2]), car.width, delta=0.01, msg=f"{name}, without its mirrors")
            self.assertAlmostEqual(paint[:, 1].max(), car.height, delta=0.015, msg=name)
            self.assertGreater(low[1], 0.05, f"{name} touches the road")
            np.testing.assert_allclose(low[2], -high[2], atol=0.01, err_msg=f"{name} is not in the middle")
            for role, axle in zip(("wheelfront", "wheelrear"), car.axles):
                tyre = self.meshes[name][role].positions
                self.assertAlmostEqual(np.hypot(tyre[:, 0], tyre[:, 1]).max(), axle.radius, delta=0.002, msg=f"{name}: {role}")
                self.assertLess(np.ptp(tyre[:, 2]), axle.width + 0.035, f"{name}: {role}")

    def test_points_are_sound(self):
        for name, meshes in self.meshes.items():
            for role, mesh in meshes.items():
                what = f"{name}: {role}"
                self.assertTrue(np.isfinite(mesh.positions).all(), what)
                np.testing.assert_allclose(np.linalg.norm(mesh.normals, axis=1), 1.0, atol=0.01, err_msg=what)
                self.assertEqual(len(mesh.uvs), 2, what)
                kind = mesh.uvs[1][:, 1]
                self.assertTrue(((kind >= 0) & (kind <= 1) | np.isin(kind, range(2, 10))).all(), what)
                for faces in mesh.parts.values():
                    self.assertLess(faces.max(), len(mesh.positions), what)
                self.assertGreater(mesh.colours[:, 3].mean(), 40, f"{what}: hardly any light")

    def test_lamps_come_in_pairs_and_stand_at_the_ends(self):
        for name, facts in self.facts.items():
            for kind, places in facts["lamps"].items():
                self.assertEqual(len(places) % 2, 0, f"{name}: {kind}")
                for left, right in zip(places[::2], places[1::2]):
                    np.testing.assert_allclose(left, np.array(right) * [1, 1, -1], atol=0.02, err_msg=f"{name}: {kind}")
                    self.assertLess(left[2], 0, f"{name}: {kind}: the left one comes first")
            self.assertGreater(facts["lamps"]["front"][0][0], 1.5, name)
            self.assertLess(facts["lamps"]["rear"][0][0], -1.5, name)

    def test_the_eye_is_free_and_sees_the_road(self):
        for name, meshes in self.meshes.items():
            eye = np.array(self.facts[name]["eye"])
            for role in ("cabin", "steering", "glass", "shell"):
                place = next(one["place"] for one in self.facts[name]["meshes"] if one["role"] == role)
                near = np.linalg.norm(meshes[role].positions + place - eye, axis=1).min()
                self.assertGreater(near, 0.10, f"{name}: {role} is {near:.3f} m from the eye")


if __name__ == "__main__":
    unittest.main(verbosity=2)
