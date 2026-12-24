import bpy,glob,os,math,numpy as np
from mathutils import Matrix as M, Vector as V
S=os.environ['ASSET_WORK'].rstrip('/')+'/'; bpy.ops.wm.read_factory_settings(use_empty=True)
def load(k,keep=None):
    a=set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{S}ph2/{k}/{k}.gltf'); n=[o for o in bpy.data.objects if o not in a]; ms=[o for o in n if o.type=='MESH' and (keep is None or keep(o))]
    for o in n:
        if o.type=='MESH' and o not in ms: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active=ms[0]; bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    if len(ms)>1: bpy.ops.object.join()
    o=bpy.context.view_layer.objects.active; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True); o.name=o.data.name=k; return o
def dec(o,n):
    t=sum(len(p.vertices)-2 for p in o.data.polygons)
    if t>n: m=o.modifiers.new('d','DECIMATE'); m.ratio=n/t; bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier='d')
used=set()
def put(o,x,y,z,ry=0,s=1):  # garage axes: x, y up, z towards the glass front
    q=o if o.name not in used else o.copy(); used.add(o.name)
    if q is not o: bpy.context.scene.collection.objects.link(q)
    q.matrix_world=M.Translation((x,-z,y))@M.Rotation(ry,4,'Z')@M.Scale(s,4); return q
B=-6.5
chest=load('metal_tool_chest'); put(chest,-7.05,.945,B+.36,0,.95)
box=load('metal_toolbox'); put(box,-5.95,.945,B+.36,.25)
dr=load('Drill_01'); put(dr,-5.35,.985,B+.42,1.9)
sp=load('spray_paint_bottles_02'); lub=load('lubricant_spray'); tin=load('cleaner_tin_01'); pump=load('tire_pump'); dec(tin,1500); dec(lub,1900); dec(sp,2600); dec(pump,3600); dec(box,9000); dec(chest,9000)
put(lub,-4.95,.945,B+.30); put(lub,-4.86,.945,B+.34,.8); put(sp,-4.55,.945,B+.32,.3)
for i,x in enumerate(np.arange(-7.4,-2.9,.105)):
    k=i%14
    if k in (0,1,2,3,4): put(tin,float(x),1.77,B+.21,(i*37%60-30)*.01)
    elif k in (6,7,8,9): put(lub,float(x),1.77,B+.21,(i*53%60)*.1)
    elif k==11: put(sp,float(x)+.05,1.77,B+.21,.1*(i%5))
for i,x in enumerate(np.arange(-7.3,-3.0,.13)):
    k=i%11
    if k in (0,1,3): put(sp,float(x),2.22,B+.21,.2*(i%4)-.3)
    elif k in (6,7,8): put(tin,float(x),2.22,B+.21,.1*(i%4))
cart=load('tool_cart'); dec(cart,16000); put(cart,-1.95,0,B+.72,.06)
put(pump,-2.95,0,B+.95,.4)
fe=load('korean_fire_extinguisher_01'); dec(fe,6000); put(fe,-.35,0,B+.32,.0)
sofa=load('sofa_02'); put(sofa,6.35,0,B+.75,0,1.12)
tab=load('modern_coffee_table_01'); put(tab,6.35,0,B+2.15,math.pi/2)
ch=load('mid_century_lounge_chair'); put(ch,7.65,0,B+3.2,-1.95)
pot=load('potted_plant_04'); put(pot,6.55,.39,B+2.15,.4)
import json
pa=load('pachira_aquatica_01',lambda o:True)
bpy.context.view_layer.objects.active=pa
c=np.array([v.co for v in pa.data.vertices]); h,e=np.histogram(c[:,0],40); print('pach',list(zip(e.round(1),h)))
import bmesh
bm=bmesh.new(); bm.from_mesh(pa.data); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not(PX0<v.co.x<PX1)],context='VERTS') if (PX0:=float(os.environ.get('PX0','-9'))) and (PX1:=float(os.environ.get('PX1','9'))) else None; bm.to_mesh(pa.data); bm.free()
c=np.array([v.co for v in pa.data.vertices]); m=(c.min(0)+c.max(0))/2; pa.data.transform(M.Translation((-m[0],-m[1],-c[:,2].min()))); dec(pa,26000); 
def pot_(r,h):
    pr=[(0,.01),(r*.72,0),(r*.80,.012),(r,h-.02),(r,h),(r-.018,h),(r-.026,h-.05),(0,h-.05)]; n=56; v=[];f=[]
    for i in range(n):
        for q in pr: a=2*math.pi*i/n; v.append((q[0]*math.cos(a),q[0]*math.sin(a),q[1]))
    k=len(pr)
    for i in range(n):
        for j in range(k-1): f.append((i*k+j,((i+1)%n)*k+j,((i+1)%n)*k+j+1,i*k+j+1))
    me=bpy.data.meshes.new('planter'); me.from_pydata(v,[],f); me.update(); o=bpy.data.objects.new('planter',me); bpy.context.scene.collection.objects.link(o); mt=bpy.data.materials.new('planter'); mt.use_nodes=True; b=mt.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(.045,.046,.05,1); b.inputs['Roughness'].default_value=.55; me.materials.append(mt); o.select_set(True); me.shade_smooth(); me.set_sharp_from_angle(angle=.6); return o
pl=pot_(.27,.46); put(pl,4.75,0,B+.62); put(pl,-7.75,0,5.3); put(pa,4.75,.36,B+.62,.5); put(pa,-7.75,.36,5.3,2.1)
for o in [o for o in bpy.data.objects if o.type!='MESH']: bpy.data.objects.remove(o)
print('tris',sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in bpy.data.objects),'objects',len(bpy.data.objects))
bpy.ops.export_scene.gltf(filepath=S+'blend/garage.glb',export_format='GLB',export_yup=True,export_animations=False)
