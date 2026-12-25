# Pedestrians, step 1 of 2: reads the Microsoft Rocketbox avatars and animations (MIT licence, github.com/microsoft/Microsoft-Rocketbox), relaxes the hands,
# reduces the skeleton to the 22 bones the game animates, packs the three textures of each person in one atlas and samples the animations.
#   python3 tools/assets/people.py <folder with Assets/> <empty output folder>        then tools/assets/people.mjs (levels of detail, .glb)
# Needs bpy 5, numpy, Pillow. Axes of the output: x to the left of the person, y up, z forward, metres.
import bpy, sys, glob, json, os
import numpy as np
from PIL import Image, ImageDraw
SRC, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
# name, sex, then the clothes that may change colour: (hue centre, hue width, least saturation, least value) read on the body texture, or None
PEOPLE = [('Female_Adult_03', 'f', (290, 40, .35, .10)), ('Female_Adult_17', 'f', (145, 40, .18, .12)), ('Female_Adult_02', 'f', None), ('Female_Party_02', 'f', None), ('Male_Adult_08', 'm', (208, 14, .20, .38)), ('Male_Adult_14', 'm', None), ('Male_Adult_01', 'm', None), ('Male_Adult_03', 'm', None)]
B = 'Bip01 '; CORE = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [f'{s} {n}' for s in 'LR' for n in ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0')]; IDX = {n: i for i, n in enumerate(CORE)}
CLIPS = [('walk', 'walk_neutral_01', 1), ('stroll', 'walk_stroll_01', 1), ('idle', 'idle_neutral_02', 3), ('talk', 'gestic_talk_neutral_01', 2)]
AX = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # Blender's axes to the game's

def load(f): bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.wm.fbx_import(filepath=f); return [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
def ortho(m): u, _, v = np.linalg.svd(m); return u @ v
def quat(m):  # rotation matrices (n,3,3) to x y z w
    q = np.zeros((len(m), 4))
    for i, r in enumerate(m):
        t = np.trace(r)
        if t > 0: s = np.sqrt(t + 1) * 2; q[i] = [(r[2, 1] - r[1, 2]) / s, (r[0, 2] - r[2, 0]) / s, (r[1, 0] - r[0, 1]) / s, s / 4]
        else:
            k = int(np.argmax(np.diag(r))); a, b = (k + 1) % 3, (k + 2) % 3; s = np.sqrt(max(1e-12, 1 + r[k, k] - r[a, a] - r[b, b])) * 2; q[i, k] = s / 4; q[i, a] = (r[a, k] + r[k, a]) / s; q[i, b] = (r[b, k] + r[k, b]) / s; q[i, 3] = (r[b, a] - r[a, b]) / s
    return q
def poses(a, rest=False):  # world position and rotation of every bone, game axes
    W = np.array(a.matrix_world); P, R = {}, {}
    for b in (a.data.bones if rest else a.pose.bones): m = W @ np.array(b.matrix_local if rest else b.matrix); P[b.name] = AX @ m[:3, 3]; R[b.name] = ortho(AX @ m[:3, :3])
    return P, R

# ---- animations: rotation of each bone in the axes of the file, height and sway of the pelvis, travel per cycle
anim, meta, hands = {}, {}, {}
for sex in 'fm':
    rows, hips, clips = [], [], {}
    for name, f, step in CLIPS:
        path = glob.glob(f'{SRC}/Assets/Animations/*/{sex}_{f}.max.fbx')[0]; a = load(path); r = bpy.data.actions[0].frame_range; n = int(r[1] - r[0]); _, Rr = poses(a, True); Pr = poses(a, True)[0]; first = len(rows); T = []
        times = [min(i * step, n) for i in range(-(-n // step) + 1)]
        for t in times:
            bpy.context.scene.frame_set(int(r[0]) + t); P, R = poses(a); rows.append([R[B + k] for k in CORE]); T.append(P[B + 'Pelvis'])
            if name == 'idle' and t == 0: hands[sex] = R
        T = np.array(T); T0 = T[0].copy(); go = T[-1, 2] - T[0, 2]; T[:, 2] -= T0[2] + go * np.array(times) / n; T[:, 0] -= T[:, 0].mean(); leg = sum(np.linalg.norm(Pr[B + 'L ' + p] - Pr[B + 'L ' + q]) for p, q in (('Thigh', 'Calf'), ('Calf', 'Foot'))); hips += list(T); clips[name] = dict(row=first, n=len(times) - 1, sec=round(n / 30, 4), go=round(float(go), 4), leg=round(float(leg), 4)); print(sex, name, clips[name])
    q = quat(np.array(rows).reshape(-1, 3, 3)).reshape(len(rows), len(CORE), 4)
    for i in range(1, len(q)): s = np.sign((q[i] * q[i - 1]).sum(1, keepdims=True)); s[s == 0] = 1; q[i] *= s
    anim[sex] = (q, np.array(hips)); meta[sex] = dict(rows=len(q), clips=clips)

def fill(im, mask):  # colours spread into the empty parts of an atlas, so that small mips never pick up black
    im = im.astype(np.float32); lv = [(im * mask[..., None], mask.astype(np.float32))]
    while min(lv[-1][1].shape) > 1: c, w = lv[-1]; h, k = c.shape[0] // 2, c.shape[1] // 2; lv.append((c.reshape(h, 2, k, 2, -1).sum((1, 3)), w.reshape(h, 2, k, 2).sum((1, 3))))
    up = lv[-1][0] / np.maximum(lv[-1][1], 1e-6)[..., None]
    for c, w in lv[-2::-1]: up = up.repeat(2, 0).repeat(2, 1); k = np.clip(w, 0, 1)[..., None]; up = c / np.maximum(w, 1e-6)[..., None] * k + up * (1 - k)
    return np.where(mask[..., None] > .5, im, up)
ZONE = {'body': (0, 0, 1024, 1024), 'head': (1024, 0, 1024, 672), 'opacity': (1024, 672, 1024, 352)}  # x y w h in a 2048 x 1024 atlas
far = Image.new('RGBA', (1024, 1024)); people = []
for pi, (name, sex, dye) in enumerate(PEOPLE):
    d = f'{SRC}/Assets/Avatars/Adults/{name}'; a = load(f'{d}/Export/{name}.fbx'); ob = [o for o in bpy.data.objects if o.type == 'MESH'][0]; me = ob.data; P0, R0 = poses(a, True)
    M = np.array(ob.matrix_world); co = np.array([v.co for v in me.vertices]); co = (AX @ (co @ M[:3, :3].T + M[:3, 3]).T).T; names = [g.name for g in ob.vertex_groups]; par = {b.name: b.parent.name if b.parent else None for b in a.data.bones}
    # hands: the fingers of the avatar are straight; they take the bend of a person at rest, relative to the hand, before joining the bone of the hand
    Rh = hands[sex]; D, J = {}, {}
    for s in 'LR':
        h = f'{B}{s} Hand'; Dh = Rh[h] @ R0[h].T; D[h] = np.eye(3); J[h] = P0[h]
        for b in a.data.bones:
            if f' {s} Finger' in b.name and 'Nub' not in b.name: D[b.name] = Dh.T @ Rh[b.name] @ R0[b.name].T; p = par[b.name]; J[b.name] = J[p] + D[p] @ (P0[b.name] - P0[p])
    def core(n):
        while n and n[len(B):] not in IDX: n = par.get(n)
        return IDX[n[len(B):]] if n else 0
    W = np.zeros((len(co), len(CORE))); pos = np.zeros_like(co); rot = np.zeros((len(co), 3, 3)); tot = np.zeros(len(co))
    for v in me.vertices:
        for g in v.groups:
            n = names[g.group]; w = g.weight
            if w <= 0: continue
            W[v.index, core(n)] += w; tot[v.index] += w; R = D.get(n, np.eye(3)); rot[v.index] += w * R; pos[v.index] += w * (R @ (co[v.index] - P0[n]) + J[n] if n in D else co[v.index])
    lost = tot == 0; pos[lost] = co[lost]; rot[lost] = np.eye(3); W[lost, IDX['Head']] = 1; tot[lost] = 1; pos /= tot[:, None]; W /= tot[:, None]  # a few strands of hair have no bone
    # corners: one line per triangle corner, welded in step 2
    me.calc_loop_triangles(); uvl = me.uv_layers[0].data; zone = [next(z for z in ZONE if z in m.name) for m in me.materials]; N3 = np.linalg.inv(M[:3, :3]).T; V, F, K = [], {}, []; draw = {z: Image.new('L', (1024, 1024)) for z in ZONE}; tri = []
    for t in me.loop_triangles:
        z = zone[t.material_index]; uv = [tuple(uvl[l].uv) for l in t.loops]; cu = np.mean(uv, 0)
        if z == 'head' and cu[0] < .21 and cu[1] < .36: continue  # inside of the mouth: never seen
        ImageDraw.Draw(draw[z]).polygon([(u % 1 * 1024, (1 - v % 1) * 1024) for u, v in uv], fill=255, outline=255); x, y, w, h = ZONE[z]; c = []
        for l, vi, n, (u, v) in zip(t.loops, t.vertices, t.split_normals, uv):
            n = AX @ (N3 @ np.array(n)); n = rot[vi] @ n; n /= np.linalg.norm(n) or 1; b = np.argsort(-W[vi])[:4]; ww = W[vi][b]; ww = ww / ww.sum(); c.append([*pos[vi], *n, (x + np.clip(u, .001, .999) * w) / 2048, (y + (1 - np.clip(v, .001, .999)) * h) / 1024, *b, *ww])
        tri.append((z, c))
    tri.sort(key=lambda t: t[0] == 'opacity'); np.array([c for _, c in tri], np.float32).tofile(f'{OUT}/{name}.tri'); solid = sum(z != 'opacity' for z, _ in tri)
    # atlas
    T = lambda k, m='RGB', s=(1024, 1024): (lambda f: Image.open(f[0]).convert(m).resize(s, Image.LANCZOS) if f else None)(glob.glob(f'{d}/Textures/*_{k}.tga')); col = np.zeros((1024, 2048, 4), np.float32); nor = np.zeros((1024, 2048, 4), np.float32)
    for z, (x, y, w, h) in ZONE.items():
        if z not in zone: col[y:y + h, x:x + w] = 0; nor[y:y + h, x:x + w] = [128, 128, 40, 0]; continue
        m = np.asarray(draw[z].resize((1024, 1024))) > 0; im = np.asarray(T(z + '_color', 'RGBA')).astype(np.float32); al = im[..., 3] / 255 if z == 'opacity' else np.ones(m.shape); keep = m & (al > .3); rgb = fill(im[..., :3], keep.astype(np.float32)); al = np.where(m, al, 0) if z == 'opacity' else al
        g = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).astype(np.uint8)).resize((w, h), Image.LANCZOS); col[y:y + h, x:x + w] = np.asarray(g)
        nm, sp = T(z + '_normal'), T(z + '_specular'); o = np.zeros((1024, 1024, 4), np.float32); o[..., :3] = [128, 128, 40]
        if nm: o[..., :2] = np.asarray(nm)[..., :2]
        if sp: o[..., 2] = np.asarray(sp).mean(2)
        if z == 'body' and dye:
            q = np.asarray(Image.fromarray(im[..., :3].astype(np.uint8)).convert('HSV')).astype(np.float32); hue = np.abs((q[..., 0] / 255 * 360 - dye[0] + 180) % 360 - 180); k = (hue < dye[1]) & (q[..., 1] / 255 > dye[2]) & (q[..., 2] / 255 > dye[3]); from PIL import ImageFilter; k = Image.fromarray((k * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.2)); o[..., 3] = np.asarray(k)
        for c in range(4): nor[y:y + h, x:x + w, c] = np.asarray(Image.fromarray(o[..., c]).resize((w, h), Image.BOX))
    dyed = nor[..., 3] / 255; nor[..., 3] = 128 + nor[..., 3] * 127 / 255  # the mask never reaches zero: a transparent pixel may lose its colour on the way
    C = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)); C.save(f'{OUT}/people_{pi}_c.webp', quality=90, alpha_quality=90, method=6); N = Image.fromarray(np.clip(nor, 0, 255).astype(np.uint8)).resize((1024, 512), Image.BOX); N.save(f'{OUT}/people_{pi}_n.webp', quality=92, alpha_quality=80, method=6, exact=True); S = C.convert('RGB').resize((512, 256), Image.LANCZOS); S.putalpha(N.split()[3].resize((512, 256), Image.BOX)); far.paste(S, (pi % 2 * 512, pi // 2 * 256))
    lum = None
    if dye: k = dyed[:1024, :1024]; lin = (col[:1024, :1024, :3] / 255) ** 2.2 @ [.2126, .7152, .0722]; lum = round(float((lin * k).sum() / k.sum()), 4)
    people.append(dict(name=name, sex=sex, tris=len(tri), solid=solid, lum=lum, bones=[[round(float(v), 5) for v in P0[B + k]] for k in CORE], rest=[[round(float(v), 6) for v in q] for q in quat(np.array([R0[B + k] for k in CORE]))])); print(name, len(tri), solid, 'height', round(float(pos[:, 1].max()), 3), 'lum', lum, 'dyed', round(float((dyed > .5).mean()), 3), flush=True)
far.save(f'{OUT}/people_far.webp', quality=90, alpha_quality=80, method=6, exact=True)
par = [-1 if k == 'Pelvis' else IDX[p] for k, p in [(k, {'Spine': 'Pelvis', 'Spine1': 'Spine', 'Spine2': 'Spine1', 'Neck': 'Spine2', 'Head': 'Neck'}.get(k) or {'Clavicle': 'Neck', 'UpperArm': k[:2] + 'Clavicle', 'Forearm': k[:2] + 'UpperArm', 'Hand': k[:2] + 'Forearm', 'Thigh': 'Spine', 'Calf': k[:2] + 'Thigh', 'Foot': k[:2] + 'Calf', 'Toe0': k[:2] + 'Foot'}.get(k[2:], 'Pelvis')) for k in CORE]]
head = json.dumps(dict(bones=CORE, parent=par, anim=meta, people=people), separators=(',', ':')).encode(); head += b' ' * (-(len(head) + 4) % 4)
with open(f'{OUT}/people.bin', 'wb') as f:  # length of the header, header, then for each sex: rotations (int16 x4) and pelvis (int16 x3, 0.1 mm), row by row
    f.write(np.uint32(len(head)).tobytes()); f.write(head)
    for sex in 'fm': q, h = anim[sex]; f.write(np.round(np.concatenate([q.reshape(len(q), -1) * 32767, h * 10000, np.zeros((len(q), 1))], 1)).astype(np.int16).tobytes())
print('done', os.path.getsize(f'{OUT}/people.bin'))
