#!/usr/bin/env python3
"""The installer, run for real on a small project with a pretended engine: python Tests/setup_test.py. Needs neither network nor Unreal."""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

UNREAL = pathlib.Path(__file__).resolve().parents[1]

BUILD = """#!/bin/sh
echo "build $*" >> "$CALLS"
if [ -n "$BROKEN_CODE" ]; then echo "Car.cpp(12): error C2065: 'x': undeclared identifier"; echo "Result: Failed"; exit 6; fi
echo "[1/1] Compile Car.cpp"
"""
BLENDER = """#!/bin/sh
echo "blender $*" >> "$CALLS"
echo "10:32:15 | INFO: Draco mesh compression is available"
if [ -n "$BROKEN_CAR" ]; then echo "ValueError: the body has no wheels"; exit 1; fi
if [ -e "$MADE" ]; then echo "RS6: up to date"; else echo "RS6: 109 s"; touch "$MADE"; fi
"""
EDITOR = f"""#!{sys.executable}
import json, os, pathlib, sys
project = pathlib.Path(sys.argv[1]).parent
open(os.environ["CALLS"], "a").write("editor " + " ".join(sys.argv[2:]) + "\\n")
saved = project / "Saved/Corniche"
if "-CornicheQuit" in sys.argv:
    car = next(word.split("=")[1] for word in sys.argv if word.startswith("-CornicheCar="))
    times = dict.fromkeys(["average_fps", "low_1_percent_fps", "low_01_percent_fps", "median_ms", "p95_ms", "p99_ms", "gpu_median_ms", "game_median_ms", "hitches"], 60.0)
    (saved / f"Straight-{{car}}.json").write_text(json.dumps({{"run": "Straight", "car": car, "profile": "UltraRealtime", "frame_times": times}}))
    sys.exit(0)
if "-game" in sys.argv:
    log = project / "Saved/Logs/Corniche.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    trouble = os.environ.get("BROKEN_GAME")
    log.write_text("LogCorniche: Display: Car ready\\n" + ("LogWindows: Error: Assertion failed: Index < Num [File:C:/Users/somebody/Array.h]\\n[Callstack] Corniche.dll\\n" if trouble else ""))
    sys.exit(3 if trouble == "crash" else 0)
if os.environ.get("CRASH"):
    print("LogWindows: Error: Fatal error!")
    sys.exit(3)
error = "meshes: Traceback\\nRuntimeError: SM_Road_001 did not come out" if os.environ.get("BROKEN_IMPORT") else None
saved.mkdir(parents=True, exist_ok=True)
(saved / "Build.json").write_text(json.dumps({{"error": error, "seconds": {{"all": 60}}}}))
print("LogPython: Corniche: textures took 1 s")
if not error:
    (project / "Content/Generated/Maps").mkdir(parents=True, exist_ok=True)
    (project / "Content/Generated/Maps/Corniche.umap").write_text("map")
"""


@unittest.skipIf(os.name == "nt", "the pretended engine is made of shell scripts")
class Installer(unittest.TestCase):
    def setUp(self):
        self.home = pathlib.Path(tempfile.mkdtemp(prefix="two words "))
        self.addCleanup(shutil.rmtree, self.home)
        self.project, self.calls = self.home / "game/unreal", self.home / "calls.txt"
        for name in ("Pipeline/corniche_world", "Pipeline/corniche_cars", "Content/Python", "Shaders", "Source/CornicheEditor", "Data", "Config"):
            (self.project / name).mkdir(parents=True)
        shutil.copy(UNREAL / "Pipeline/setup.py", self.project / "Pipeline/setup.py")
        shutil.copy(UNREAL / "Corniche.uproject", self.project / "Corniche.uproject")
        (self.project / "Pipeline/requirements.txt").write_text("")
        (self.project / "Pipeline/corniche_world/__init__.py").write_text("")
        (self.project / "Pipeline/corniche_world/__main__.py").write_text(
            "import os, pathlib\nopen(os.environ['CALLS'], 'a').write('world\\n')\np = pathlib.Path('../Import/steps.json')\nprint('road: up to date' if p.exists() else 'road: 1 s')\np.write_text('{}')\n")
        (self.project / "Pipeline/corniche_cars/__init__.py").write_text("")
        (self.project / "Pipeline/corniche_cars/pictures.py").write_text("import os\nopen(os.environ['CALLS'], 'a').write('pictures\\n')\n")
        (self.project / "Shaders/Road.hlsl").write_text("return 1;")
        for version in ("4.5", "5.3", "5.10"):
            program = self.home / f"Program Files/Blender Foundation/Blender {version}/blender"
            program.parent.mkdir(parents=True)
            program.write_text(BLENDER.replace("blender $*", f"blender {version} $*"))
            program.chmod(0o755)
        self.engine = self.home / "Epic Games/UE_5.9"
        for place, text in (("Engine/Build/BatchFiles/Build.bat", BUILD), ("Engine/Binaries/Win64/UnrealEditor-Cmd.exe", EDITOR), ("Engine/Binaries/Win64/UnrealEditor.exe", EDITOR), ("Engine/Build/Build.version", '{"MajorVersion": 5, "MinorVersion": 9, "PatchVersion": 0}')):
            (self.engine / place).parent.mkdir(parents=True, exist_ok=True)
            (self.engine / place).write_text(text)
            (self.engine / place).chmod(0o755)
        launcher = self.home / "ProgramData/Epic/UnrealEngineLauncher"
        launcher.mkdir(parents=True)
        (launcher / "LauncherInstalled.dat").write_text(json.dumps({"InstallationList": [{"InstallLocation": "/nowhere", "AppName": "UE_5.8"}, {"InstallLocation": str(self.engine), "AppName": "UE_5.9"}]}), encoding="utf-8-sig")

    def run_it(self, *words, **variables):
        self.calls.write_text("")
        done = subprocess.run([sys.executable, str(self.project / "Pipeline/setup.py"), *words], capture_output=True, encoding="utf-8",
                              env={**os.environ, "ProgramData": str(self.home / "ProgramData"), "CALLS": str(self.calls), "PYTHONIOENCODING": "utf-8", "UE_ROOT": "", "HOME": str(self.home), "ProgramFiles": str(self.home / "Program Files"), "MADE": str(self.home / "made"), **variables})
        self.assertEqual(done.stderr, "")
        return done.returncode, done.stdout, [line.split()[0] for line in self.calls.read_text().splitlines()]

    def test_from_nothing_to_the_game_then_only_what_has_changed(self):
        code, text, calls = self.run_it()
        self.assertEqual((code, calls), (0, ["world", "pictures", "blender", "build", "editor"]), text)
        line = self.calls.read_text().splitlines()
        self.assertTrue(line[2].startswith("blender 5.10 --background --factory-startup --python-exit-code 1 --python ") and line[2].endswith("corniche_cars/__main__.py --"), line[2])
        self.assertIn("    RS6: 109 s", text)
        self.assertNotIn("Draco", text)
        self.assertIn(f"CornicheEditor Win64 Development -Project={self.project / 'Corniche.uproject'} -WaitMutex", line[3])
        self.assertIn("/Engine/Maps/Entry -ExecutePythonScript=build_world.py -unattended", line[4])
        settings = (self.project / "Config/UserEngine.ini").read_text()
        self.assertIn("[/Script/EngineSettings.GameMapsSettings]\nEditorStartupMap=/Game/Generated/Maps/Corniche\n", settings)

        code, text, calls = self.run_it()
        self.assertEqual((code, calls), (0, ["world", "pictures", "blender", "build"]), text)
        self.assertEqual(text.count("déjà"), 4, text)

        (self.project / "Shaders/Road.hlsl").write_text("return 2;")
        self.assertEqual(self.run_it()[2], ["world", "pictures", "blender", "build", "editor"])
        self.assertEqual(self.run_it("--force")[2], ["world", "pictures", "blender", "build", "editor"])
        self.assertIn("build_world.py --force", self.calls.read_text())

    def test_what_goes_wrong_is_shown_and_stops_everything(self):
        code, text, calls = self.run_it(BROKEN_CODE="1")
        self.assertEqual((code, calls), (1, ["world", "pictures", "blender", "build"]))
        self.assertIn("ne compile pas", text)
        self.assertIn("error C2065: 'x': undeclared identifier", text)
        # One file to send, with what broke, on which machine, and not whose machine it is.
        report = self.project / "Saved/Corniche/Rapport.txt"
        self.assertIn(str(report), text)
        told = report.read_text(encoding="utf-8")
        for words in ("étape compile", "error C2065: 'x': undeclared identifier", "Result: Failed", "Unreal : 5.9.0", "Go libres", "fin de "):
            self.assertIn(words, told)
        self.assertNotIn(str(self.home), told)
        code, text, _ = self.run_it(BROKEN_IMPORT="1")
        self.assertEqual(code, 1)
        self.assertIn("RuntimeError: SM_Road_001 did not come out", text)
        code, text, _ = self.run_it(CRASH="1")
        self.assertEqual(code, 1)
        self.assertRegex(text, r"sans finir \(code 3\)[^\0]*Fatal error!")
        self.assertEqual(self.run_it()[0], 0, "and once repaired it goes to the end")

    def test_cars_need_a_recent_blender_and_the_rest_does_not(self):
        code, text, calls = self.run_it(BROKEN_CAR="1")
        self.assertEqual((code, calls), (1, ["world", "pictures", "blender"]))
        self.assertIn("ValueError: the body has no wheels", text)
        for version in ("5.3", "5.10"):
            shutil.rmtree(self.home / f"Program Files/Blender Foundation/Blender {version}")
        nowhere = {"PATH": "/usr/bin:/bin"}
        code, text, calls = self.run_it(**nowhere)
        self.assertEqual((code, calls), (0, ["world", "pictures", "build", "editor"]), text)
        self.assertIn("À SAVOIR : Il manque Blender 5", text)
        self.assertIn("Tout est prêt", text)
        code, text, calls = self.run_it("cars", "--blender", str(self.home / "Program Files/Blender Foundation/Blender 4.5"), **nowhere)
        self.assertEqual((code, calls), (0, ["pictures", "blender"]), text)

    def test_the_game_starts_and_says_why_it_stopped(self):
        code, text, calls = self.run_it("play")
        self.assertEqual((code, calls), (1, []))
        self.assertIn("lancez d'abord Setup.bat", text)
        self.assertNotIn("Rapport.txt", text)
        self.assertEqual(self.run_it()[0], 0)
        code, text, calls = self.run_it("play", "-CornicheCar=rs6")
        self.assertEqual((code, calls), (0, ["editor"]), text)
        self.assertIn("/Game/Generated/Maps/Corniche -game -CornicheCar=rs6", self.calls.read_text())
        self.assertIn("Le jeu est fermé.", text)
        for trouble in ("crash", "assertion"):
            code, text, _ = self.run_it("play", BROKEN_GAME=trouble)
            self.assertEqual(code, 1)
            self.assertIn("Assertion failed: Index < Num", text)
            self.assertIn("[Callstack] Corniche.dll", (self.project / "Saved/Corniche/Rapport.txt").read_text(encoding="utf-8"))

    def test_a_file_of_the_user_is_left_alone(self):
        own = self.project / "Config/UserEngine.ini"
        own.write_text("[/Script/Engine.RendererSettings]\nr.Something=1\n")
        code, text, _ = self.run_it()
        self.assertEqual((code, own.read_text()), (0, "[/Script/Engine.RendererSettings]\nr.Something=1\n"))
        self.assertIn("il est à vous", text)

    def test_the_engine_is_looked_for_where_it_can_be(self):
        code, text, calls = self.run_it("compile", ProgramData=str(self.home / "empty"))
        self.assertEqual((code, calls), (1, []))
        self.assertIn("Unreal Engine 5.9 introuvable", text)
        self.assertEqual(self.run_it("compile", "--engine", str(self.engine), ProgramData=str(self.home / "empty"))[0], 0)
        self.assertEqual(self.run_it("compile", UE_ROOT=str(self.engine), ProgramData=str(self.home / "empty"))[0], 0)

    def test_measures_become_a_table(self):
        self.assertEqual(self.run_it()[0], 0)
        code, text, calls = self.run_it("measure")
        self.assertEqual((code, calls), (0, ["editor", "editor"]), text)
        rows = [line for line in (self.project / "Saved/Corniche/Measures.md").read_text(encoding="utf-8").splitlines()]
        self.assertEqual(len(rows), 4)
        self.assertEqual({row.count("|") for row in rows}, {11}, rows)
        self.assertRegex(rows[2] + rows[3], r"Straight, rs6, UltraRealtime \| 60\.0")


class Words(unittest.TestCase):
    def test_what_the_installer_says_matches_the_project(self):
        text = (UNREAL / "Pipeline/setup.py").read_text(encoding="utf-8")
        level = (UNREAL / "Content/Python/corniche/world.py").read_text(encoding="utf-8")
        self.assertIn('MAP = f"{assets.ROOT}/Maps/Corniche"', level)
        self.assertIn('MAP = "/Game/Generated/Maps/Corniche"', text)
        self.assertIn("/Config/User*.ini", (UNREAL / ".gitignore").read_text(encoding="utf-8"))
        run = (UNREAL / "Source/Corniche/Private/CornicheRun.cpp").read_text(encoding="utf-8")
        for key in re.findall(r'\("(\w+)", "[^"]+"\)', text.split("SHOWN = ")[1].split("\n\n")[0]):
            self.assertIn(f'TEXT("{key}")', run)


if __name__ == "__main__":
    unittest.main()
