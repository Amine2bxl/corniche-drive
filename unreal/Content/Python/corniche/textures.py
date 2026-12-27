"""Pictures of the pipelines as textures: colours, directions, masks, each with the compression it needs."""
import unreal

from . import assets

FOLDER = f"{assets.ROOT}/Textures"
SETTINGS = 1        # raise it when the settings below change, so that the textures are imported again

# Ending of the name, the first that fits: is it a colour as the eye sees it, how it is packed, its group for the scalability settings, how a material must read it.
KINDS = {
    "T_SeaWaves": (False, unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),       # not packed: the roughness of the sea is a small difference between two of its channels
    "T_SeaShore_colour": (True, unreal.TextureCompressionSettings.TC_BC7, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR),                             # alpha is the way to the shore
    "_lights": (False, unreal.TextureCompressionSettings.TC_MASKS, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_MASKS),
    "_colour": (True, unreal.TextureCompressionSettings.TC_DEFAULT, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR),
    "_normal": (False, unreal.TextureCompressionSettings.TC_NORMALMAP, unreal.TextureGroup.TEXTUREGROUP_WORLD_NORMAL_MAP, unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL),
    "_arm": (False, unreal.TextureCompressionSettings.TC_MASKS, unreal.TextureGroup.TEXTUREGROUP_WORLD_SPECULAR, unreal.MaterialSamplerType.SAMPLERTYPE_MASKS),
    "T_CarSigns": (False, unreal.TextureCompressionSettings.TC_BC7, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),
    "T_Lamps": (False, unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),          # numbers: cells and lists
    "T_LampLand": (False, unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),       # numbers: heights in two bytes
    "T_Stars": (False, unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),          # numbers, one star in each pixel
    "T_Billows": (False, unreal.TextureCompressionSettings.TC_BC7, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),
    "T_Moon": (False, unreal.TextureCompressionSettings.TC_BC7, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),
    "T_Noise": (False, unreal.TextureCompressionSettings.TC_BC7, unreal.TextureGroup.TEXTUREGROUP_WORLD, unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR),
}
WHOLE = ("T_Stars", "T_Billows", "T_Lamps", "T_LampLand")          # always read at full size: a smaller version would mix stars, slices of the clouds or numbers that are not neighbours


def kind(name):
    """The photographs of the ground end with the number of their tile: they are colours."""
    return next((value for ending, value in KINDS.items() if name.endswith(ending)), KINDS["_colour"])


def path(name):
    return f"{FOLDER}/{name}"


def files():
    return sorted(p for folder in ("textures", "world/photo", "world/sea", "world/far", "world/sky", "world/lamps") for p in (assets.IMPORT / folder).glob("T_*.*"))


def build(memory, report):
    changed = [(p, assets.Memory.mark(p, SETTINGS)) for p in files()]
    changed = [(p, mark) for p, mark in changed if memory.result(p.stem, mark) is None]
    for batch in assets.batches(changed, 48):
        tasks = [assets.filled(unreal.AssetImportTask, filename=str(source), destination_path=FOLDER, destination_name=source.stem, automated=True, replace_existing=True, save=False, async_=False) for source, _ in batch]
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
        made = []
        for source, mark in batch:
            texture = assets.load(path(source.stem))
            colour, packing, group, _ = kind(source.stem)
            texture.set_editor_properties({
                "srgb": colour, "compression_settings": packing, "lod_group": group, "virtual_texture_streaming": False, "never_stream": False,
                "flip_green_channel": False,                # already drawn for Direct3D
                # Some scans are not square; without this they would have no smaller versions. Numbers stay where they are.
                "power_of_two_mode": unreal.TexturePowerOfTwoSetting.NONE if source.stem in WHOLE else unreal.TexturePowerOfTwoSetting.STRETCH_TO_POWER_OF_TWO,
                "compression_no_alpha": packing == unreal.TextureCompressionSettings.TC_DEFAULT,
                "mip_gen_settings": unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS if source.stem in WHOLE else unreal.TextureMipGenSettings.TMGS_FROM_TEXTURE_GROUP,
            })
            made.append(texture)
        assets.save(*made)
        for source, mark in batch:
            memory.keep(source.stem, mark, [path(source.stem)])
        memory.write()
        del tasks, made
        assets.tidy()
    report["textures"] = {"all": len(files()), "imported": len(changed)}

