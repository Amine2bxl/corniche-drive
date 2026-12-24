# Parts missing from the RS6 cabin source: headliner, centre console, selector, vents, paddles, stalks, door hardware, pedals, mats.
import os,bpy, bmesh, math, sys
import numpy as np
from mathutils import Vector as V, Matrix as M
from mathutils.bvhtree import BVHTree
S=os.environ['ASSET_WORK'].rstrip('/')+'/'
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=S+'blend/rs6.glb')
src=[o for o in bpy.data.objects if o.type=='MESH']
def tree(pred):
    vs=[];fs=[]
    for o in src:
        if not pred(o.name): continue
        b=len(vs); W=o.matrix_world
        vs+=[W@v.co for v in o.data.vertices]; fs+=[[b+i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(vs,fs)
G=lambda x,y,z: V((x,-z,y))           # glTF axes -> Blender
g=lambda p:(p.x,p.z,-p.y)
def ray(T,o,d):
    h=T.ray_cast(G(*o),G(*d)); return None if h[0] is None else (g(h[0]),g(h[1]))
Tscr=tree(lambda n:n.startswith('int|screen')); Tin=tree(lambda n:n.startswith('int|')); Troof=tree(lambda n:n.startswith('roof|') or n.startswith('body|')); Tgl=tree(lambda n:n.startswith('glassF')); Tall=tree(lambda n:n.startswith('int|') and 'screen' not in n)
gl=np.array([g(o.matrix_world@v.co) for o in src if o.name.startswith('glassF') for v in o.data.vertices])
OUT=[]
def mat(n): return bpy.data.materials.get(n) or bpy.data.materials.new(n)
def done(o,name,angle=35):
    o.name=name; o.data.name=name; o.data.materials.clear(); o.data.materials.append(mat(name.split('|')[1]))
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    o.data.shade_smooth() if hasattr(o.data,'shade_smooth') else None
    o.data.set_sharp_from_angle(angle=math.radians(angle)); o.select_set(False); OUT.append(o); return o
def frame(c,n,u):
    """c centre, n outward normal, u 'up' in the plane (all glTF axes) -> Blender matrix with X right, Y up, Z normal"""
    n=G(*n).normalized(); u=G(*u); u=(u-n*u.dot(n)).normalized(); r=u.cross(n); m=M((r,u,n)).transposed().to_4x4(); m.translation=G(*c); return m
def new(bm,name,F,bev=0,seg=3,angle=35):
    me=bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); o=bpy.data.objects.new('m',me); bpy.context.scene.collection.objects.link(o); o.matrix_world=F
    if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=seg; b.limit_method='ANGLE'; b.angle_limit=math.radians(30); b.use_clamp_overlap=True; b.harden_normals=False
    bpy.context.view_layer.update(); return done(o,name,angle)
def box(name,F,w,h,d,bev=.002,seg=3,off=(0,0,0),taper=1):
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1)
    for v in bm.verts:
        k=taper if v.co.z>0 else 1; v.co=V((v.co.x*w*k+off[0],v.co.y*h*k+off[1],v.co.z*d+off[2]))
    return new(bm,name,F,bev,seg)
def rbox(name,F,w,h,d,r,bev=.0015,off=(0,0,0),n=6,cut=None):
    """plate with rounded corners in plan; cut=[(x,y,radius)] through holes"""
    pts=[]
    for cx,cy,a0 in ((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
        for i in range(n+1): a=math.radians(a0+90*i/n); pts.append((cx+r*math.cos(a)+off[0],cy+r*math.sin(a)+off[1]))
    bm=bmesh.new(); f=bm.faces.new([bm.verts.new((x,y,off[2]-d/2)) for x,y in pts]); e=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,verts=[v for v in e['geom'] if isinstance(v,bmesh.types.BMVert)],vec=(0,0,d)); bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    if cut:
        me=bpy.data.meshes.new('t'); bm.to_mesh(me); bm.free(); o=bpy.data.objects.new('t',me); bpy.context.scene.collection.objects.link(o); cs=[]
        for x,y,rr in cut:
            b2=bmesh.new(); bmesh.ops.create_cone(b2,cap_ends=True,segments=48,radius1=rr,radius2=rr,depth=d*4,matrix=M.Translation((x,y,off[2]))); mm=bpy.data.meshes.new('c'); b2.to_mesh(mm); b2.free(); c=bpy.data.objects.new('c',mm); bpy.context.scene.collection.objects.link(c); cs.append(c); q=o.modifiers.new('q','BOOLEAN'); q.object=c; q.operation='DIFFERENCE'; q.solver='EXACT'
        dg=bpy.context.evaluated_depsgraph_get(); me2=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bm=bmesh.new(); bm.from_mesh(me2)
        for c in cs+[o]: bpy.data.objects.remove(c)
    return new(bm,name,F,bev,3)
def cyl(name,F,r,d,bev=.001,seg=48,off=(0,0,0),r2=None):
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=seg,radius1=r,radius2=r if r2 is None else r2,depth=d); bmesh.ops.translate(bm,verts=bm.verts,vec=off); return new(bm,name,F,bev,3)
def ring(name,F,R,r,off=(0,0,0),n=64,m=12,sq=1):
    bm=bmesh.new(); vs=[[bm.verts.new((off[0]+(R+r*math.cos(b))*math.cos(a),off[1]+(R+r*math.cos(b))*math.sin(a),off[2]+r*sq*math.sin(b))) for b in [2*math.pi*j/m for j in range(m)]] for a in [2*math.pi*i/n for i in range(n)]]
    for i in range(n):
        for j in range(m): bm.faces.new((vs[i][j],vs[(i+1)%n][j],vs[(i+1)%n][(j+1)%m],vs[i][(j+1)%m]))
    return new(bm,name,F,0,3,60)
def tube(name,pts,r,m=10,close=False):
    P=[G(*p) for p in pts]; bm=bmesh.new(); R=[]; up=None
    for i,p in enumerate(P):
        t=(P[min(i+1,len(P)-1)]-P[max(i-1,0)]).normalized(); a=(up or (V((0,0,1)) if abs(t.z)<.9 else V((1,0,0)))); a=(a-t*a.dot(t)).normalized(); up=a; b=t.cross(a); rr=r(i/(len(P)-1)) if callable(r) else r
        R.append([bm.verts.new(p+(a*math.cos(q)+b*math.sin(q))*rr) for q in [2*math.pi*j/m for j in range(m)]])
    for i in range(len(R)-1):
        for j in range(m): bm.faces.new((R[i][j],R[i][(j+1)%m],R[i+1][(j+1)%m],R[i+1][j]))
    bm.faces.new(R[0][::-1]); bm.faces.new(R[-1]); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return new(bm,name,M.Identity(4),0,3,50)
def text(name,F,s,size,off=(0,0,0),ext=.00015,al='CENTER',bold=0):
    c=bpy.data.curves.new('t','FONT'); c.body=s; c.size=size; c.align_x=al; c.align_y='CENTER'; c.extrude=ext; c.offset=bold; c.resolution_u=3; o=bpy.data.objects.new('t',c); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update(); me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); bm=bmesh.new(); bm.from_mesh(me); return new(bm,name,F@M.Translation(off),0,1,20)
def grid(name,P,flip=False,solid=0,angle=60):
    bm=bmesh.new(); R=[[bm.verts.new(G(*p)) for p in r] for r in P]
    for i in range(len(R)-1):
        for j in range(len(R[0])-1):
            q=(R[i][j],R[i][j+1],R[i+1][j+1],R[i+1][j]); bm.faces.new(q[::-1] if flip else q)
    if solid: bmesh.ops.solidify(bm,geom=bm.faces[:],thickness=solid)
    return new(bm,name,M.Identity(4),0,1,angle)

# ------------------------------------------------------------------ headliner, below the roof skin
def roofy(x,z):
    h=ray(Troof,(x,1.22,z),(0,1,0)); return h[0][1] if h else None
xs=np.linspace(-.60,.60,41); front=[]
for x in xs:
    q=gl[np.abs(gl[:,0]-x)<.04]; k=q[:,1].argmax(); front.append((q[k,1],q[k,2]))
front=np.array(front); 
for _ in range(6): front[1:-1]=(front[:-2]+2*front[1:-1]+front[2:])/4
print('glass top',front[::8]); rows=[]; zr=-1.75
for s in np.linspace(0,1,56):
    r=[]
    for x,(fy,fz) in zip(xs,front):
        z=(fz+.012)*(1-s)+zr*s; y=roofy(x,z); r.append([x,np.nan if y is None else y,z])
    rows.append(r)
A=np.array(rows); Y=A[:,:,1]; print('roof hits',np.isfinite(Y).mean(), np.round(Y[::11,::10],3).tolist())
for i in range(Y.shape[0]):
    ok=np.isfinite(Y[i]); Y[i]=np.interp(xs,xs[ok],Y[i][ok]) if ok.sum()>4 else np.nan
ok=np.isfinite(Y[:,20]); 
for j in range(Y.shape[1]): c=Y[:,j]; o2=np.isfinite(c); Y[:,j]=np.interp(np.arange(len(c)),np.arange(len(c))[o2],c[o2])
for _ in range(5): Y[1:-1]=(Y[:-2]+2*Y[1:-1]+Y[2:])/4; Y[:,1:-1]=(Y[:,:-2]+2*Y[:,1:-1]+Y[:,2:])/4
drop=.014; 
for i in range(Y.shape[0]):
    s=i/(Y.shape[0]-1); e=min(1,i/5); Y[i]=Y[i]-drop*e-.004; 
    for j,x in enumerate(xs): Y[i,j]-=.05*max(0,(abs(x)-.50)/.10)**2
A[:,:,1]=Y; grid('int|headliner',A.tolist(),flip=True); HY=lambda x,z:float(np.interp(x,xs,[np.interp(-z,-A[:,j,2],A[:,j,1]) for j in range(len(xs))]))
# carry the windscreen pillar trim up into the headliner (the source mesh stops 4 cm short)
for o in src:
    if o.name!='int|headliner': continue
    b=bmesh.new(); b.from_mesh(o.data); b.transform(o.matrix_world); bmesh.ops.remove_doubles(b,verts=b.verts,dist=1e-5)
    for sx in (1,-1):
        E=[e for e in b.edges if len(e.link_faces)==1 and all(.55<v.co.x*sx<.66 and v.co.z>1.235 and .34<-v.co.y<.425 for v in e.verts)]; bm=bmesh.new(); mp={}
        def vv(v,k):
            key=(v.index,k)
            if key not in mp: c=V((v.co.x-sx*.050*k,v.co.y+.150*k,v.co.z+.075*k)); mp[key]=bm.verts.new(c)
            return mp[key]
        b.verts.index_update()
        for e in E:
            a,c=e.verts
            for k in (0,1): bm.faces.new((vv(a,k*.5),vv(c,k*.5),vv(c,k*.5+.5),vv(a,k*.5+.5)))
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces); print('pillar',sx,len(E)); new(bm,'int|headliner',M.Identity(4),0,1,60)
# sun visors
for sx in (1,-1):
    x0=sx*.335; zf=float(np.interp(x0,xs,front[:,1])); z0=zf-.105; y0=HY(x0,z0); y1=HY(x0,zf-.03); y2=HY(x0,zf-.18); up=(0,y1-y2,.15); n=(0,-.15,y1-y2); F=frame((x0,y0-.007,z0),n,up); rbox('int|headliner',F,.36,.150,.013,.018,.005); rbox('int|plastic',F,.12,.075,.002,.008,.0006,off=(0,.01,.009)); box('int|gloss',F,.05,.004,.003,.001,off=(0,-.05,.0095))
    cyl('int|plastic',frame((sx*.52,y0-.012,z0+.066),(sx,0,0),(0,1,0)),.006,.03)
tube('int|plastic',[(0,1.245,.584),(0,1.262,.590),(0,1.283,.588),(0,1.302,.578)],lambda t:.0085+.004*t,14)
# ------------------------------------------------------------------ centre console
F=frame((0,.668,.402),(0,1,-.024),(0,.024,1)); W,H=.190,.338   # local X = car right, Y = forward
for sx in (1,-1): box('int|leather',F,.012,H,.075,.005,4,off=(sx*(W/2-.002),0,-.0385))
box('int|leather',F,W,.012,.075,.005,4,off=(0,-H/2+.004,-.0385))
hol=[(-.043,.088,.0385),(.043,.088,.0385)]
rbox('int|trim',F,W+.008,H,.007,.016,.0024,cut=hol+[]); rbox('int|gloss',F,.170,.150,.0028,.010,.0009,off=(0,-.078,.0042))
for x,y,r in hol:
    ring('int|chrome',F,r-.0005,.0019,off=(x,y,.0036)); bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=False,segments=48,radius1=r*.90,radius2=r,depth=.030); bmesh.ops.reverse_faces(bm,faces=bm.faces); bmesh.ops.translate(bm,verts=bm.verts,vec=(x,y,-.0135)); new(bm,'int|plastic',F); cyl('int|plastic',F,r*.92,.002,0,48,off=(x,y,-.029))
    for i in range(3): ring('int|plastic',F,r*(.3+.2*i),.0011,off=(x,y,-.0275),n=40,m=6)
    for i in range(3): a=math.radians(90+120*i); box('int|plastic',F@M.Translation((x,y,-.010))@M.Rotation(a,4,'Z'),.006,.012,.018,.0025,3,off=(0,r-.004,0))
# selector
ring_=rbox('int|chrome',F,.062,.104,.0028,.016,.0010,off=(0,-.070,.0062)); rbox('int|plastic',F,.054,.096,.0030,.013,.0008,off=(0,-.070,.0068))
L=F@M.Translation((0,-.070,.006))@M.Rotation(math.radians(-7),4,'X')
rbox('int|leather',L,.034,.062,.036,.012,.004,off=(0,0,.016)); rbox('int|leather',L,.052,.088,.025,.0165,.0085,off=(0,.002,.0445),n=8); rbox('int|chrome',L,.0535,.0895,.0042,.0172,.0016,off=(0,.002,.0420),n=8); rbox('int|gloss',L,.036,.054,.0024,.010,.0009,off=(0,.008,.0571)); box('int|chrome',L,.030,.005,.0045,.0015,off=(0,-.028,.0560))
for i,t in enumerate(('R','N','D/S')): text('int|print',L,t,.0085,off=(0,.024-.0155*i,.0584),bold=.0002)
rbox('int|gloss',L,.003,.026,.012,.0012,.0008,off=(-.0268,.010,.0445)); text('int|print',L@M.Translation((-.0286,.010,.0445))@M.Rotation(-math.pi/2,4,'Y')@M.Rotation(-math.pi/2,4,'Z'),'P',.008)
# start button, park brake, hold, volume
B=lambda x,y:F@M.Translation((x,y,.0056))
b=B(-.062,-.040); rbox('int|chrome',b,.0330,.0330,.0036,.0075,.0010); rbox('int|gloss',b,.0285,.0285,.0050,.0060,.0012); 
for i,t in enumerate(('START','ENGINE','STOP')): text('int|printr',b,t,.0056,off=(0,.0072-.0072*i,.0027),bold=.0001)
b=B(-.062,-.084); rbox('int|chrome',b,.0330,.0230,.0036,.0055,.0010); rbox('int|gloss',b,.0285,.0185,.0050,.0042,.0012); ring('int|print',b,.0046,.00045,off=(0,0,.0026),n=32,m=6); text('int|print',b,'P',.0062,off=(0,0,.0026))
b=B(-.062,-.118); rbox('int|chrome',b,.0330,.0230,.0036,.0055,.0010); rbox('int|gloss',b,.0285,.0185,.0050,.0042,.0012); text('int|print',b,'AUTO HOLD',.0046,off=(0,0,.0026))
b=B(.062,-.052); ring('int|chrome',b,.0195,.0014,off=(0,0,.0010)); bm=bmesh.new(); n=72; bmesh.ops.create_cone(bm,cap_ends=True,segments=n*2,radius1=.0165,radius2=.0158,depth=.015)
for v in bm.verts:
    r=math.hypot(v.co.x,v.co.y)
    if r>.01: a=round(math.atan2(v.co.y,v.co.x)/(math.pi/n)); k=1-.035*(a%2); v.co.x*=k; v.co.y*=k
bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,.0085)); new(bm,'int|chrome',b,0,1,25); cyl('int|gloss',b,.0128,.0012,.0004,48,off=(0,0,.0162)); text('int|print',b,'VOL',.0052,off=(0,0,.0169)); box('int|printr',b,.0012,.0040,.0006,.0002,1,off=(0,.0098,.0169))
b=B(.062,-.100); rbox('int|chrome',b,.0330,.0230,.0036,.0055,.0010); rbox('int|gloss',b,.0285,.0185,.0050,.0042,.0012); text('int|print',b,'RS MODE',.0050,off=(0,0,.0026))
for sx in (1,-1): tube('int|amb',[(sx*.0945,.6725+.024*(z-.402),z) for z in np.linspace(.245,.558,12)],.0012,8)
# ------------------------------------------------------------------ air vents on the dash blade
# the glossy blade is almost planar in section: fit z(x,y) on clean hits so nothing snaps to the screens below
_X=np.linspace(-.70,.70,141); _Z=[]
for x in _X:
    q=[h[0][2] for yy in (.970,.977,.984) for h in [ray(Tscr,(x,yy,.60),(0,0,1))] if h]; _Z.append(np.mean(q) if q else np.nan)
_Z=np.array(_Z); 
def Z(x,y):
    side=(_X<.20) if x<.20 else (_X>.55); k=side&np.isfinite(_Z); return float(np.interp(x,_X[k],_Z[k]))-(y-.977)*.27
def vent(x0,x1,ys,knob):
    if x0>x1: x0,x1=x1,x0
    n=30; X=np.linspace(x0,x1,n); hh=ys[1]-ys[0]; P=lambda x,y,d:(x,y+d*.26,Z(x,y)-d)
    grid('int|plastic',[[P(x,y,.0006) for x in X] for y in np.linspace(ys[0],ys[1],4)],flip=True)
    def slat(y,th,dep,name,d0,ins=0):
        prof=[(d0,-th*.5),(d0+dep*.8,-th*.5),(d0+dep*.96,-th*.25),(d0+dep,0),(d0+dep*.96,th*.25),(d0+dep*.8,th*.5),(d0,th*.5)]; bm=bmesh.new(); XX=np.linspace(x0+ins,x1-ins,n); RR=[[bm.verts.new(G(*[a+b for a,b in zip(P(x,y,q[0]),(0,q[1]-q[0]*.10,0))])) for q in prof] for x in XX]
        for i in range(n-1):
            for j in range(len(prof)-1): bm.faces.new((RR[i][j],RR[i][j+1],RR[i+1][j+1],RR[i+1][j]))
        bm.faces.new(RR[0]); bm.faces.new(RR[-1][::-1]); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); new(bm,name,M.Identity(4),0,1,50)
    for k in (.12,.31,.69,.88): slat(ys[0]+hh*k,.0013,.0066,'int|gloss',.0008,.0012)
    slat(ys[0]+hh*.5,.0016,.0074,'int|chrome',.0008,.0012)
    F2=frame(P(knob,ys[0]+hh*.5,.0088),(0,.25,-1),(0,1,0)); rbox('int|gloss',F2,.020,.0066,.006,.0028,.0012); box('int|chrome',F2,.016,.0010,.0008,.0003,1,off=(0,0,.0032))
    loop=[(x,ys[1]) for x in X]+[(x1,y) for y in np.linspace(ys[1],ys[0],6)[1:-1]]+[(x,ys[0]) for x in X[::-1]]+[(x0,y) for y in np.linspace(ys[0],ys[1],6)[1:-1]]; loop.append(loop[0]); tube('int|gloss',[P(x,y,.0030) for x,y in loop],.0014,8); tube('int|chrome',[P(x,y,.0043) for x,y in loop],.00055,6)
Yv=(.9600,.9960)
vent(.156,.036,Yv,.096); vent(-.004,-.146,Yv,-.075); vent(-.516,-.660,Yv,-.588); vent(.588,.662,Yv,.625)
for x in (.0225,.0100):   # ribbed thumbwheels between the centre vents
    F2=frame((x,.978,Z(x,.978)+.0060),(1,0,0),(0,1,0)); bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=60,radius1=.0115,radius2=.0115,depth=.0060)
    for v in bm.verts:
        a=round(math.atan2(v.co.y,v.co.x)/(math.pi/30)); k=1-.05*(a%2); v.co.x*=k; v.co.y*=k
    new(bm,'int|metalp',F2,0,1,20)
tube('int|amb',[(x,.9530,Z(x,.9530)-.0008) for x in np.linspace(-.40,-.690,28)],.0010,8)
# ------------------------------------------------------------------ steering column: paddles (turn with the wheel) and stalks
C=(.375,.944,.502); N=(0,.383,-.924); U=(0,.924,.383); F=frame(C,N,U)
def poly(name,F,pts,d,bev,off):
    bm=bmesh.new(); f=bm.faces.new([bm.verts.new((x,y,-d/2)) for x,y in pts]); e=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,verts=[v for v in e['geom'] if isinstance(v,bmesh.types.BMVert)],vec=(0,0,d)); bmesh.ops.translate(bm,verts=bm.verts,vec=off); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return new(bm,name,F,bev,2)
for sx in (1,-1):
    P=[(.060,.012),(.082,.052),(.118,.074),(.146,.072),(.152,.050),(.148,.010),(.140,-.026),(.118,-.040),(.090,-.026),(.062,-.012)]; P=[(sx*x,y) for x,y in P]; P=P if sx>0 else P[::-1]
    poly('steer|chrome',F,P,.0042,.0014,(0,.012,-.040)); text('steer|print',F,'+' if sx>0 else '−',.020,off=(sx*.133,.052,-.0375),bold=.0006)
    box('steer|plastic',F,.030,.020,.016,.004,2,off=(sx*.062,.012,-.043))
rbox('steer|gloss',F,.030,.0125,.0022,.003,.0006,off=(0,-.139,.0130)); text('steer|print',F,'RS',.0105,off=(.0035,-.1392,.0143),bold=.0003); poly('steer|printr',F,[(-.0125,-.1435),(-.0085,-.1435),(-.0062,-.1350),(-.0102,-.1350)],.0004,0,(0,0,.0143))
for sx,sy in ((1,.012),(-1,.012)):   # +x = car left: indicator; right: wipers
    a=np.array((C[0]+sx*.040,.905,.575)); c=np.array((C[0]+sx*.185,.950,.560)); pts=[tuple(a+(c-a)*t+np.array((0,.010*math.sin(math.pi*t),0))) for t in np.linspace(0,1,14)]
    tube('int|plastic',pts,lambda t:.0085-.0015*t+(.0022 if t>.72 else 0),16); d=c-a; F2=frame(tuple(a+d*.74+np.array((0,.007,0))),tuple(d),(0,1,0)); ring('int|chrome',F2,.0088,.0012,n=32,m=8)
# ------------------------------------------------------------------ pedals and mats
for x,y,z,w,h,t in ((.352,.475,.880,.082,.058,50),(.236,.440,.905,.050,.150,58),(.520,.430,.900,.070,.190,56)):
    a=math.radians(t); F=frame((x,y,z),(0,math.sin(a)*.75,-math.cos(a)-.35),(0,1,.5)); rbox('int|metalp',F,w,h,.006,.010,.0018); n=max(2,int(w/.020)); m=max(2,int(h/.024))
    for i in range(n):
        for j in range(m): cyl('int|plastic',F,.0052,.0030,.0012,16,off=((i-(n-1)/2)*.019,(j-(m-1)/2)*.0225,.0040))
    if x<.5: tube('int|plastic',[(x,y-.01,z+.012),(x,y+.05,z+.055),(x,y+.13,z+.09)],.008)
for sx in (1,-1):
    F=frame((sx*.385,.3275,.575),(0,1,0),(0,0,1)); rbox('int|carpet',F,.43,.58,.009,.045,.004); w,h,r=.418,.568,.040; pts=[]
    for cx,cy,a0 in ((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
        for i in range(7): a=math.radians(a0+15*i); pts.append((cx+r*math.cos(a),cy+r*math.sin(a)))
    pts.append(pts[0]); pts.append(pts[1]); tube('int|stitch',[(sx*.385-p[0],.3325,.575+p[1]) for p in pts],.0014,6)
    rbox('int|gloss',F,.060,.022,.003,.004,.0008,off=(0,-.225,.0055)); text('int|print',F,'RS 6',.0150,off=(0,-.2255,.0072),bold=.0003)
# ------------------------------------------------------------------ front door hardware
for sx in (1,-1):
    D=lambda y,z:ray(Tall,(sx*.60,y,z),(sx,0,0))
    h=D(.842,.505) or D(.85,.45); n=tuple(-sx*abs(h[1][0]) if i==0 else h[1][i]*(1 if h[1][0]*sx<0 else -1) for i in range(3)); F=frame(h[0],n,(0,1,0)); fw=1 if (F.to_3x3()@V((1,0,0))).y<0 else -1
    rbox('int|gloss',F,.128,.046,.004,.010,.0012,off=(0,0,.0010)); rbox('int|chrome',F,.104,.019,.0085,.0075,.0032,off=(-fw*.006,.002,.0085)); box('int|print',F,.0016,.007,.0004,.0001,1,off=(fw*.052,.002,.0033))
    zz=.405; q=ray(Tall,(sx*.690,.84,zz),(0,-1,0)); print('armrest',sx,q)
    if q and q[0][1]>.62:
        n=q[1] if q[1][1]>0 else tuple(-v for v in q[1]); F=frame(q[0],n,(0,0,1)); rbox('int|gloss',F,.066,.150,.007,.009,.0020,off=(0,0,.0025))
        for i in range(2 if sx>0 else 1):
            for j in range(2 if sx>0 else 1):
                K=F@M.Translation(((i-.5)*.030 if sx>0 else 0,.012+j*.038,.0065))@M.Rotation(math.radians(9),4,'X'); rbox('int|plastic',K,.0215,.030,.0070,.0040,.0018); box('int|chrome',K,.0190,.0018,.0010,.0004,1,off=(0,.0115,.0036))
        cyl('int|chrome',F,.0085,.006,.0015,32,off=(0,-.040,.0070)); cyl('int|gloss',F,.0066,.0066,.0012,32,off=(0,-.040,.0072))
    h=D(.500,.640)
    if h:
        n=tuple(v*(1 if h[1][0]*sx<0 else -1) for v in h[1]); F=frame(h[0],n,(0,1,0)); R0=.082; ring('int|chrome',F,R0,.0022,off=(0,0,.0022),n=80); bm=bmesh.new(); rs=[]
        for i in range(13):
            r=R0*i/12; zc=.0035+.006*(1-(i/12)**2); rs.append([bm.verts.new((r*math.cos(a),r*math.sin(a),zc)) for a in [2*math.pi*j/72 for j in range(72)]] if i else [bm.verts.new((0,0,zc))])
        for j in range(72): bm.faces.new((rs[0][0],rs[1][j],rs[1][(j+1)%72]))
        for i in range(1,12):
            for j in range(72): bm.faces.new((rs[i][j],rs[i+1][j],rs[i+1][(j+1)%72],rs[i][(j+1)%72]))
        new(bm,'int|perf',F,0,1,60); rbox('int|gloss',F,.030,.009,.0016,.002,.0004,off=(0,-.058,.0072)); text('int|print',F,'3D SOUND',.0050,off=(0,-.0582,.0082))
    pts=[]
    for z in np.linspace(.02,.62,26):
        h=D(.8925,z)
        if h and abs(h[0][0])>.70: pts.append((h[0][0]-sx*.0022,h[0][1],z))
    print('door light',sx,len(pts)); 
    if len(pts)>4:
        a=np.array(pts); 
        for _ in range(4): a[1:-1,0]=(a[:-2,0]+2*a[1:-1,0]+a[2:,0])/4
        tube('int|amb',[tuple(p) for p in a],.0012,8)
# ------------------------------------------------------------------ join by name, export
for o in src: bpy.data.objects.remove(o)
by={}
for o in OUT: by.setdefault(o.data.name.split('.')[0],[]).append(o)
for k,l in by.items():
    bpy.ops.object.select_all(action='DESELECT'); 
    for o in l: o.select_set(True)
    bpy.context.view_layer.objects.active=l[0]; 
    if len(l)>1: bpy.ops.object.join()
    o=bpy.context.view_layer.objects.active; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True); o.name=k; o.data.name=k; print(k,sum(len(p.vertices)-2 for p in o.data.polygons))
for o in [o for o in bpy.data.objects if o.type!='MESH']: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=S+'blend/rs6_cabin.glb',export_format='GLB',export_texcoords=False,export_animations=False,export_yup=True)
bpy.ops.wm.save_as_mainfile(filepath=S+'blend/rs6_cabin.blend')
