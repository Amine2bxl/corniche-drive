"""What all steps need: where things are, assets made or found by path, and a memory of what has already been imported."""
import hashlib
import json
import pathlib

import unreal

PROJECT = pathlib.Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
IMPORT = PROJECT / "Import"
ROOT = "/Game/Generated"


def store():
    return unreal.get_editor_subsystem(unreal.EditorAssetSubsystem)


def load(path):
    """An asset that has to be there."""
    asset = store().load_asset(path)
    if not asset:
        raise RuntimeError(f"{path} is missing")
    return asset


def make(path, kind, factory):
    """The asset at a path, created if there is none."""
    if store().does_asset_exist(path):
        return load(path)
    folder, name = path.rsplit("/", 1)
    asset = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, kind, factory)
    if not asset:
        raise RuntimeError(f"{path} could not be created")
    return asset


def save(*assets):
    if not store().save_loaded_assets(list(assets), only_if_is_dirty=False):
        raise RuntimeError("could not save " + ", ".join(asset.get_name() for asset in assets[:5]))


def filled(kind, **values):
    """A new structure or object of the engine with some of its properties set, those that only the editor may touch included."""
    out = kind()
    for name, value in values.items():
        out.set_editor_property(name, value)
    return out


class Memory:
    """Which files have been imported, and what came out of them: only what has changed is built again."""

    def __init__(self, forget=False):
        self.path = PROJECT / "Saved/Corniche/Imported.json"
        self.known = {} if forget or not self.path.exists() else json.loads(self.path.read_text(encoding="utf-8"))

    @staticmethod
    def mark(path, with_what=""):
        return hashlib.sha1(pathlib.Path(path).read_bytes() + repr(with_what).encode()).hexdigest()

    def result(self, key, mark):
        """What an earlier run has made of this very content, or None."""
        entry = self.known.get(key)
        return entry["made"] if entry and entry["mark"] == mark and all(store().does_asset_exist(path) for path in entry["assets"]) else None

    def keep(self, key, mark, assets, made=True):
        self.known[key] = {"mark": mark, "assets": list(assets), "made": made}

    def write(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.known, indent=1), encoding="utf-8")


def batches(things, size):
    return [things[k:k + size] for k in range(0, len(things), size)]


def tidy():
    unreal.SystemLibrary.collect_garbage()
