# Street furniture from Poly Haven models (CC0): one mesh per object, standing on the ground, facing -Y in Blender (+Z in the game).
import bpy, os
from mathutils import Matrix as M, Vector as V
S = os.environ['ASSET_WORK'].rstrip('/') + '/'; bpy.ops.wm.read_factory_settings(use_empty=True)
def load(k, parts, name, move=None):
    """Import a model, keep `parts` ({object: [offsets]}), join them and name the result."""
    a = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{S}ph3/{k}/{k}.gltf'); new = [o for o in bpy.data.objects if o not in a]; keep = []
    for o in new:
        if o.type != 'MESH' or not (parts is None or o.name.split('.')[0] in parts): continue
        w = o.matrix_world.copy(); o.parent = None; o.matrix_world = w
        for i, d in enumerate((parts or {}).get(o.name.split('.')[0], [(0, 0, 0)])):
            q = o if i == 0 else o.copy()
            if i: q.data = o.data.copy(); bpy.context.scene.collection.objects.link(q)
            q.matrix_world = M.Translation(V(d)) @ w; keep.append(q)
    for o in new:
        if o not in keep: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep: o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    if len(keep) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); v = [x.co for x in o.data.vertices]
    c = V(((min(p.x for p in v) + max(p.x for p in v)) / 2, (min(p.y for p in v) + max(p.y for p in v)) / 2, min(p.z for p in v))); o.data.transform(M.Translation(-c)); o.name = o.data.name = name; return o
load('exterior_aircon_unit', {'exterior_aircon_unit': [(0, 0, 0)]}, 'ac')
load('modular_street_seating', {'seat': [(0, 0, 0)], 'seat_back': [(0, 0, 0)], 'back_support_r': [(0, 0, 0)], 'back_support_l': [(0, 0, 0)], 'arm_rest_01': [(.16, 0, 0), (2.10, 0, 0)], 'legs_single': [(.16, 0, 0), (2.10, 0, 0)], 'crossbar': [(0, 0, 0)]}, 'bench')
load('outdoor_table_chair_set_01', {'outdoor_table_chair_set_01_table': [(0, 0, 0)]}, 'table')
load('outdoor_table_chair_set_01', {'outdoor_table_chair_set_01_chair_01': [(0, 0, 0)]}, 'chair')
load('planter_pot_clay', None, 'pot').data.transform(M.Scale(2.3, 4))
load('standing_chalkboard_01', None, 'board')
load('utility_box_01', None, 'cabinet')
bpy.ops.export_scene.gltf(filepath=S + 'street_raw.glb', export_format='GLB', export_apply=True, export_tangents=False, export_yup=True)
