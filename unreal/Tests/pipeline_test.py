"""Checks on the world pipeline that need neither network nor Unreal: python Tests/pipeline_test.py. Those on the generated meshes run when Import/world is there."""
import pathlib
import sys
import tempfile
import unittest

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche_world import frame, glb, ign, route, sources, sweep  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
