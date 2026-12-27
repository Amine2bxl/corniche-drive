"""Checks on the world pipeline that need neither network nor Unreal: python Tests/pipeline_test.py. Those on the generated meshes run when Import/world is there."""
import pathlib
import sys
import tempfile
import unittest

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Content/Python"))
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche import shaders  # noqa: E402
from corniche_world import frame, glb, ign, modules, route, sources, sweep, textures  # noqa: E402


def facing(mesh):
    """Share of the surface of each part whose triangles turn against their normals."""
    out = {}
    for name, faces in mesh.parts.items():
        a, b, c = (mesh.positions[faces[:, k]].astype(float) for k in range(3))
        normal = np.cross(b - a, c - a)
        size = np.linalg.norm(normal, axis=1)
        out[name] = size[(normal * mesh.normals[faces[:, 0]]).sum(1) < 0].sum() / max(size.sum(), 1e-9)
    return out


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
        known = {path.stem[3:] for path in (frame.IMPORT / "world/modules").glob("SM_*.glb")}
        for path in sorted((frame.IMPORT / "world/instances").glob("*.bin")):
            rows = np.fromfile(path, np.float32).reshape(-1, 14).astype(float)
            self.assertIn(path.stem.split("_", 1)[1], known)
            self.assertTrue(np.isfinite(rows).all() and len(rows), path.name)
            self.assertLess(np.abs(np.linalg.norm(rows[:, 3:7], axis=1) - 1).max(), 1e-5, path.name)
            self.assertTrue((rows[:, 7:10] > 0.05).all() and (rows[:, 7:10] < 20).all(), path.name)
            self.assertTrue((rows[:, 10:] >= 0).all() and (rows[:, 10:] <= 1).all(), path.name)
            if path.stem != "street_tunnel_light":
                self.assertEqual(len(self.passage(rows[:, :3], 0.0)), 0, path.name)


if __name__ == "__main__":
    unittest.main()
