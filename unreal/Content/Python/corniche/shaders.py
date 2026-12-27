"""Reads Shaders/Materials.json and puts together the code of each Custom node.

Plain Python: the editor scripts use it, and so do Tests/shader_test.py and Pipeline/corniche_preview, which run the same code without the engine.
"""
import functools
import json
import pathlib
import re

FOLDER = pathlib.Path(__file__).resolve().parents[3] / "Shaders"
WIDTH = {1: "float", 2: "float2", 3: "float3", 4: "float4"}
STEPS = ("UV0X", "UV0Y", "PositionX", "PositionY")          # how far a place moves from one pixel to the next


@functools.cache
def table():
    return json.loads((FOLDER / "Materials.json").read_text(encoding="utf-8"))


def text(name):
    """A shader file without its comments."""
    source = (FOLDER / name).read_text(encoding="utf-8")
    source = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    lines = [re.sub(r"//.*", "", line).rstrip() for line in source.splitlines()]
    return "\n".join(line for line in lines if line.strip()) + "\n"


def spread(name):
    """The pins of an input: an array has one for each of its values."""
    count = table()["arrays"].get(name)
    return [f"{name}{k}" for k in range(count)] if count else [name]


def extras(master):
    """The files of functions that a master names, one or several."""
    names = table()["masters"][master].get("helpers", [])
    return [names] if isinstance(names, str) else names


def helpers(master):
    """The struct of functions in front of a node."""
    return "struct FCorniche\n{\n" + text("Common.hlsl") + "".join(text(name) for name in extras(master)) + "};\n"


def gathered(inputs):
    """Puts the values of arrays back together: a node can only take them one by one."""
    widths = table()["inputs"]
    return "".join(f"{WIDTH[widths[name]]} {name}[{len(spread(name))}] = {{ {', '.join(spread(name))} }};\n" for name in inputs if name in table()["arrays"])


def code(master):
    """All of the Custom node of a master material: helpers in a struct of its own, then the body. When the picture is drawn smaller than the screen, the engine asks for sharper textures by shorter derivatives."""
    one = table()["masters"][master]
    return (helpers(master) + "FCorniche C;\n" + "".join(f"{name} *= View.MaterialTextureDerivativeMultiply;\n" for name in one["inputs"] if name in STEPS)
            + gathered(one["inputs"]) + text(one["code"]))


def offset(master):
    """The node that moves the points of a material: (its code, its inputs), or None."""
    name = table()["masters"][master].get("offset")
    if name is None:
        return None
    inputs = table()["offsets"][name]
    return gathered(inputs) + text(name), inputs


def pins(inputs):
    """[(pin, components)] of some inputs of the table."""
    return [(pin, table()["inputs"][name]) for name in inputs for pin in spread(name)]


def parameters(master):
    """What the node takes: [(name, components)], textures last with None."""
    one = table()["masters"][master]
    return pins(one["inputs"]) + [(name, 1) for name in one.get("scalars", {})] + [(name, 3) for name in one.get("vectors", {})] + [(name, None) for name in one["textures"]]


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
