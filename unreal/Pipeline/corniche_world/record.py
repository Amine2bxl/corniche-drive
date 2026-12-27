"""Which steps have to run again, and which files they have made.

A step is out of date when the fingerprint of all that decides its result has changed, or when something it made is gone. numpy is not needed here, nor anything else: Blender reads this too.
"""
import ast
import hashlib
import json
import pathlib

UNREAL = pathlib.Path(__file__).resolve().parents[2]
PATH = UNREAL / "Import/steps.json"


def family(name, here, found=None):
    """A module of the package in the folder `here`, and all those of the package that it leans on."""
    found = set() if found is None else found
    if name not in found:
        found.add(name)
        for node in ast.walk(ast.parse((here / f"{name}.py").read_text(encoding="utf-8"))):
            if isinstance(node, ast.ImportFrom) and node.level == 1:
                for other in [node.module] if node.module else [alias.name for alias in node.names]:
                    family(other, here, found)
    return found


def fingerprint(code, data=()):
    """Of files: those of `code` count the same with the line ends of Windows."""
    out = hashlib.sha256()
    for path in [*code, *data]:
        content = path.read_bytes()
        out.update(path.name.encode() + hashlib.sha256(content if path in data else content.replace(b"\r\n", b"\n")).digest())
    return out.hexdigest()


def _load():
    return json.loads(PATH.read_text(encoding="utf-8")) if PATH.exists() else {}


def _place(path):
    return pathlib.Path(path).relative_to(UNREAL).as_posix()


def fresh(name, mark):
    entry = _load().get(name)
    if not entry or entry["mark"] != mark:
        return False
    paths = {UNREAL / place: size for place, size in entry["files"].items()}
    return all(path.exists() and path.stat().st_size == size for path, size in paths.items())


def keep(name, paths, mark):
    """Notes what a step has just made, and removes what its earlier run had made and this one has not."""
    known = _load()
    files = {_place(path): pathlib.Path(path).stat().st_size for path in paths}
    for place in set(known.get(name, {"files": {}})["files"]) - set(files):
        (UNREAL / place).unlink(missing_ok=True)
    known[name] = {"mark": mark, "files": files}
    PATH.parent.mkdir(parents=True, exist_ok=True)
    partial = PATH.with_suffix(".part")
    partial.write_text(json.dumps(known, indent=1), encoding="utf-8")
    partial.replace(PATH)
