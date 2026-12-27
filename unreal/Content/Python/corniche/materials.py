"""Builds the materials of Shaders/Materials.json: each master is one Custom node with the nodes that feed it."""
import unreal

from . import assets, shaders, textures

FOLDER = f"{assets.ROOT}/Materials"
COLLECTION = f"{FOLDER}/MPC_Corniche"
SCALARS, VECTORS = ("Rain", "Wetness", "Puddles", "Night", "Cloud"), ("Wind",)         # what CornicheSky.cpp writes every frame
FLOATS = {1: unreal.CustomMaterialOutputType.CMOT_FLOAT1, 2: unreal.CustomMaterialOutputType.CMOT_FLOAT2, 3: unreal.CustomMaterialOutputType.CMOT_FLOAT3, 4: unreal.CustomMaterialOutputType.CMOT_FLOAT4}
PINS = {"Normal": unreal.MaterialProperty.MP_NORMAL, "Roughness": unreal.MaterialProperty.MP_ROUGHNESS, "Metallic": unreal.MaterialProperty.MP_METALLIC, "Specular": unreal.MaterialProperty.MP_SPECULAR,
        "Occlusion": unreal.MaterialProperty.MP_AMBIENT_OCCLUSION, "Emissive": unreal.MaterialProperty.MP_EMISSIVE_COLOR}
TILE_MASTER = "M_Ground"                        # one instance for each tile of the hills, with its own photograph


def path(name):
    return f"{FOLDER}/{name}"


def collection():
    """Numbers of the weather that all materials read. Left alone once it is complete: a change makes every material compile again."""
    out = assets.make(COLLECTION, unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    if {str(n) for n in out.get_scalar_parameter_names()} != set(SCALARS) or {str(n) for n in out.get_vector_parameter_names()} != set(VECTORS):
        out.set_editor_property("scalar_parameters", [assets.filled(unreal.CollectionScalarParameter, parameter_name=name, default_value=0.0) for name in SCALARS])
        out.set_editor_property("vector_parameters", [assets.filled(unreal.CollectionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(0.0, 0.0, 0.0, 0.0)) for name in VECTORS])
        assets.save(out)
    return out


class Graph:
    """The nodes of one material, made when something asks for them."""

    def __init__(self, material, weather):
        self.material, self.weather, self.made, self.row = material, weather, {}, 0

    def node(self, kind, column=-900, **settings):
        out = unreal.MaterialEditingLibrary.create_material_expression(self.material, getattr(unreal, f"MaterialExpression{kind}"), column, self.row)
        self.row += 90
        if settings:
            out.set_editor_properties(settings)
        return out

    def link(self, source, target, pin, output=""):
        if not unreal.MaterialEditingLibrary.connect_material_expressions(source, output, target, pin):
            raise RuntimeError(f"{self.material.get_name()}: {source.get_class().get_name()} does not connect to {pin or 'the first pin'} of {target.get_class().get_name()}")

    def after(self, kind, *sources, column=-600, **settings):
        """A node fed by others: (node, output) or node, in the order of its pins."""
        out = self.node(kind, column, **settings)
        pins = ("A", "B") if len(sources) > 1 else ("A",) if kind == "Divide" else ("",)
        for source, pin in zip(sources, pins):
            source, output = source if isinstance(source, tuple) else (source, "")
            self.link(source, out, pin, output)
        return out

    def weather_number(self, name):
        return self.node("CollectionParameter", collection=self.weather, parameter_name=name)

    def give(self, name):
        """The node behind an input of the table."""
        if name not in self.made:
            self.made[name] = getattr(self, f"_{name.lower()}")()
        return self.made[name]

    def _uv0(self): return self.node("TextureCoordinate", coordinate_index=0)
    def _uv1(self): return self.node("TextureCoordinate", coordinate_index=1)
    def _uv0x(self): return self.after("DDX", self.give("UV0"))
    def _uv0y(self): return self.after("DDY", self.give("UV0"))

    def _paint(self):
        colour = self.node("VertexColor")
        return self.after("AppendVector", colour, (colour, "A"))

    def _tint(self):
        # Colour and chance of each placement, as PlaceInstances writes them; a mesh placed alone gets white and one half.
        return self.after("AppendVector", self.node("PerInstanceCustomData3Vector", data_index=0, const_default_value=unreal.LinearColor(1.0, 1.0, 1.0, 1.0)), self.node("PerInstanceCustomData", data_index=3, const_default_value=0.5))

    def _position(self): return self.after("Divide", self.after("TruncateLWC", self.node("WorldPosition")), const_b=100.0)

    def _near(self):
        # Seen from the camera, coordinates are small enough for their differences between two pixels to be exact.
        return self.after("Divide", self.node("WorldPosition", world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE), const_b=100.0)

    def _positionx(self): return self.after("DDX", self.give("Near"))
    def _positiony(self): return self.after("DDY", self.give("Near"))
    def _vertexnormal(self): return self.node("VertexNormalWS")
    def _toeye(self): return self.node("CameraVectorWS")
    def _depth(self): return self.after("Divide", self.node("PixelDepth"), const_b=100.0)
    def _time(self): return self.node("Time")

    def _weather(self):
        out = self.weather_number("Wetness")
        for name in ("Puddles", "Rain", "Night"):
            out = self.after("AppendVector", out, self.weather_number(name))
        return out


def master(name, weather):
    table, one, edit = shaders.table(), shaders.table()["masters"][name], unreal.MaterialEditingLibrary
    material = assets.make(path(name), unreal.Material, unreal.MaterialFactoryNew())
    edit.delete_all_material_expressions(material)
    material.set_editor_properties({"tangent_space_normal": not one.get("world_normal", False), "used_with_nanite": True, "used_with_static_mesh": True, "used_with_instanced_static_meshes": True})
    graph = Graph(material, weather)
    custom = graph.node("Custom", -200, description=name, output_type=FLOATS[3], inputs=[assets.filled(unreal.CustomInput, input_name=parameter) for parameter, _ in shaders.parameters(name)],
                        additional_outputs=[assets.filled(unreal.CustomOutput, output_name=output, output_type=FLOATS[table["outputs"][output]]) for output in one["outputs"]], code=shaders.code(name))
    for parameter in one["inputs"]:
        graph.link(graph.give(parameter), custom, parameter)
    for parameter, value in one.get("scalars", {}).items():
        graph.link(graph.node("ScalarParameter", parameter_name=parameter, default_value=value), custom, parameter)
    for parameter, value in one.get("vectors", {}).items():
        graph.link(graph.node("VectorParameter", parameter_name=parameter, default_value=unreal.LinearColor(*value)), custom, parameter)
    for parameter, texture in one["textures"].items():
        graph.link(graph.node("TextureObjectParameter", parameter_name=parameter, texture=assets.load(textures.path(texture)), sampler_type=textures.kind(texture)[3]), custom, parameter)

    names = [str(n) for n in edit.get_material_expression_output_names(custom)]
    if len(names) != 1 + len(one["outputs"]) or names[1:] != one["outputs"]:
        raise RuntimeError(f"{name}: the Custom node offers {names} instead of its colour and {one['outputs']}")
    pins = [("", unreal.MaterialProperty.MP_BASE_COLOR)] + [(output, PINS[output]) for output in one["outputs"]]
    for output, pin in pins:
        if not edit.connect_material_property(custom, output, pin):
            raise RuntimeError(f"{name}: {output or 'the colour'} does not connect to the material")
    problems = [str(problem) for problem in edit.recompile_material(material)]
    if problems:
        raise RuntimeError(f"{name} does not compile: " + " | ".join(problems[:8]))
    assets.save(material)
    return material


def instance(name, parent, scalars=None, vectors=None, pictures=None, surface=None):
    edit = unreal.MaterialEditingLibrary
    out = assets.make(path(name), unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    edit.set_material_instance_parent(out, parent)
    for parameter, value in (scalars or {}).items():
        edit.set_material_instance_scalar_parameter_value(out, parameter, value)
    for parameter, value in (vectors or {}).items():
        edit.set_material_instance_vector_parameter_value(out, parameter, unreal.LinearColor(*value))
    for parameter, texture in (pictures or {}).items():
        edit.set_material_instance_texture_parameter_value(out, parameter, assets.load(textures.path(texture)))
    if surface:
        out.set_editor_properties({"override_phys_material": True, "phys_material": surface})
    edit.update_material_instance(out)
    return out


def tiles():
    return sorted(p.stem for p in (assets.IMPORT / "world/photo").glob("T_Terrain_*.jpg"))


def build(memory, report):
    """Masters, instances, one material for each kind of ground that wheels touch, one for each tile of the hills."""
    table, weather = shaders.table(), collection()
    marks = {name: assets.Memory.mark(shaders.FOLDER / one["code"], (shaders.code(name), one, table["inputs"], table["outputs"], assets.Memory.mark(__file__))) for name, one in table["masters"].items()}
    masters, compiled = {}, []
    for name, mark in marks.items():
        if memory.result(name, mark) is None:
            masters[name] = master(name, weather)
            memory.keep(name, mark, [path(name)])
            memory.write()
            compiled.append(name)
        else:
            masters[name] = assets.load(path(name))

    made = []
    for name, one in table["instances"].items():
        mark = assets.Memory.mark(__file__, one)
        if memory.result(name, mark) is None:
            made.append(instance(name, masters[one["parent"]], one.get("scalars"), one.get("vectors"), shaders.maps(one.get("textures", {}))))
            memory.keep(name, mark, [path(name)])
    ground = unreal.load_asset("/Engine/EngineMaterials/DefaultMaterial")
    for name, kind in table["surfaces"].items():
        mark = assets.Memory.mark(__file__, (name, kind))
        if memory.result(f"touch {name}", mark) is None:
            surface = unreal.CornicheImportLibrary.make_surface(f"{assets.ROOT}/Surfaces/PM_{name}", kind, 0.35 if name == "Metal" else 0.55, 0.08)
            if not surface:
                raise RuntimeError(f"the physical material of {name} could not be made")
            made.append(instance(f"MI_Touch_{name}", ground, surface=surface))
            memory.keep(f"touch {name}", mark, [path(f"MI_Touch_{name}")])
    for name in tiles():
        mark = assets.Memory.mark(__file__, name)
        if memory.result(f"tile {name}", mark) is None:
            made.append(instance(tile(name[10:]), masters[TILE_MASTER], pictures={"Photo": name}))
            memory.keep(f"tile {name}", mark, [path(tile(name[10:]))])
    for batch in assets.batches(made, 64):
        assets.save(*batch)
    memory.write()
    counts = {}
    for name, material in masters.items():
        found = unreal.MaterialEditingLibrary.get_statistics(material)
        counts[name] = {"instructions": found.num_pixel_shader_instructions, "samples": found.num_pixel_texture_samples, "samplers": found.num_samplers}
    report["materials"] = {"compiled": compiled, "instances": len(made), "masters": counts}


def tile(number):
    return f"MI_Ground_{number}"


def by_slot():
    """The material of each slot of the meshes; those that wheels only touch have names of their own."""
    table = shaders.table()
    out = {slot: assets.load(path(name)) for slot, name in table["slots"].items()}
    out.update({f"COL_{name}": assets.load(path(f"MI_Touch_{name}")) for name in table["surfaces"]})
    out.update({f"SM_Terrain_{name[10:]}": assets.load(path(tile(name[10:]))) for name in tiles()})
    return out
