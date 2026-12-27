"""Which steps have to run again, and which files they have made.

A step leans on the modules it imports, directly or not. It is out of date when one of them has changed, or the web files, or the route; or when something it made is gone.
"""
import ast
import hashlib
import json
import pathlib

from . import frame, route, sources

HERE = pathlib.Path(__file__).parent
PATH = frame.IMPORT / "steps.json"


def family(name, found=None):
    """A module of this package and all those it leans on."""
    found = set() if found is None else found
    if name not in found:
        found.add(name)
        for node in ast.walk(ast.parse((HERE / f"{name}.py").read_text(encoding="utf-8"))):
            if isinstance(node, ast.ImportFrom) and node.level == 1:
                for other in [node.module] if node.module else [alias.name for alias in node.names]:
                    family(other, found)
    return found


def mark(name):
    """Fingerprint of all that decides what a step makes."""
    modules, out = family(name), hashlib.sha256()
    code = [path for module in sorted(modules) for path in (HERE / f"{module}.py", HERE / f"{module}.json") if path.exists()]
    data = [sources.WORLD / file for file in sources.FILES] if "sources" in modules else []
    if "route" in modules and name != "route":
        data.append(route.PATH)
    for path in code + data:
        content = path.read_bytes()
        out.update(path.name.encode() + hashlib.sha256(content if path in data else content.replace(b"\r\n", b"\n")).digest())
    return out.hexdigest()


def _load():
    return json.loads(PATH.read_text(encoding="utf-8")) if PATH.exists() else {}


def _place(path):
    path = pathlib.Path(path)
    return path.relative_to(frame.UNREAL).as_posix()


def fresh(name):
    entry = _load().get(name)
    if not entry or entry["mark"] != mark(name):
        return False
    paths = {frame.UNREAL / place: size for place, size in entry["files"].items()}
    return all(path.exists() and path.stat().st_size == size for path, size in paths.items())


def keep(name, paths):
    """Notes what a step has just made, and removes what its earlier run had made and this one has not."""
    known = _load()
    files = {_place(path): pathlib.Path(path).stat().st_size for path in paths}
    for place in set(known.get(name, {"files": {}})["files"]) - set(files):
        (frame.UNREAL / place).unlink(missing_ok=True)
    known[name] = {"mark": mark(name), "files": files}
    PATH.parent.mkdir(parents=True, exist_ok=True)
    partial = PATH.with_suffix(".part")
    partial.write_text(json.dumps(known, indent=1), encoding="utf-8")
    partial.replace(PATH)
