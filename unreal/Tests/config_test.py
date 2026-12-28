#!/usr/bin/env python3
"""Checks of the configuration that the engine itself only reports as a warning, or not at all.

    python3 unreal/Tests/config_test.py
"""
import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def sections(path):
    """{section: [(key, value)]} of an Unreal .ini, where a key may come back many times."""
    out, here = {}, None
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith(";"):
            continue
        if line.startswith("["):
            here = out.setdefault(line.strip("[]"), [])
        else:
            key, _, value = line.partition("=")
            here.append((key.lstrip("+-.!"), value))
    return out


def profiles():
    found = []
    for key, value in sections(ROOT / "Config/DefaultGame.ini")["/Script/Corniche.CornicheGraphicsSettings"]:
        if key != "Profiles":
            continue
        one = dict(re.findall(r'(\w+)=("[^"]*"|\((?:"[^"]*",?)*\)|[^,()]+)', value[1:-1]))
        for name in ("Variables", "Levels"):
            one[name] = re.findall(r'"([^"]*)"', one[name])
        found.append({k: v.strip('"') if isinstance(v, str) else v for k, v in one.items()})
    return found


class Profiles(unittest.TestCase):
    def setUp(self):
        self.all = profiles()

    def test_the_four_profiles_exist_and_the_default_is_one_of_them(self):
        names = [p["Id"] for p in self.all]
        self.assertEqual(names, ["Fluid144", "HighPerformance", "UltraRealtime", "UltraCinematic"])
        default = dict(sections(ROOT / "Config/DefaultGame.ini")["/Script/Corniche.CornicheGraphicsSettings"])["DefaultProfile"]
        self.assertIn(default, names)

    def test_the_game_starts_in_the_profile_that_aims_at_144(self):
        default = dict(sections(ROOT / "Config/DefaultGame.ini")["/Script/Corniche.CornicheGraphicsSettings"])["DefaultProfile"]
        one = next(p for p in self.all if p["Id"] == default)
        self.assertGreaterEqual(float(one["TargetFps"]), 144)
        self.assertEqual(one["bFollowScreen"], "False", "following a slower screen would hold the pace back")
        self.assertIn("sg.GlobalIlluminationQuality 0", one["Variables"], "Lumen lighting does not fit in 6.9 ms on the card aimed at")

    def test_every_entry_is_a_name_and_a_number(self):
        for p in self.all:
            for line in p["Variables"] + [part.strip() for level in p["Levels"] for part in level.split(",")]:
                self.assertRegex(line, r"^[A-Za-z][\w.]* -?\d+(\.\d+)?$", p["Id"])

    def test_going_from_one_profile_to_another_leaves_nothing_behind(self):
        sets = [{line.split()[0] for line in p["Variables"]} for p in self.all]
        self.assertTrue(all(s == sets[0] for s in sets), [s ^ sets[0] for s in sets])
        for p in self.all:
            names = [line.split()[0] for line in p["Variables"]]
            self.assertEqual(len(names), len(set(names)), p["Id"])

    def test_every_level_sets_the_same_variables(self):
        steps = [[part.split()[0] for part in level.split(",")] for p in self.all for level in p["Levels"]]
        self.assertTrue(all(s == steps[0] for s in steps))

    def test_levels_only_go_up(self):
        # More detail at each step: finer probes, more rays, smaller triangles, more texture memory.
        better = {"r.Lumen.ScreenProbeGather.DownsampleFactor": -1, "r.Lumen.Reflections.DownsampleFactor": -1, "r.Shadow.Virtual.ResolutionLodBiasDirectional": -1,
                  "r.Shadow.Virtual.SMRT.RayCountDirectional": 1, "r.Nanite.MaxPixelsPerEdge": -1, "r.VolumetricFog.GridPixelSize": -1, "r.Streaming.PoolSize": 1}
        for p in self.all:
            steps = [dict(part.split() for part in level.split(",")) for level in p["Levels"]]
            for low, high in zip(steps, steps[1:]):
                self.assertNotEqual(low, high, p["Id"])
                for name, sign in better.items():
                    self.assertGreaterEqual(sign * float(high[name]), sign * float(low[name]), f'{p["Id"]}: {name}')

    def test_limits_make_sense(self):
        for p in self.all:
            self.assertLessEqual(float(p["MinScale"]), float(p["MaxScale"]))
            self.assertGreaterEqual(float(p["MinScale"]), 45.0, "below this the picture falls apart")
            pools = [float(re.search(r"PoolSize (\d+)", level).group(1)) for level in p["Levels"]]
            if float(p["TargetFps"]) > 0:
                self.assertLessEqual(max(pools), 3000, "a card of 8 GB must keep room for everything else")


class Engine(unittest.TestCase):
    def setUp(self):
        self.ini = sections(ROOT / "Config/DefaultEngine.ini")

    def test_physics_runs_at_the_rate_the_core_was_tested_at(self):
        physics = dict(self.ini["/Script/Engine.PhysicsSettings"])
        self.assertEqual(physics["bTickPhysicsAsync"], "True")
        self.assertAlmostEqual(float(physics["AsyncFixedTimeStepSize"]), 1 / 120, places=6)

    def test_surfaces_are_those_of_the_core_in_the_same_order(self):
        header = (ROOT / "Source/CornicheCore/Public/Corniche/Surface.h").read_text(encoding="utf-8")
        kinds = [k.split("=")[0].strip() for k in re.search(r"enum class SurfaceKind[^{]*\{(.*?)\}", header, re.S).group(1).split(",")]
        kinds = [re.sub(r"//.*", "", k).strip() for k in kinds]
        kinds = [k for k in kinds if k and k != "Count"]
        named = [re.search(r'Type=SurfaceType(\d+),Name="(\w+)"', v).groups() for k, v in self.ini["/Script/Engine.PhysicsSettings"] if k == "PhysicalSurfaces"]
        self.assertEqual([(str(i), k) for i, k in enumerate(kinds)][1:], named)

    def test_renderer_has_what_the_materials_ask_for(self):
        asked = {output for one in json.loads((ROOT / "Shaders/Materials.json").read_text(encoding="utf-8"))["masters"].values() for output in one["outputs"]}
        renderer = dict(self.ini["/Script/Engine.RendererSettings"])
        self.assertIn("Under", asked)
        self.assertEqual(renderer["r.ClearCoatEnableSecondNormal"], "1")
        self.assertEqual(renderer["r.GBufferFormat"], "3")
        self.assertEqual(renderer["r.Substrate"], "False", "the shaders write to the older shading models")

    def test_nothing_private_is_versioned(self):
        for path in (ROOT / "Config").glob("*.ini"):
            self.assertNotIn("SecurityToken", path.read_text(encoding="utf-8"), path.name)

    def test_project_file_names_existing_modules(self):
        project = json.loads((ROOT / "Corniche.uproject").read_text(encoding="utf-8"))
        for module in project["Modules"]:
            self.assertTrue((ROOT / "Source" / module["Name"] / f'{module["Name"]}.Build.cs').exists(), module["Name"])


if __name__ == "__main__":
    unittest.main()
