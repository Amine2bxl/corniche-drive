"""Builds the materials of Shaders/Materials.json: each master is one Custom node with the nodes that feed it; what can be dented has a second one that moves its points."""
import unreal

from . import assets, shaders, textures

FOLDER = f"{assets.ROOT}/Materials"
WEATHER, SCALARS = f"{FOLDER}/MPC_Corniche", ("Rain", "Wetness", "Puddles", "Night", "Cloud")                            # what CornicheSky.cpp writes every frame
SKY = ("SunWay", "MoonWay", "MoonUp", "Pole", "Spring", "SunHigh", "SunLow", "Drift", "Cover")                           # corniche::describe
VECTORS = ("Wind", *SKY, "Lamps")               # the last one: CornicheLamps.cpp
DENTS = f"{FOLDER}/MPC_CarDents"                # what CornicheCar.cpp writes after an impact. A material can read two collections, not more
FLOATS = {1: unreal.CustomMaterialOutputType.CMOT_FLOAT1, 2: unreal.CustomMaterialOutputType.CMOT_FLOAT2, 3: unreal.CustomMaterialOutputType.CMOT_FLOAT3, 4: unreal.CustomMaterialOutputType.CMOT_FLOAT4}
PINS = {"Normal": unreal.MaterialProperty.MP_NORMAL, "Roughness": unreal.MaterialProperty.MP_ROUGHNESS, "Metallic": unreal.MaterialProperty.MP_METALLIC, "Specular": unreal.MaterialProperty.MP_SPECULAR,
        "Occlusion": unreal.MaterialProperty.MP_AMBIENT_OCCLUSION, "Emissive": unreal.MaterialProperty.MP_EMISSIVE_COLOR, "Opacity": unreal.MaterialProperty.MP_OPACITY, "Through": unreal.MaterialProperty.MP_SUBSURFACE_COLOR}
SPECIAL = {"Under": "ClearCoatNormalCustomOutput", "Transmit": "ThinTranslucentMaterialOutput"}        # outputs that go through a node of their own
COAT = ("Coat", "CoatRough")                    # these two pins are hidden from scripts: our editor module connects them
# What the engine has to know about each kind of material.
KINDS = {
    None: {"used_with_nanite": True},
    "coat": {"used_with_nanite": True, "shading_model": unreal.MaterialShadingModel.MSM_CLEAR_COAT},
    # Both sides of a pane reflect, what lies behind takes its colour. Nanite only knows opaque surfaces.
    "glass": {"used_with_nanite": False, "blend_mode": unreal.BlendMode.BLEND_TRANSLUCENT, "shading_model": unreal.MaterialShadingModel.MSM_THIN_TRANSLUCENT,
              "translucency_lighting_mode": unreal.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING, "allow_front_layer_translucency": True, "translucency_pass": unreal.MaterialTranslucencyPass.MTP_BEFORE_DOF},
    # The sun shines through a leaf.
    "leaf": {"used_with_nanite": True, "shading_model": unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE},
    # What hangs in the air takes its light, with the shadows in it, from the volume that the engine fills around the eye: hardly dearer than no light at all.
    # Only smoke is drawn in the later pass: a profile can draw that one at half the resolution, and everything with an edge keeps its own.
    "puff": {"used_with_nanite": False, "blend_mode": unreal.BlendMode.BLEND_TRANSLUCENT, "shading_model": unreal.MaterialShadingModel.MSM_DEFAULT_LIT,
             "translucency_lighting_mode": unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_DIRECTIONAL, "translucency_pass": unreal.MaterialTranslucencyPass.MTP_AFTER_DOF},
    "rain": {"used_with_nanite": False, "blend_mode": unreal.BlendMode.BLEND_TRANSLUCENT, "shading_model": unreal.MaterialShadingModel.MSM_DEFAULT_LIT,
             "translucency_lighting_mode": unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_NON_DIRECTIONAL, "enable_responsive_aa": True, "translucency_pass": unreal.MaterialTranslucencyPass.MTP_BEFORE_DOF},
    # Light added to the picture.
    "glow": {"used_with_nanite": False, "blend_mode": unreal.BlendMode.BLEND_ADDITIVE, "shading_model": unreal.MaterialShadingModel.MSM_UNLIT, "enable_responsive_aa": True,
             "translucency_pass": unreal.MaterialTranslucencyPass.MTP_BEFORE_DOF},
    # Light taken from what lies below. The shader itself finds out whether the road is there, a finger's breadth above or below: the depth test would make the mark flicker.
    "stain": {"used_with_nanite": False, "blend_mode": unreal.BlendMode.BLEND_MODULATE, "shading_model": unreal.MaterialShadingModel.MSM_UNLIT, "disable_depth_test": True,
              "translucency_pass": unreal.MaterialTranslucencyPass.MTP_BEFORE_DOF},
    # The dome behind everything else: no blue distance on top of it, since it draws the air itself.
    "sky": {"used_with_nanite": False, "shading_model": unreal.MaterialShadingModel.MSM_UNLIT, "is_sky": True, "used_with_instanced_static_meshes": False},
    # A mask in front of a light, not a surface.
    "shade": {"used_with_nanite": False, "material_domain": unreal.MaterialDomain.MD_LIGHT_FUNCTION, "shading_model": unreal.MaterialShadingModel.MSM_UNLIT, "used_with_static_mesh": False, "used_with_instanced_static_meshes": False},
    # Light added to the whole picture, while the engine still knows what each pixel is made of. It takes the exposure off the picture that the node gives, and puts it back on the result.
    "pass": {"used_with_nanite": False, "material_domain": unreal.MaterialDomain.MD_POST_PROCESS, "blendable_location": unreal.BlendableLocation.BL_SCENE_COLOR_BEFORE_DOF, "disable_pre_exposure_scale": False,
             "shading_model": unreal.MaterialShadingModel.MSM_UNLIT, "used_with_static_mesh": False, "used_with_instanced_static_meshes": False},
}
UNLIT = ("glow", "stain", "sky", "shade", "pass")                       # their first value is light, not a colour
TILE_MASTER = "M_Ground"                        # one instance for each tile of the hills, with its own photograph


def path(name):
    return f"{FOLDER}/{name}"


def collection(where, scalars, vectors):
    """Numbers that many materials read and the game writes. Left alone once it is complete: a change makes every material compile again."""
    out = assets.make(where, unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    if {str(n) for n in out.get_scalar_parameter_names()} != set(scalars) or {str(n) for n in out.get_vector_parameter_names()} != set(vectors):
        out.set_editor_property("scalar_parameters", [assets.filled(unreal.CollectionScalarParameter, parameter_name=name, default_value=0.0) for name in scalars])
        out.set_editor_property("vector_parameters", [assets.filled(unreal.CollectionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(0.0, 0.0, 0.0, 0.0)) for name in vectors])
        assets.save(out)
    return out


def collections():
    """(the weather, the dents)."""
    return collection(WEATHER, SCALARS, VECTORS), collection(DENTS, (), [pin for name in shaders.table()["arrays"] for pin in shaders.spread(name)])


class Graph:
    """The nodes of one material, made when something asks for them."""

    def __init__(self, material, weather, dents):
        self.material, self.weather, self.made, self.row = material, weather, {}, 0
        # Each value of the arrays has a pin and a number of its own.
        self.dents = {pin: dents for name in shaders.table()["arrays"] for pin in shaders.spread(name)}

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
            self.made[name] = (self.node("CollectionParameter", collection=self.dents[name], parameter_name=name) if name in self.dents
                               else self.weather_number(name) if name in VECTORS else getattr(self, f"_{name.lower()}")())
        return self.made[name]

    def custom(self, name, inputs, code, others=(), outputs=(), column=-200):
        """A node with code of our own. `inputs` of the table are connected here, `others` are left to the caller."""
        widths, pins = shaders.table()["outputs"], [pin for pin, _ in shaders.pins(inputs)]
        out = self.node("Custom", column, description=name, output_type=FLOATS[3], inputs=[assets.filled(unreal.CustomInput, input_name=pin) for pin in (*pins, *others)],
                        additional_outputs=[assets.filled(unreal.CustomOutput, output_name=output, output_type=FLOATS[widths[output]]) for output in outputs], code=code)
        for pin in pins:
            self.link(self.give(pin), out, pin)
        names = [str(n) for n in unreal.MaterialEditingLibrary.get_material_expression_output_names(out)]
        if len(names) != 1 + len(outputs) or names[1:] != list(outputs):
            raise RuntimeError(f"{name}: the Custom node offers {names} instead of its first value and {list(outputs)}")
        return out

    def end(self, source, output, pin):
        if not unreal.MaterialEditingLibrary.connect_material_property(source, output, pin):
            raise RuntimeError(f"{self.material.get_name()}: {output or 'the first value'} does not connect to the material")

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

    def _tint2(self):
        # Four more numbers of the rectangles that CornicheEffects.cpp draws.
        return self.after("AppendVector", self.node("PerInstanceCustomData3Vector", data_index=4, const_default_value=unreal.LinearColor(0.0, 0.0, 0.0, 0.0)), self.node("PerInstanceCustomData", data_index=7, const_default_value=0.0))

    def _position(self): return self.after("Divide", self.after("TruncateLWC", self.node("WorldPosition")), const_b=100.0)

    def _rest(self): return self.after("Divide", self.after("TruncateLWC", self.node("WorldPosition", world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)), const_b=100.0)      # before the shader moved it

    def _near(self):
        # Seen from the camera, coordinates are small enough for their differences between two pixels to be exact.
        return self.after("Divide", self.node("WorldPosition", world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE), const_b=100.0)

    def _positionx(self): return self.after("DDX", self.give("Near"))
    def _positiony(self): return self.after("DDY", self.give("Near"))
    def _vertexnormal(self): return self.node("VertexNormalWS")
    def _toeye(self): return self.node("CameraVectorWS")
    def _depth(self): return self.after("Divide", self.node("PixelDepth"), const_b=100.0)
    def _behind(self): return self.after("Divide", self.after("Subtract", self.node("SceneDepth"), self.node("PixelDepth")), const_b=100.0)          # room between a point and what stands behind it
    def _time(self): return self.node("Time")

    # Where the eye is, and what Sky Atmosphere knows: light of the clear sky in the direction of the pixel, on average, and of the disc of the sun.
    def _eye(self): return self.after("Divide", self.after("TruncateLWC", self.node("CameraPositionWS")), const_b=100.0)
    def _air(self): return self.node("SkyAtmosphereViewLuminance")
    def _around(self): return self.node("SkyAtmosphereDistantLightScatteredLuminance")
    def _disk(self): return self.node("SkyAtmosphereLightDiskLuminance", light_index=0)

    def seen(self, what, channels="rgb"):
        """What the engine has drawn at a pixel: the picture itself, or one of the pages where it notes what the surfaces are made of."""
        out = self.node("ComponentMask", -600, **{channel: channel in channels for channel in "rgba"})
        self.link(self.node("SceneTexture", scene_texture_id=getattr(unreal.SceneTextureId, f"PPI_{what}")), out, "", "Color")
        return out

    def _picture(self): return self.seen("POST_PROCESS_INPUT0")
    def _matter(self): return self.seen("BASE_COLOR")
    def _bent(self): return self.seen("WORLD_NORMAL")
    def _rough(self): return self.seen("ROUGHNESS", "r")
    def _metal(self): return self.seen("METALLIC", "r")
    def _gloss(self): return self.seen("SPECULAR", "r")
    def _hollow(self): return self.seen("MATERIAL_AO", "r")

    def _local(self):
        # Where a point of a mesh is while no dent moves it.
        return self.after("Divide", self.node("LocalPosition", included_offsets=unreal.PositionIncludedOffsets.EXCLUDE_OFFSETS, local_origin=unreal.LocalPositionOrigin.PRIMITIVE), const_b=100.0)

    def axis(self, x, y, z):
        """A direction of the mesh as the world sees it."""
        return self.after("Transform", self.node("Constant3Vector", constant=unreal.LinearColor(x, y, z, 0.0)),
                          transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_LOCAL, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD)

    def _axisx(self): return self.axis(1.0, 0.0, 0.0)
    def _axisy(self): return self.axis(0.0, 1.0, 0.0)
    def _axisz(self): return self.axis(0.0, 0.0, 1.0)
    def _facing(self): return self.node("TwoSidedSign")

    def own(self, name, first):
        """Four numbers that each component keeps for itself: lamps, speed, heat, rain. The game writes them."""
        numbers = self.node("VectorParameter", parameter_name=name, default_value=unreal.LinearColor(0.0, 0.0, 0.0, 0.0), use_custom_primitive_data=True, primitive_data_index=first)
        return self.after("AppendVector", numbers, (numbers, "A"))

    def _signals(self): return self.own("Signals", 0)
    def _signals2(self): return self.own("Signals2", 4)
    def _signals3(self): return self.own("Signals3", 8)
    def _signals4(self): return self.own("Signals4", 12)

    def _weather(self):
        out = self.weather_number("Wetness")
        for name in ("Puddles", "Rain", "Night"):
            out = self.after("AppendVector", out, self.weather_number(name))
        return out


def master(name, weather, dents):
    one, edit = shaders.table()["masters"][name], unreal.MaterialEditingLibrary
    material, moves = assets.make(path(name), unreal.Material, unreal.MaterialFactoryNew()), shaders.offset(name)
    edit.delete_all_material_expressions(material)
    material.set_editor_properties({"tangent_space_normal": not one.get("world_normal", False), "two_sided": one.get("two_sided", False), "used_with_static_mesh": True, "used_with_instanced_static_meshes": True,
                                    "max_world_position_offset_displacement": shaders.table()["farthest"][one["offset"]] if moves else 0.0, **KINDS[one.get("kind")]})
    graph = Graph(material, weather, dents)
    custom = graph.custom(name, one["inputs"], shaders.code(name), [*one.get("scalars", {}), *one.get("vectors", {}), *one["textures"]], one["outputs"])
    for parameter, value in one.get("scalars", {}).items():
        graph.link(graph.node("ScalarParameter", parameter_name=parameter, default_value=value), custom, parameter)
    for parameter, value in one.get("vectors", {}).items():
        graph.link(graph.node("VectorParameter", parameter_name=parameter, default_value=unreal.LinearColor(*value)), custom, parameter)
    for parameter, texture in one["textures"].items():
        graph.link(graph.node("TextureObjectParameter", parameter_name=parameter, texture=assets.load(textures.path(texture)), sampler_type=textures.kind(texture)[3]), custom, parameter)

    graph.end(custom, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR if one.get("kind") in UNLIT else unreal.MaterialProperty.MP_BASE_COLOR)
    for output in one["outputs"]:
        if output in SPECIAL:
            graph.link(custom, graph.node(SPECIAL[output], 200), "", output)
        elif output not in COAT:
            graph.end(custom, output, PINS[output])
    if COAT[0] in one["outputs"] and not unreal.CornicheImportLibrary.connect_coat(custom, *COAT):
        raise RuntimeError(f"{name}: the clear coat does not connect to the material")
    if moves:
        code, inputs = moves
        graph.end(graph.custom(f"{name}, points", inputs, code), "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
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
    table, (weather, dents) = shaders.table(), collections()
    marks = {name: assets.Memory.mark(shaders.FOLDER / one["code"], (shaders.code(name), shaders.offset(name), one, table["inputs"], table["arrays"], table["outputs"], table["farthest"], assets.Memory.mark(__file__))) for name, one in table["masters"].items()}
    masters, compiled = {}, []
    for name, mark in marks.items():
        if memory.result(name, mark) is None:
            masters[name] = master(name, weather, dents)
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
