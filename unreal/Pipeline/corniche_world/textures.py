"""Fetches the textures listed in textures.json (Poly Haven, CC0), whose checksums are pinned."""
import concurrent.futures
import hashlib
import json
import pathlib
import urllib.request

from . import frame

LIST = json.loads(pathlib.Path(__file__).with_suffix(".json").read_text(encoding="utf-8"))["textures"]
FOLDER = frame.IMPORT / "textures"


def _fetch(job):
    path, file = job
    if path.exists() and path.stat().st_size == file["bytes"]:
        return 0
    request = urllib.request.Request(file["url"], headers={"User-Agent": "terrain-pipeline/1.0"})
    data = urllib.request.urlopen(request, timeout=120).read()
    if hashlib.md5(data).hexdigest() != file["md5"]:
        raise ValueError(f"{file['url']}: not the file that was chosen")
    partial = path.with_suffix(".part")
    partial.write_bytes(data)
    partial.replace(path)
    return len(data)


def run():
    FOLDER.mkdir(parents=True, exist_ok=True)
    jobs = [(FOLDER / f"T_{texture['name']}_{role}.jpg", file) for texture in LIST for role, file in texture["files"].items()]
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        fetched = sum(pool.map(_fetch, jobs))
    print(f"textures: {len(jobs)} files of {len(LIST)} materials, {fetched / 1e6:.0f} MB fetched")
    return [path for path, _ in jobs]
