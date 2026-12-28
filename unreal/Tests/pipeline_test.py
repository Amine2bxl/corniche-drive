"""Checks on the world pipeline that need neither network nor Unreal: python Tests/pipeline_test.py. Those on the generated meshes run when Import/world is there."""
import json
import pathlib
import re
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Content/Python"))
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche import shaders  # noqa: E402
from corniche_world import boats, canopy, far, frame, glb, heaven, ign, lamps, modules, packed, plants, relief, route, sea, sources, sweep, textures, traffic  # noqa: E402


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


class Boats(unittest.TestCase):
    def test_drawings(self):
        """Each boat has the size that it is stretched from, lies in the water up to its line, and rocks less than the engine allows for."""
        table = shaders.table()["farthest"]
        for mesh in boats.build():
            name = mesh.name[3:]
            self.assertLess(max(facing(mesh).values()), 1e-3, name)
            self.assertTrue(set(mesh.parts) <= {"Boat", "BoatLight"} and len(mesh.uvs) == 2 and mesh.colours is not None, name)
            self.assertTrue(np.isfinite(mesh.positions).all() and np.abs(np.linalg.norm(mesh.normals, axis=1) - 1).max() < 1e-3, name)
            self.assertLess(mesh.triangles, 26000, name)
            low, high = mesh.positions.min(0), mesh.positions.max(0)
            if name in boats.SIZES:
                length, beam = boats.SIZES[name]
                self.assertTrue(0.97 * length < high[2] - low[2] < 1.10 * length and 0.95 * beam < high[0] - low[0] < 1.16 * beam, f"{name}: {(high - low).round(2)}")
                self.assertTrue(-0.7 < low[1] < -0.2, name)
                self.assertLess(abs(high[0] + low[0]), 0.12, f"{name} is as wide on both sides")
            roll, rise = np.abs(mesh.uvs[0]).max(0)
            self.assertLess((roll * 1.45 * high[1] + rise) * 1.2 * 100.0, table["Afloat.hlsl"], name)


class Traffic(unittest.TestCase):
    def test_cars_of_the_web_version(self):
        """They come out of its packed file whole: with the size that the core knows, nose along x, wheels on the ground, lamps where they belong."""
        core = (UNREAL / "Source/CornicheCore/Private/Traffic.cpp").read_text(encoding="utf-8")
        shapes = [[float(v) for v in row.split(",")] for row in re.findall(r"\{([\d., ]+)\}", re.search(r"shapes\[kKinds\] = \{(.*)\};", core)[1])]
        cars = traffic.build()
        self.assertEqual(len(cars), len(shapes))
        for mesh, (half_length, half_width, height) in zip(cars, shapes):
            low, high = mesh.positions.min(0), mesh.positions.max(0)
            self.assertLess(np.abs(high - [half_length, height, half_width]).max(), 0.03, mesh.name)
            self.assertLess(np.abs(low - [-half_length, 0.0, -half_width]).max(), 0.03, mesh.name)
            self.assertLess(np.abs(np.linalg.norm(mesh.normals, axis=1) - 1).max(), 1e-6, mesh.name)
            self.assertLess(facing(mesh)["Traffic"], 0.02, mesh.name)
            kind = traffic.kind_of(mesh)
            self.assertEqual(set(kind), {traffic.PLAIN, traffic.LACQUER, traffic.GLASS, traffic.HEAD, traffic.TAIL}, mesh.name)
            faces = kind[mesh.parts["Traffic"]]
            self.assertTrue((faces.min(1) == faces.max(1)).all(), f"{mesh.name}: a triangle between two kinds of surface")
            self.assertGreater(mesh.positions[kind == traffic.HEAD, 0].min(), 0.0, mesh.name)
            self.assertLess(mesh.positions[kind == traffic.TAIL, 0].max(), -1.5, mesh.name)
            self.assertTrue(np.isfinite(mesh.uvs[1]).all() and mesh.uvs[1].min() >= 0.0 and mesh.uvs[1].max() <= 1.0, mesh.name)

    def test_a_packed_file_that_has_changed_is_refused(self):
        with self.assertRaises(ValueError):
            packed.attributes(b"\xa1" + bytes(64), 16, 4)
        with self.assertRaises(ValueError):
            packed.triangles(b"\xd1" + bytes(64), 3)


class Heaven(unittest.TestCase):
    def test_stars(self):
        """The shader finds each star again where the catalogue has it."""
        stars, picture = heaven.stars(), heaven.map_of_stars().astype(float) / 255.0
        self.assertEqual(stars.shape, (9096, 4))
        self.assertTrue((np.diff(stars[:, 2]) >= 0).all() and stars[0, 2] < -1.4)
        self.assertLess(np.abs(stars[0, :2] - [101.287, -16.716]).max(), 0.01, "Sirius")
        full = picture[..., 2] > 0
        self.assertGreater(full.sum(), 8500)
        row, column = np.nonzero(full)
        at = (np.stack([column, row], 1) + picture[full][:, :2]) / heaven.CELLS * 2.0 - 1.0
        up = 1.0 - np.abs(at).sum(1)
        at = np.where(up[:, None] < 0.0, (1.0 - np.abs(at[:, ::-1])) * np.where(at >= 0.0, 1.0, -1.0), at)
        found = np.concatenate([at, up[:, None]], 1)
        found /= np.linalg.norm(found, axis=1, keepdims=True)
        ra, dec = np.radians(stars[:, 0]), np.radians(stars[:, 1])
        bright = stars[:, 2] < 4.0
        true = np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], 1)[bright]
        nearest = (true @ found.T).max(1)
        self.assertLess(np.degrees(np.arccos(np.clip(np.sort(nearest)[len(nearest) // 50], -1, 1))), 0.06)

    def test_clouds_repeat_without_a_seam(self):
        """From the last slice to the first, and across the border of each: the steps there are as small as elsewhere."""
        picture, size, inner = heaven.volume().astype(float), heaven.TILE, heaven.TILE - 2
        slices = np.stack([picture[row * size:(row + 1) * size, column * size:(column + 1) * size] for row in range(heaven.TILES) for column in range(heaven.TILES)])
        body = slices[:, 1:-1, 1:-1]
        self.assertTrue(np.array_equal(slices[:, 0, 1:-1], body[:, -1]) and np.array_equal(slices[:, 1:-1, -1], body[:, :, 0]))
        self.assertTrue(np.array_equal(body[..., 1], np.roll(body[..., 0], -1, 0)) and np.array_equal(body[..., 3], np.roll(body[..., 2], -1, 0)))
        for channel in (0, 2):
            one = body[..., channel]
            self.assertAlmostEqual(one.mean(), 127.5, delta=1.0)
            for axis, last in ((0, len(body) - 1), (1, inner - 1), (2, inner - 1)):
                step = np.abs(np.diff(np.concatenate([one, one.take([0], axis)], axis), axis=axis)).mean(tuple(a for a in range(3) if a != axis))
                self.assertLess(step[last], 1.35 * np.median(step))

    def test_dome(self):
        mesh = heaven.dome()
        self.assertEqual(max(facing(mesh).values()), 0.0)
        self.assertLess(np.abs(np.linalg.norm(mesh.positions, axis=1) - heaven.RADIUS).max(), 1.0)
        self.assertLess(mesh.positions[:, 1].min(), -0.1 * heaven.RADIUS)


class Sea(unittest.TestCase):
    def test_waves(self):
        """The picture repeats, its slopes cancel out, and their squares say how rough the water is where they do."""
        slopes, squares, breaking = np.split(sea.waves().astype(float) / 255.0, [2, 3], -1)
        slopes = (slopes * 2.0 - 1.0) * sea.SLOPES
        self.assertLess(np.abs(slopes.mean((0, 1))).max(), 0.02)
        self.assertAlmostEqual((slopes ** 2).sum(-1).mean(), squares.mean() * sea.SQUARES, 1)
        self.assertGreater((slopes[..., 0] ** 2).mean(), 1.5 * (slopes[..., 1] ** 2).mean(), "waves run with the wind")
        self.assertAlmostEqual((breaking > 0.9).mean(), 0.1, 2)
        for axis in (0, 1):
            step = np.abs(np.diff(slopes, axis=axis)).mean()
            self.assertLess(np.abs(np.take(slopes, 0, axis) - np.take(slopes, -1, axis)).mean(), 1.3 * step, "a seam would show on every tile")

    def test_shader_and_pipeline_agree(self):
        text = shaders.text("Sea.hlsl") + shaders.text("Waves.hlsl")
        for value in (f"float2({frame.X1 - frame.X0:.1f}, {frame.Z1 - frame.Z0:.1f})", f"{far.CELLS * far.NEAR:.1f}", f"* {sea.SLOPES:.1f};", f"{sea.SQUARES:.1f} * Texel.b", f"{sea.WASH:.1f} * Shallow.a"):
            self.assertIn(value, text)
        self.assertTrue(np.allclose(shaders.resolved("M_Sea")["vectors"]["Deep"][:3], far.DEEP))
        self.assertIn(f"{far.EARTH / 1e3:.0f}", "6360", "the radius of the Sky Atmosphere of Unreal")

    def test_triangles_leave_no_holes(self):
        """Each side inside the square belongs to two triangles, whatever the ground looks like."""
        chance = np.random.default_rng(5)
        height = np.cumsum(np.cumsum(chance.normal(size=(65, 65)), 0), 1)
        faces = far.triangles(height, np.full(height.shape, 6.0), np.zeros(height.shape, bool))
        points = faces[..., 0] * 65 + faces[..., 1]
        sides = np.sort(np.concatenate([points[:, [0, 1]], points[:, [1, 2]], points[:, [2, 0]]]), 1)
        _, first, count = np.unique(sides, axis=0, return_index=True, return_counts=True)
        self.assertEqual(count.max(), 2)
        j, i = np.divmod(sides[first[count == 1]], 65)
        self.assertTrue(((j == 0).all(1) | (j == 64).all(1) | (i == 0).all(1) | (i == 64).all(1)).all())
        self.assertGreater(len(faces), 500)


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
        known = {path.stem.split("_", 1)[1] for folder in ("modules", "plants", "boats") for path in (frame.IMPORT / "world" / folder).glob("*.glb")}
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

    def test_water_everywhere_and_only_once(self):
        """The sheet covers every bit of water of the map, and goes on without a gap beyond its border."""
        from corniche_world import relief
        wet, covered = np.asarray(relief.water())[:-1, :-1], np.zeros(((frame.Z1 - frame.Z0) // sea.CELL, (frame.X1 - frame.X0) // sea.CELL), int)
        rim = set()
        for path in sorted((frame.IMPORT / "world/sea").glob("SM_Sea_*_*.glb")):
            mesh = glb.read(path)[0]
            points = (mesh.positions + mesh.place)[:, [0, 2]].astype(float)
            middle = points[mesh.parts[sea.MATERIAL]].mean(1)
            np.add.at(covered, (((middle[:, 1] - frame.Z0) // sea.CELL).astype(int), ((middle[:, 0] - frame.X0) // sea.CELL).astype(int)), 1)
            rim |= {(x, z) for x, z in points if abs(x) == frame.X1 or abs(z) == frame.Z1}
            self.assertLess(max(facing(mesh).values()), 1e-6, path.name)
        self.assertTrue(set(np.unique(covered)) <= {0, 2}, "two triangles for each cell")
        some = wet.reshape(covered.shape[0], sea.CELL, covered.shape[1], sea.CELL).any((1, 3))
        self.assertTrue((covered[some] == 2).all())
        beyond = glb.read(frame.IMPORT / "world/sea/SM_Sea_Horizon.glb")[0]
        points = beyond.positions.astype(float) + beyond.place
        there = {(x, z) for x, z in points[:, [0, 2]] if abs(x) <= frame.X1 and abs(z) <= frame.Z1}
        for x, z in rim:
            j, i = int(np.clip(z - frame.Z0, 0, wet.shape[0] - 1)), int(np.clip(x - frame.X0, 0, wet.shape[1] - 1))
            if wet[j, i]:
                self.assertIn((x, z), there)
        self.assertAlmostEqual(np.hypot(*points[:, [0, 2]].T).max(), sea.RIM, delta=1.0)
        self.assertAlmostEqual(points[:, 1].min(), -(sea.RIM - far.FLAT) ** 2 / (2 * far.EARTH), delta=1.0)

    def test_the_land_goes_on_beyond_the_map(self):
        """The hills beyond the border begin where those of the map end."""
        from corniche_world import relief, terrain
        mesh = glb.read(frame.IMPORT / "world/far/SM_Far_Near.glb")[0]
        points = mesh.positions.astype(float)
        on = ((np.abs(points[:, 0]) == frame.X1) & (np.abs(points[:, 2]) <= frame.Z1)) | ((np.abs(points[:, 2]) == frame.Z1) & (np.abs(points[:, 0]) <= frame.X1))
        some = points[on]
        step = relief.at(terrain.shaped()[0], some[:, 0], some[:, 2]) - some[:, 1]
        top = some[(step < 30.0) & (some[:, 1] > 2.0)]                                              # not the foot of the apron, 60 m further down, nor the bed of the sea
        self.assertGreater(len(top), 400)
        self.assertLess(np.abs(step[(step < 30.0) & (some[:, 1] > 2.0)]).max(), 0.05)
        self.assertGreater(points[:, 1].max(), 900.0)
        self.assertLess(mesh.triangles, 200000)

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
        self.assertGreater(green, 5000)

    def test_boats_lie_in_the_water(self):
        """No hull on a quay or on a pontoon, and no two in the same place."""
        from PIL import Image, ImageDraw
        from corniche_world import harbour, moorings, relief
        wet = np.array(relief.water())
        decks = Image.new("1", (wet.shape[1], wet.shape[0]), 0)
        for _, width, axis in moorings.PONTOONS:
            for corners in moorings.deck(width, axis):
                ImageDraw.Draw(decks).polygon([(x - frame.X0, z - frame.Z0) for x, z in corners], fill=1)
        free, hulls = wet & ~np.array(decks), []
        for name, (length, beam) in boats.SIZES.items():
            path = frame.IMPORT / f"world/instances/boats_{name}.bin"
            for row in np.fromfile(path, np.float32).reshape(-1, 14).astype(float):
                turn = 2.0 * np.arctan2(row[4], row[6])
                hulls.append((row[0], row[2], length * row[9], beam * row[7], np.array([np.sin(turn), np.cos(turn)])))
        self.assertGreater(len(hulls), 700)
        spots = np.array([harbour.outline(*hull, share=0.90).reshape(-1, 2) for hull in hulls])
        dry = ~free[np.round(spots[..., 1] - frame.Z0).astype(int), np.round(spots[..., 0] - frame.X0).astype(int)]
        self.assertLess(dry.mean(1).max(), 0.10)
        self.assertLess(dry.mean(), 0.002)
        middle, worst = np.array([hull[:2] for hull in hulls]), 0.0
        for k, (x, z, length, width, way) in enumerate(hulls):
            near = [n for n in np.where(np.hypot(*(middle - (x, z)).T) < 70.0)[0] if n != k]
            d = spots[near] - (x, z)
            s, t = d @ way, d @ np.array([-way[1], way[0]])
            inside = (np.abs(s) < 0.45 * length) & (np.abs(t) < 0.43 * width * np.where(s > 0, 1.0 - np.minimum(2.0 * s / length, 1.0) ** 2 * 0.85, 1.0))
            worst = max(worst, inside.mean(1).max(initial=0.0))
        self.assertLess(worst, 0.2, "share of one hull inside another")

    def test_quays_stand_above_the_ground(self):
        """Stones and paving along the water hide the edge of the terrain: they are higher than it everywhere, and end behind the edge by less than a step."""
        from corniche_world import relief, terrain
        ground, gaps, ends = terrain.shaped()[0], [], []
        for path in sorted((frame.IMPORT / "world/harbour").glob("SM_Harbour_Quay_*.glb")):
            mesh = glb.read(path)[0]
            self.assertLess(mesh.positions[:, 1].min(), -1.0, path.name)
            self.assertLess(max(facing(mesh).values()), 0.01, path.name)
            for part in ("Coping", "Concrete"):
                some = np.unique(mesh.parts[part])
                some = some[mesh.normals[some][:, 1] > 0.9]
                top = mesh.positions[some].astype(float) + mesh.place
                self.assertTrue((top[:, 1] > 0.3).all() and (top[:, 1] < 5.0).all(), path.name)
                gaps.append(top[:, 1] - relief.at(ground, top[:, 0], top[:, 2]))
            ends.append(gaps[-1][mesh.uvs[0][some, 1] > 1.5])                                      # metres across the paving
        gaps, ends = np.concatenate(gaps), np.concatenate(ends)
        self.assertGreater(len(gaps), 2000)
        self.assertGreater(np.mean(gaps > -0.01), 0.99)
        self.assertLess(np.median(ends), 0.15)


class Lamps(unittest.TestCase):
    """The lamps of the streets: the shaders, the core and the pipeline must speak of the same ones."""

    def test_all_sides_agree(self):
        street = shaders.text("Street.hlsl")
        rows = lambda name: [[float(v) for v in one.split(",")] for one in re.findall(r"float[24]\(([^()]*)\)", re.search(rf"{name}\[4\] = \{{(.*?)\}};", street).group(1))]
        for one, strength, shine, use in zip(lamps.KINDS.values(), rows("Strength"), rows("Shine"), rows("Use"), strict=True):
            self.assertEqual(strength, [one.candelas, one.side, one.outer, one.inner])
            self.assertEqual(shine, [*one.colour, one.reach])
            self.assertEqual(use, [float(one.real), float(one.always)])
        self.assertIn(f"Cell.x >= {lamps.COLUMNS} || Cell.y >= {lamps.ROWS}", street)
        # A lamp is shared between a light of the engine and the pass: both sides must cut it at the same place.
        fade = "0.72, 1.0"
        self.assertIn(f"smoothstep({fade}, length(L.Place - Eye) / max(Reach, 0.01))", street)
        self.assertIn(f"smoothStep({fade}, distance / std::max(reach, 0.01))", (UNREAL / "Source/CornicheCore/Public/Corniche/LampPool.h").read_text(encoding="utf-8"))
        wide = "max(0.22, 1.6 * Signals.x * Away)"
        self.assertTrue(wide in shaders.text("Halo.hlsl") and wide in shaders.text("Spread.hlsl"))

    @unittest.skipUnless((lamps.FOLDER / "lamps.bin").exists(), "the world has not been generated")
    def test_every_place_knows_its_lamps(self):
        rows = np.fromfile(lamps.FOLDER / "lamps.bin", "<f4").reshape(-1, 11)
        picture = np.array(Image.open(lamps.FOLDER / "T_Lamps.png")).astype(int)
        self.assertEqual(picture.shape[1:], (lamps.COLUMNS, 4))
        words = picture[lamps.ROWS:].reshape(-1, 4)
        chance = np.random.default_rng(5)
        for x, _, z in rows[chance.integers(0, len(rows), 300), :3] + chance.normal(0.0, 12.0, (300, 3)):
            i, j = int((x - frame.X0) // lamps.CELL), int((z - frame.Z0) // lamps.CELL)
            if not (0 <= i < lamps.COLUMNS and 0 <= j < lamps.ROWS):
                continue
            count, high, middle, low = picture[j, i]
            start = high * 65536 + middle * 256 + low
            a, b = words[2 * start:2 * (start + count):2], words[2 * start + 1:2 * (start + count):2]
            corner = np.array([frame.X0 + (i + 0.5) * lamps.CELL, frame.Z0 + (j + 0.5) * lamps.CELL])
            found = np.stack([corner[0] + (a[:, 0] + (a[:, 1] & 15) * 256 - 2048) / 32.0, (b[:, 0] * 256 + b[:, 1]) * 0.01 - 10.0, corner[1] + (a[:, 2] + (a[:, 1] >> 4) * 256 - 2048) / 32.0], 1)
            wanted = rows[np.hypot(rows[:, 0] - x, rows[:, 2] - z) < rows[:, 9]]
            for one in wanted:
                k = np.abs(found - one[:3]).max(1).argmin()
                self.assertLess(np.abs(found[k] - one[:3]).max(), 0.02)
                self.assertEqual(list(lamps.KINDS.values())[a[k, 3]].candelas, one[3])

    @unittest.skipUnless((lamps.FOLDER / "lamps.bin").exists(), "the world has not been generated")
    def test_masts_stand_beside_the_streets(self):
        from scipy import ndimage
        # The face of a quay is built 0.8 m outside the edge that was measured, and lamps stand on its coping: one metre of tolerance.
        built, wet, near = canopy.built(), ndimage.binary_erosion(np.asarray(relief.water()), np.ones((3, 3), bool)), canopy.from_road()
        for name in ("town_lamp", "town_lantern", "quay_lamp"):
            rows = np.fromfile(frame.IMPORT / f"world/instances/{name}.bin", "<f4").reshape(-1, 14)
            self.assertGreater(len(rows), 100)
            i, j = np.round(rows[:, 0] - frame.X0).astype(int), np.round(rows[:, 2] - frame.Z0).astype(int)
            self.assertFalse(built[j, i].any(), f"{name}: a mast in a house")
            self.assertFalse(wet[j, i].any(), f"{name}: a mast in the sea")
            self.assertGreater(near[j, i].min(), 7.5, f"{name}: a mast on the road")
        rows = np.fromfile(lamps.FOLDER / "lamps.bin", "<f4").reshape(-1, 11)
        self.assertEqual(len(glb.read(lamps.FOLDER / "SM_Lights.glb")[0].positions), 4 * (rows[:, 10] != 3.0).sum())
        columns = glb.read(lamps.FOLDER / "SM_Glitter.glb")[0]
        self.assertTrue((columns.positions[:, 1] + columns.place[1] > 0.3).all())
        self.assertTrue((columns.colours[:, :2].astype(int).sum(1) > 0).all(), "a lamp that no water mirrors")


if __name__ == "__main__":
    unittest.main()
