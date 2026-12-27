"""Reads Shaders/Materials.json and puts together the code of each Custom node.

Plain Python: the editor scripts use it, and so do Tests/shader_test.py and Pipeline/corniche_preview, which run the same code without the engine.
"""
import functools
import json
import pathlib
import re

FOLDER = pathlib.Path(__file__).resolve().parents[3] / "Shaders"
WIDTH = {1: "float", 2: "float2", 3: "float3", 4: "float4"}


@functools.cache
def table():
    return json.loads((FOLDER / "Materials.json").read_text(encoding="utf-8"))


def text(name):
    """A shader file without its comments."""
    source = (FOLDER / name).read_text(encoding="utf-8")
    source = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    lines = [re.sub(r"//.*", "", line).rstrip() for line in source.splitlines()]
    return "\n".join(line for line in lines if line.strip()) + "\n"


def code(master):
    """All of the Custom node of a master material: helpers in a struct of its own, then the body. When the picture is drawn smaller than the screen, the engine asks for sharper textures by shorter derivatives."""
    steps = [name for name in table()["masters"][master]["inputs"] if name[-1] in "XY"]
    return ("struct FCorniche\n{\n" + text("Common.hlsl") + "};\nFCorniche C;\n" + "".join(f"{name} *= View.MaterialTextureDerivativeMultiply;\n" for name in steps)
            + text(table()["masters"][master]["code"]))


def parameters(master):
    """What the node takes: [(name, components)], textures last with None."""
    one, widths = table()["masters"][master], table()["inputs"]
    return ([(name, widths[name]) for name in one["inputs"]] + [(name, 1) for name in one.get("scalars", {})] + [(name, 3) for name in one.get("vectors", {})]
            + [(name, None) for name in one["textures"]])


def resolved(name):
    """A material by name, master or instance, with everything it inherits: {parent, scalars, vectors, textures}."""
    instance = table()["instances"].get(name)
    master = table()["masters"][instance["parent"] if instance else name]
    out = {"parent": instance["parent"] if instance else name, "scalars": dict(master.get("scalars", {})), "vectors": dict(master.get("vectors", {})), "textures": dict(master["textures"])}
    if instance:
        out["scalars"].update(instance.get("scalars", {}))
        out["vectors"].update(instance.get("vectors", {}))
        out["textures"].update(maps(instance.get("textures", {})))
    return out


def maps(textures):
    """The name of a scanned surface stands for its three maps."""
    return {f"{role}Map": f"{textures}_{role.lower()}" for role in ("Colour", "Normal", "Arm")} if isinstance(textures, str) else textures


def names():
    return [*table()["masters"], *table()["instances"]]
