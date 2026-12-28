"""Checks on the materials that need no engine: python Tests/shader_test.py. With DXC=/path/to/dxc, every Custom node is compiled as Unreal will do for Direct3D 12."""
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import unittest

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UNREAL / "Content/Python"))
sys.path.insert(0, str(UNREAL / "Pipeline"))
from corniche import shaders  # noqa: E402
from corniche_cars import pictures, table  # noqa: E402
from corniche_world import effects, frame, glb, textures  # noqa: E402

# What the shaders of the engine offer to a Custom node and ours use.
ENGINE = "cbuffer Engine { struct { float MaterialTextureDerivativeMultiply; } View; }\n"


def moving(master):
    """A vertex shader around the node that moves the points of a material."""
    code, inputs = shaders.offset(master)
    pins = shaders.pins(inputs)
    values = "".join(f"cbuffer B{name} {{ {shaders.WIDTH[width]} G{name}; }}\n" for name, width in pins)
    return (values + f"float3 CustomExpression1({', '.join(f'{shaders.WIDTH[width]} {name}' for name, width in pins)})\n{{\n{code}}}\n"
            + f"float4 Main(float3 P : POSITION) : SV_Position\n{{\n\treturn float4(P + CustomExpression1({', '.join('G' + name for name, _ in pins)}), 1);\n}}\n")


def program(master):
    """A pixel shader around the Custom node, with the same kind of function as the engine writes."""
    one, table = shaders.table()["masters"][master], shaders.table()
    parameters = shaders.parameters(master)
    taken = [f"Texture2D {name}, SamplerState {name}Sampler" if width is None else f"{shaders.WIDTH[width]} {name}" for name, width in parameters]
    taken += [f"inout {shaders.WIDTH[table['outputs'][name]]} {name}" for name in one["outputs"]]
    globals_ = "".join(f"Texture2D G{name}; SamplerState G{name}Sampler;\n" if width is None else f"cbuffer B{name} {{ {shaders.WIDTH[width]} G{name}; }}\n" for name, width in parameters)
    given = [f"G{name}, G{name}Sampler" if width is None else f"G{name}" + (f" + UV.x * {shaders.WIDTH[width]}({', '.join(['1'] * width)})" if name in table["inputs"] else "") for name, width in parameters]
    outputs = "".join(f"\t{shaders.WIDTH[table['outputs'][name]]} {name} = 0;\n" for name in one["outputs"])
    total = " + ".join(["Colour"] + [name if table["outputs"][name] == 3 else f"{name}.xxx" for name in one["outputs"]])
    return (ENGINE + globals_ + f"float3 CustomExpression0({', '.join(taken)})\n{{\n{shaders.code(master)}}}\n"
            + f"float4 Main(float2 UV : TEXCOORD0) : SV_Target\n{{\n{outputs}\tfloat3 Colour = CustomExpression0({', '.join(given + one['outputs'])});\n\treturn float4({total}, 1);\n}}\n")


class Materials(unittest.TestCase):
    def test_table_is_whole(self):
        everything = shaders.table()
        known = {f"T_{texture['name']}_{role}" for texture in textures.LIST for role in texture["files"]} | {"T_Noise", "T_CarSigns", "T_SeaWaves", "T_SeaShore_colour", "T_Stars", "T_Billows", "T_Moon", "T_Lamps", "T_LampLand", *pictures.ARTWORK}
        known |= {f"T_Far{ring}_{role}" for ring in ("Near", "Wide") for role in ("colour", "lights")}
        for name in shaders.names():
            one = shaders.resolved(name)
            master = everything["masters"][one["parent"]]
            self.assertEqual(set(one["scalars"]), set(master.get("scalars", {})), name)
            self.assertEqual(set(one["textures"]), set(master["textures"]), name)
            for texture in one["textures"].values():
                self.assertTrue(texture in known or texture.startswith("T_Terrain_"), f"{name}: {texture}")
            self.assertTrue(set(master["inputs"]) <= set(everything["inputs"]) and set(master["outputs"]) <= set(everything["outputs"]), name)
        self.assertTrue(set(everything["slots"].values()) <= set(shaders.names()))

    def test_every_output_is_written_and_every_input_read(self):
        for name, one in shaders.table()["masters"].items():
            body = shaders.text(one["code"])
            for output in one["outputs"]:
                self.assertRegex(body, rf"\b{output}\b", f"{name} never writes {output}")
            for parameter in [*one["inputs"], *one.get("scalars", {}), *one.get("vectors", {}), *one["textures"]]:
                self.assertRegex(body, rf"\b{parameter}\b", f"{name} never reads {parameter}")

    def test_nothing_asks_for_derivatives(self):
        # Nanite materials run in compute shaders: a Custom node must bring its derivatives.
        for path in shaders.FOLDER.glob("*.hlsl"):
            self.assertNotRegex(shaders.text(path.name), r"\b(ddx|ddy|fwidth|Texture2DSample|Texture2DSampleBias)\b|\.Sample(Bias)?\(", path.name)

    def test_no_samplers_beyond_the_limit(self):
        # Direct3D gives 16 to a pixel shader and the engine keeps some.
        for name, one in shaders.table()["masters"].items():
            self.assertLessEqual(len(one["textures"]), 12, name)

    @unittest.skipUnless((frame.IMPORT / "world/road").exists(), "the world has not been built here")
    def test_every_slot_has_a_material(self):
        slots = set()
        for folder, step in (("road", 40), ("city", 30), ("modules", 1), ("plants", 3), ("terrain", 200), ("sea", 5), ("far", 1), ("harbour", 6), ("boats", 1), ("effects", 1), ("traffic", 1), ("sky", 1), ("lamps", 1)):
            for path in sorted((frame.IMPORT / "world" / folder).glob("*.glb"))[::step]:
                slots |= {part for mesh in glb.read(path) if mesh.name.startswith("SM_") for part in mesh.parts}
        self.assertTrue(slots and slots <= set(shaders.table()["slots"]), slots - set(shaders.table()["slots"]))

    def test_everybody_agrees_on_the_box_of_rain(self):
        shader, actor = (UNREAL / "Shaders/Rain.hlsl").read_text(encoding="utf-8"), (UNREAL / "Source/Corniche/Private/CornicheEffects.cpp").read_text(encoding="utf-8")
        self.assertEqual({float(re.search(r"Box = ([\d.]+)", shader)[1]), float(re.search(r"kBox = ([\d.]+)", actor)[1])}, {effects.BOX})
        self.assertIn(f"float3(Corner * {effects.CORNER}, 0.0)", shader)
        # The seats and the corners can be told apart again: a drop comes out of the file where the shader looks for it.
        rain = effects.rain()
        corner = 2.0 * rain.uvs[0] - 1.0
        seats = rain.positions - effects.CORNER * np.stack([corner[:, 0], np.zeros(len(corner)), corner[:, 1]], 1)
        self.assertLess(np.abs(seats.reshape(-1, 4, 3) - seats[::4, None]).max(), 1e-9)
        self.assertLessEqual(np.abs(seats).max(), effects.BOX / 2)

    def test_the_sky_gets_every_number_it_reads(self):
        """The core names them, the collection of the materials holds them, the shaders read them."""
        given = re.findall(r'"(\w+)"', (UNREAL / "Source/CornicheCore/Private/Sky.cpp").read_text(encoding="utf-8").split("void describe")[1])
        held = (UNREAL / "Content/Python/corniche/materials.py").read_text(encoding="utf-8")
        held = re.findall(r'"(\w+)"', re.search(r"^SKY = \((.*?)\)", held, re.M)[1])
        self.assertEqual(given, held)
        read = {name for master in ("M_Sky", "M_Shade") for name in shaders.table()["masters"][master]["inputs"]}
        self.assertLessEqual(set(given), read)
        self.assertTrue(all(shaders.table()["inputs"][name] == 4 for name in given))

    def test_every_part_of_a_car_has_a_material(self):
        slots = {table.dress(car, part)[0] for car in table.cars() for part in table.PALETTE if (car, part) != ("RS6", "CarEngine")}
        self.assertLessEqual(slots, set(shaders.table()["slots"]))

    @unittest.skipUnless(os.environ.get("DXC"), "set DXC to the path of dxc to compile the shaders")
    def test_dxc_takes_them(self):
        masters = shaders.table()["masters"]
        # What moves the points is the same for all the masters that name it.
        moved = {one["offset"]: master for master, one in masters.items() if shaders.offset(master)}
        jobs = [(master, "ps_6_6", program(master)) for master in masters] + [(f"{master}, points", "vs_6_6", moving(master)) for master in moved.values()]
        for name, target, source in jobs:
            with tempfile.TemporaryDirectory() as folder:
                path = pathlib.Path(folder) / "shader.hlsl"
                path.write_text(source)
                result = subprocess.run([os.environ["DXC"], "-T", target, "-E", "Main", "-HV", "2021", "-Fc", str(path) + ".txt", str(path)], capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, f"{name}\n{result.stderr[:3000]}")
                listing = pathlib.Path(str(path) + ".txt").read_text()
                instructions = len(re.findall(r"^\s+%\d+ = |^\s+call void", listing, re.M))
                samples = len(re.findall(r"call .*dx\.op\.sample(Level|Grad)?\.", listing))
                print(f"    {name}: {instructions} instructions, {samples} texture samples")


if __name__ == "__main__":
    unittest.main()
