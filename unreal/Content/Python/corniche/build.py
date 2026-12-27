"""Runs the steps of the import and writes what happened to Saved/Corniche/Build.json."""
import json
import time
import traceback

import unreal

from . import assets, cars, materials, textures, world

STEPS = {"textures": textures.build, "materials": materials.build, "meshes": world.build_meshes, "cars": cars.build, "level": world.build_level}


def main(words):
    """Names of steps, all of them by default; --force forgets what earlier runs have imported."""
    names = [word for word in words if not word.startswith("--")] or list(STEPS)
    unknown = [name for name in names if name not in STEPS]
    if unknown:
        raise SystemExit(f"unknown step: {', '.join(unknown)}. Steps: {', '.join(STEPS)}")
    memory, report, start = assets.Memory("--force" in words), {"engine": str(unreal.SystemLibrary.get_engine_version()), "seconds": {}, "error": None}, time.time()
    with unreal.ScopedSlowTask(len(names), "Corniche") as task:
        task.make_dialog(True)
        for name in names:
            task.enter_progress_frame(1, name)
            began = time.time()
            try:
                STEPS[name](memory, report)
            except Exception:
                report["error"] = f"{name}: {traceback.format_exc()}"
                unreal.log_error(f"Corniche: {report['error']}")
            report["seconds"][name] = round(time.time() - began, 1)
            unreal.log(f"Corniche: {name} took {report['seconds'][name]} s")
            if report["error"]:
                break
    memory.write()
    report["seconds"]["all"] = round(time.time() - start, 1)
    out = assets.PROJECT / "Saved/Corniche/Build.json"
    out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    unreal.log(f"Corniche: {'FAILED' if report['error'] else 'done'}, {out}")
    return report["error"] is None
