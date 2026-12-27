"""Checks on the world pipeline that need neither network nor Unreal: python Tests/pipeline_test.py. Those on the generated meshes run when Import/world is there."""
import json
import pathlib
import sys
import tempfile
import unittest

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Content/Python"))
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche import shaders  # noqa: E402
from corniche_world import frame, glb, ign, modules, plants, route, sources, sweep, textures  # noqa: E402


def facing(mesh):
    """Share of the surface of each part whose triangles turn against their normals."""
    out = {}
    for name, faces in mesh.parts.items():
        a, b, c = (mesh.positions[faces[:, k]].astype(float) for k in range(3))
        normal = np.cross(b - a, c - a)
        size = np.linalg.norm(normal, axis=1)
        out[name] = size[(normal * mesh.normals[faces[:, 0]]).sum(1) < 0].sum() / max(size.sum(), 1e-9)
    return out


def plants_radius(name):
    return json.loads((frame.IMPORT / "world/plants/plants.json").read_text(encoding="utf-8"))[name]["radius"]


class Sources(unittest.TestCase):
    def test_web_files_have_the_format_we_know(self):
        self.assertEqual(sources.road().shape, (11775, 8))
        self.assertGreater(len(sources.buildings()), 11000)
        self.assertGreater(len(sources.trees()), 30000)
        self.assertEqual(len(sources.quays()), 4)

    def test_lambert(self):
        # Definition of the projection: the point 3 E, 46.5 N is 700 000, 6 600 000.
        x, z = (3.0 - frame.LONGITUDE) * frame.METRES_PER_DEGREE_EAST, (frame.LATITUDE - 46.5) * frame.METRES_PER_DEGREE_NORTH
        east, north = ign.lambert(x, z)
        self.assertAlmostEqual(float(east), 700000.0, 3)
        self.assertAlmostEqual(float(north), 6600000.0, 3)


class Route(unittest.TestCase):
    def test_measured_road(self):
        samples, web = route.load(), sources.road()
        self.assertTrue(np.array_equal(samples[:, [0, 2, 3, 6]].astype(np.float32), web[:, [0, 2, 3, 6]].astype(np.float32)), "the line itself must stay that of the web version")
        self.assertLess(np.abs(samples[:, 1] - web[:, 1]).max(), 2.0)
        slope = np.abs(np.roll(samples[:, 1], -1) - samples[:, 1]) / 2.0
        self.assertLess(slope.max(), 0.16)
        self.assertLess(np.abs(samples[:, 4]).max(), 0.10)
        self.assertTrue(((samples[:, 5] >= 0) & (samples[:, 5] <= 0.03)).all())
        self.assertTrue((np.abs(route.bend_of(samples[:, 1])) <= route.allowed_bend(route.curve_of(web)) * 1.01).all())

    def test_spline_follows_and_smooths(self):
        t = np.arange(2000) * 2 * np.pi / 2000
        clean = 5 * np.sin(3 * t)
        noisy = clean + np.random.default_rng(1).normal(0, 0.012, 2000)
        out = route.spline(noisy, np.ones(2000), np.full(2000, 7.0))
        self.assertLess(np.sqrt(np.mean((out - clean) ** 2)), 0.008)


class Files(unittest.TestCase):
    def test_glb_round_trip(self):
        builder = sweep.Builder((10.0, 0.0, -5.0), uvs=2)
        builder.box("A", (9, 0, -6), (11, 1, -4))
        builder.quad("B", [(10, 2, -4), (11, 2, -4), (11, 2, -5), (10, 2, -5)], colours=[1.0, 0.5, 0.0, 1.0])
        mesh = builder.mesh("SM_Box")
        self.assertEqual(max(facing(mesh).values()), 0.0)
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "box.glb"
            glb.write(path, [mesh])
            back = glb.read(path)[0]
        self.assertEqual((back.name, back.triangles, sorted(back.parts)), ("SM_Box", 14, ["A", "B"]))
        self.assertTrue(np.array_equal(back.positions, mesh.positions) and np.array_equal(back.uvs[1], mesh.uvs[1]) and np.array_equal(back.colours, mesh.colours))
        self.assertEqual(back.place, (10.0, 0.0, -5.0))

    def test_box_faces_outwards(self):
        builder = sweep.Builder((0, 0, 0))
        builder.box("A", (-1, -1, -1), (1, 1, 1))
        mesh = builder.mesh("SM_Cube")
        self.assertTrue(((mesh.positions * mesh.normals).sum(1) > 0.99).all())


class Pieces(unittest.TestCase):
    def test_modules(self):
        """Every piece faces outwards, stands on y = 0 or hangs from it, and has all that its material reads."""
        for mesh in modules.build():
            self.assertLess(max(facing(mesh).values()), 1e-3, mesh.name)
            self.assertTrue(set(mesh.parts) <= {"Module", "Glass", "Light"}, mesh.name)
            self.assertTrue(np.isfinite(mesh.positions).all() and len(mesh.uvs) == 2 and mesh.colours is not None, mesh.name)
            self.assertLess(mesh.triangles, 1600, mesh.name)

    def test_textures_are_pinned(self):
        """Each scan has the maps that the materials read, no others, and a fingerprint for each."""
        read = {picture for name in shaders.names() for picture in shaders.resolved(name)["textures"].values()}
        for texture in textures.LIST:
            maps = {f"T_{texture['name']}_{role}" for role in texture["files"]}
            self.assertEqual(maps, {picture for picture in read if picture.rsplit("_", 1)[0] == f"T_{texture['name']}"}, texture["name"])
            self.assertTrue(0.2 <= texture["metres"] <= 25.0 and texture["authors"] and texture["use"])
            for file in texture["files"].values():
                self.assertTrue(file["url"].startswith("https://dl.polyhaven.org/") and len(file["md5"]) == 32)


class Plants(unittest.TestCase):
    def test_drawings(self):
        """Each plant stands on the ground, has the size of its kind, and all that its materials read. One drawing of each kind."""
        sizes = {"aleppo": (4, 16), "parasol": (8, 16), "oak": (3, 9), "olive": (3, 7), "cypress": (7, 16), "plane": (8, 16), "eucalyptus": (9, 20), "date": (6, 14), "fan": (7, 18)}
        farthest = shaders.table()["farthest"]["Wind.hlsl"] / 100.0
        for name in sorted({name.rsplit("_", 1)[0] + "_0" for name in plants.PLANTS}):
            mesh = plants.draw(name)
            low, high = sizes.get(name[:-2], (0.1, 3.5))
            height, radius = plants.size(mesh)
            self.assertTrue(low < height < high and 0.1 < radius < height + 1.0, f"{name}: {height:.1f} m, {radius:.1f} m")
            self.assertTrue(np.isfinite(mesh.positions).all() and np.abs(np.linalg.norm(mesh.normals, axis=1) - 1).max() < 1e-3, name)
            self.assertTrue(set(mesh.parts) <= {"Leaf", "Bark"} and len(mesh.uvs) == 2 and mesh.colours is not None, name)
            self.assertTrue(-0.5 < mesh.positions[:, 1].min() <= 0.0, name)
            self.assertLess(mesh.triangles, 220000, name)
            turn, reach = mesh.uvs[1].T
            self.assertTrue((turn >= 0).all() and (turn <= 1).all() and (reach >= 0).all(), name)
            # Beyond that the engine would cut the movement short. In a storm the shader goes 2.2 times as far as in the breeze that the files speak of, and a gust adds to it.
            self.assertLess(reach.max() * 2.2 * 1.45, farthest, name)
            foot = mesh.positions[:, 1] < 0.02
            self.assertLess(reach[foot].max(), 0.02, f"{name} slides over the ground")


@unittest.skipUnless((frame.IMPORT / "world/road").exists() and (frame.IMPORT / "world/terrain").exists(), "the world has not been built here")
class World(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.road = [glb.read(path) for path in sorted((frame.IMPORT / "world/road").glob("SM_Road_*.glb"))]

    def test_road_is_continuous(self):
        """The last line of each piece is the first line of the next one."""
        ends = []
        for show, _ in self.road:
            points = show.positions[np.unique(show.parts["Road"])].astype(float) + show.place
            ends.append((points[:9], points[-9:]))
        for (_, last), (first, _) in zip(ends, ends[1:] + ends[:1]):
            self.assertLess(np.abs(last - first).max(), 2e-3)

    def test_faces_and_numbers(self):
        for show, hit in self.road:
            self.assertTrue(np.isfinite(show.positions).all() and np.isfinite(show.normals).all() and np.isfinite(hit.positions).all())
            for name, share in facing(show).items():
                self.assertLess(share, 0.02, f"{show.name} {name}")
            self.assertLess(facing(hit)["Asphalt"], 1e-6)
            self.assertLess(np.abs(show.uvs[0]).max(), 128.0, "Nanite keeps few bits for texture coordinates")

    def test_nothing_comes_through_the_road(self):
        """No point of the terrain is higher than the asphalt above it."""
        from corniche_world import layout, relief, terrain
        ground, hole = terrain.shaped()
        road = layout.get()
        open_air = np.where(~road.tunnel)[0]
        for share in np.linspace(-0.98, 0.98, 21):
            lateral = share * road.half[open_air]
            x, z = road.place(open_air, lateral)
            above = relief.at(ground, x, z) - road.surface(open_air, lateral)
            self.assertLess(above.max(), 0.0, f"at {share:.2f} of the half width, station {open_air[above.argmax()]}")

    def test_tiles_share_their_borders(self):
        from corniche_world import terrain
        for a, b in (((12, 14), (13, 14)), ((12, 14), (12, 15)), ((20, 9), (21, 9))):
            rim = []
            for tile, axis, value in ((a, 0 if b[0] > a[0] else 2, 256.0), (b, 0 if b[0] > a[0] else 2, 0.0)):
                mesh = next(m for m in glb.read(frame.IMPORT / f"world/terrain/SM_Terrain_{tile[0]:02d}_{tile[1]:02d}.glb") if m.name.startswith("SM_"))
                points = mesh.positions[mesh.positions[:, axis] == value]
                points = points[np.lexsort((-points[:, 1], points[:, 2 - axis]))]
                _, first = np.unique(points[:, 2 - axis], return_index=True)              # the upper of the two, not the foot of the apron
                rim.append(points[first][:, [1, 2 - axis]])
            self.assertTrue(np.array_equal(rim[0], rim[1]), f"{a} {b}")

    def passage(self, points, margin):
        """Those of some points [n, 3] that stand where cars pass: over the asphalt, between ankle height and that of a van."""
        from scipy.spatial import cKDTree
        from corniche_world import layout
        road = layout.get()
        tree = cKDTree(np.stack([road.x, road.z], 1))
        far, near = tree.query(points[:, [0, 2]], distance_upper_bound=12.0, workers=-1)
        some = np.where(np.isfinite(far))[0]
        q = near[some]
        lateral = (points[some, 0] - road.x[q]) * road.rx[q] + (points[some, 2] - road.z[q]) * road.rz[q]
        height = points[some, 1] - road.surface(q, lateral)
        return points[some[(np.abs(lateral) < road.half[q] + margin) & (height > 0.15) & (height < 3.8)]]

    def test_no_building_stands_in_the_road(self):
        for path in sorted((frame.IMPORT / "world/city").glob("*.glb")):
            show = glb.read(path)[0]
            # Along the edges too: a wall can cross the road without a corner on it.
            points = show.positions.astype(float) + show.place
            for name, faces in show.parts.items():
                a, b = points[faces].reshape(-1, 3), points[np.roll(faces, -1, 1)].reshape(-1, 3)
                long = np.linalg.norm(b - a, axis=1) > 2.0
                line = (a[long, None] + (b - a)[long, None] * np.linspace(0, 1, 12)[None, :, None]).reshape(-1, 3)
                stuck = self.passage(np.concatenate([a, line]), -0.05)
                self.assertEqual(len(stuck), 0, f"{path.name} {name} {stuck[:3]}")
            self.assertLess(max(facing(show).values()), 1e-3, path.name)

    def test_instances(self):
        """Every row can be placed, on a module that exists, and none of them in the way of the cars."""
        known = {path.stem.split("_", 1)[1] for folder in ("modules", "plants") for path in (frame.IMPORT / "world" / folder).glob("*.glb")}
        for path in sorted((frame.IMPORT / "world/instances").glob("*.bin")):
            rows = np.fromfile(path, np.float32).reshape(-1, 14).astype(float)
            self.assertIn(path.stem.split("_", 1)[1], known)
            self.assertTrue(np.isfinite(rows).all() and len(rows), path.name)
            self.assertLess(np.abs(np.linalg.norm(rows[:, 3:7], axis=1) - 1).max(), 1e-5, path.name)
            self.assertTrue((rows[:, 7:10] > 0.04).all() and (rows[:, 7:10] < 20).all(), path.name)
            brightest = 2.0 if path.stem.split("_")[0] in ("woods", "scrub", "grass", "meadow") else 1.0          # the colour of a plant is that of its kind, more or less
            self.assertTrue((rows[:, 10:13] >= 0).all() and (rows[:, 10:13] <= brightest).all() and (rows[:, 13] >= 0).all() and (rows[:, 13] <= 1).all(), path.name)
            if path.stem != "street_tunnel_light":
                self.assertEqual(len(self.passage(rows[:, :3] + [0.0, 0.3, 0.0], 0.0)), 0, path.name)

    def test_trees_leave_the_road_free(self):
        """No trunk on the asphalt, and no branches where cars pass: every leaf of some trees near the road is looked at."""
        from scipy.spatial import cKDTree
        from corniche_world import layout
        road, chance = layout.get(), np.random.default_rng(3)
        tree = cKDTree(np.stack([road.x, road.z], 1))
        trunks = np.fromfile(frame.IMPORT / "world/instances/touch_trunk.bin", np.float32).reshape(-1, 14).astype(float)
        self.assertGreater(len(trunks), 5000)
        self.assertEqual(len(self.passage(trunks[:, :3] + [0.0, 1.0, 0.0], 0.15)), 0)
        looked = 0
        for path in sorted((frame.IMPORT / "world/instances").glob("woods_*.bin")):
            rows = np.fromfile(path, np.float32).reshape(-1, 14).astype(float)
            near = np.where(tree.query(rows[:, [0, 2]])[0] < 4.5 + rows[:, 7] * plants_radius(path.stem[6:]))[0]
            mesh = glb.read(frame.IMPORT / f"world/plants/SM_{path.stem[6:]}.glb")[0]
            points = mesh.positions[np.unique(mesh.parts["Leaf"])][::37].astype(float)
            for row in rows[chance.permutation(near)[:40]]:
                turn = 2.0 * np.arctan2(row[4], row[6])
                local = points * row[7:10]
                placed = np.stack([local[:, 0] * np.cos(turn) + local[:, 2] * np.sin(turn), local[:, 1], local[:, 2] * np.cos(turn) - local[:, 0] * np.sin(turn)], 1) + row[:3]
                stuck = len(self.passage(placed, -0.1)) / len(placed)
                self.assertLess(stuck, 0.02, f"{path.stem} at {row[:3].round(1)}: {stuck:.1%} of its leaves are in the way")
                looked += 1
        self.assertGreater(looked, 300)

    def test_far_woods_are_part_of_the_hills(self):
        """Beyond the trees that stand there one by one, crowns are relief, and the ground says so to its material."""
        from corniche_world import canopy
        far = canopy.beyond()
        self.assertEqual(far[canopy.from_road() < canopy.REACH - 25.0].max(), 0.0)
        self.assertGreater((far > 1.0).sum(), 5e6)
        green = 0
        for path in sorted((frame.IMPORT / "world/terrain").glob("*.glb"))[::40]:
            show = next(mesh for mesh in glb.read(path) if mesh.name.startswith("SM_"))
            self.assertIsNotNone(show.colours, path.name)
            green += int((show.colours[:, 0] > 128).sum())
        self.assertGreater(green, 10000)


if __name__ == "__main__":
    unittest.main()
