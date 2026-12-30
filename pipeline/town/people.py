# People for the town, cut down from the avatars and motions of Microsoft Rocketbox
# (https://github.com/microsoft/Microsoft-Rocketbox, MIT License, Copyright (c) 2020 Microsoft).
#   blender -b -noaudio -P pipeline/town/people.py -- <raw> <work> clips
#   blender -b -noaudio -P pipeline/town/people.py -- <raw> <work> <avatar> [avatar ...]
# <raw> holds <avatar>/<avatar>.fbx and motion/*.fbx. Writes one .npz each; people_sheet.py packs them.
# Out: metres, x to the left, y up, z ahead, origin on the ground below the pelvis.
import bpy, os, sys
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'L Clavicle', 'L UpperArm', 'L Forearm', 'L Hand', 'R Clavicle', 'R UpperArm', 'R Forearm', 'R Hand', 'L Thigh', 'L Calf', 'L Foot', 'L Toe0', 'R Thigh', 'R Calf', 'R Foot', 'R Toe0']
PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20]
FINGERS = [s + ' Finger' + f for s in 'LR' for a in '01234' for f in (a, a + '1', a + '2')]
# Motions: file, first of every how many frames, and how many samples (0: the whole loop).
CLIPS = [('walkM1', 'm_walk_neutral_01', 1, 0), ('walkM2', 'm_walk_neutral_02', 1, 0), ('slowM', 'm_walk_slow_01', 1, 0), ('walkF1', 'f_walk_neutral_01', 1, 0), ('walkF2', 'f_walk_neutral_02', 1, 0), ('slowF', 'f_walk_slow_01', 1, 0), ('run', 'm_run_neutral', 1, 0),
         ('restM', 'm_idle_neutral_01', 5, 0), ('restF', 'f_idle_neutral_02', 5, 0), ('lookM', 'm_idle_look_around_01', 4, 0), ('lookF', 'f_idle_look_around_01', 4, 0), ('textM', 'm_cell_phone_textmessage', 5, 48), ('textF', 'f_cell_phone_textmessage', 5, 48)]
LEVELS = [6000, 1700, 420]
GAME = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)          # Blender's axes to the game's

raw, work, *names = sys.argv[sys.argv.index('--') + 1:]
os.makedirs(work, exist_ok=True)


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path, use_anim=True, ignore_leaf_bones=False)
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def prefix(arm): return next(b.name for b in arm.data.bones if b.name.endswith(' Pelvis'))[:-6]


def split(m):
    m = np.array(m); r = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
    return GAME @ r, GAME @ m[:3, 3]


def quat(r):
    q = Matrix(r.tolist()).to_quaternion(); return np.array([q.x, q.y, q.z, q.w])


def clips():
    out = {}
    for name, file, step, count in CLIPS:
        arm = load(os.path.join(raw, 'motion', file + '.max.fbx')); pre = prefix(arm); sc = bpy.context.scene; f0, f1 = (int(round(v)) for v in arm.animation_data.action.frame_range)
        frames = list(range(f0, f1, step)) if not count else [f0 + step * i for i in range(count)]
        def at(f, bones):
            sc.frame_set(f); w = arm.matrix_world; g = [split(w @ arm.pose.bones[pre + b].matrix) for b in bones]; return np.array([r for r, _ in g]), np.array([p for _, p in g])
        rest = split(arm.matrix_world @ arm.data.bones[pre + 'Pelvis'].matrix_local)[1][1]; R, P = zip(*(at(f, BONES) for f in frames)); R = np.array(R); P = np.array(P); end = at(f1, BONES)[1]
        # How still do the joints sit in their parents? The thighs hang from the pelvis, the collar bones from the chest.
        slip = 0
        for i, p in enumerate(PARENT):
            if p < 0: continue
            o = np.einsum('fji,fj->fi', R[:, p], P[:, i] - P[:, p]); slip = max(slip, np.abs(o - o.mean(0)).max())
        stride = 0 if count or step > 1 else end[0, 2] - P[0, 0, 2]; k = np.arange(len(frames)) * step / (f1 - f0)
        root = P[:, 0].copy(); root[:, 2] -= stride * k; root[:, 2] -= root[:, 2].mean() if stride else 0; root[:, 1] /= rest; Q = np.array([[quat(R[f, b]) for b in range(len(BONES))] for f in range(len(frames))])
        for f in range(1, len(Q)): s = np.sign((Q[f] * Q[f - 1]).sum(1)); Q[f] *= np.where(s == 0, 1, s)[:, None]
        out[name + '.q'] = Q; out[name + '.root'] = root; out[name + '.info'] = np.array([30 / step, stride, 1 if count else 0, rest])
        if name in ('walkM1', 'walkF1'):          # hands half closed, as they hang
            Rf, _ = at(f0, FINGERS); Rh, _ = at(f0, ['L Hand', 'R Hand']); out['fingers' + name[4]] = np.array([Rh[0 if b[0] == 'L' else 1].T @ Rf[i] for i, b in enumerate(FINGERS)])
        print('CLIP %-7s %3d frames, stride %.2f m, pelvis %.3f m, joints move %.1f mm' % (name, len(frames), stride, rest, slip * 1000))
    np.savez(os.path.join(work, 'clips.npz'), **out)


def avatar(name):
    hands = np.load(os.path.join(work, 'clips.npz'))['fingers' + ('F' if 'Female' in name else 'M')]
    arm = load(os.path.join(raw, name, name + '.fbx')); pre = prefix(arm); ob = next(o for o in bpy.data.objects if o.type == 'MESH'); me = ob.data; mats = [m.name.lower() for m in me.materials]
    bind = {b.name[len(pre):]: split(arm.matrix_world @ b.matrix_local) for b in arm.data.bones}; up = {b.name[len(pre):]: b.parent.name[len(pre):] if b.parent else None for b in arm.data.bones}
    n = len(me.vertices); v = np.empty(n * 3); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3); w = np.array(ob.matrix_world); v = (v @ w[:3, :3].T + w[:3, 3]) @ GAME.T
    # Weights of every joint; the small ones are handed on to the 22 that move.
    group = [g.name[len(pre):] for g in ob.vertex_groups]; full = np.zeros((n, len(group)))
    for i, q in enumerate(me.vertices):
        for g in q.groups: full[i, g.group] = g.weight
    full /= np.maximum(full.sum(1), 1e-6)[:, None]
    new = {}
    for i, f in enumerate(FINGERS):
        if f not in bind: continue
        p = up[f]; Rp, tp = new.get(p, bind[p]); Rb, tb = bind[f]; Rh = bind[f[0] + ' Hand'][0]; R = Rh @ hands[i]; new[f] = (R, tp + Rp @ bind[p][0].T @ (tb - bind[p][1]))
    moved = np.zeros_like(v)
    for j, g in enumerate(group):
        if g in new: R, t = new[g]; Rb, tb = bind[g]; D = R @ Rb.T; moved += full[:, j:j + 1] * ((v - tb) @ D.T + t)
        else: moved += full[:, j:j + 1] * v
    v = moved
    def home(g):
        while g not in BONES: g = up[g] if g != 'Bip01' and up.get(g) else 'Pelvis'
        return BONES.index(g)
    slim = np.zeros((n, len(BONES)))
    for j, g in enumerate(group): slim[:, home(g)] += full[:, j]
    # Work in the game's axes from here on.
    ob.modifiers.clear(); ob.parent = None; ob.matrix_world = Matrix.Identity(4); me.vertices.foreach_set('co', v.ravel()); ob.vertex_groups.clear()
    for b in BONES: ob.vertex_groups.new(name=b)
    for i in range(n):
        for b in np.nonzero(slim[i] > .004)[0]: ob.vertex_groups[int(b)].add([i], float(slim[i, b]), 'REPLACE')
    for p in me.polygons: p.use_smooth = True
    if me.has_custom_normals: bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.mesh.customdata_custom_splitnormals_clear()
    uv0 = me.uv_layers[0]; kind = np.array([1 if 'glasses' in m else 2 if 'opacity' in m else 1 if 'head' in m else 0 for m in mats]); glass = [i for i, m in enumerate(mats) if 'glasses' in m]
    # Nobody opens his mouth here: tongue, teeth and gums go. They sit in the lower left corner of the head's drawing.
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); lay = bm.loops.layers.uv[0]; gone = [f for f in bm.faces if kind[f.material_index] == 1 and f.material_index not in glass and all(l[lay].uv.x < .175 and l[lay].uv.y < .42 for l in f.loops) or f.material_index in glass]
    bmesh.ops.delete(bm, geom=gone, context='FACES'); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.update()
    tris = len(me.polygons); ref = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('normal', ref); ref = ref.reshape(-1, 3); co = np.array([q.co for q in me.vertices]); faces = [tuple(p.vertices) for p in me.polygons]; tree = BVHTree.FromPolygons([tuple(c) for c in co], faces)
    out = {'bindQ': np.array([quat(bind[b][0]) for b in BONES]), 'bindP': np.array([bind[b][1] for b in BONES]), 'height': np.array(co[:, 1].max()), 'mats': np.array(mats), 'grip': np.array([bind[s + ' Finger' + f][1] for s in 'LR' for f in '20'])}          # root of the middle finger and of the thumb
    # Keep faces and hands fine; feet go first.
    keep = ob.vertex_groups.new(name='coarse'); feet = [BONES.index(b) for b in ('L Foot', 'R Foot', 'L Toe0', 'R Toe0')]; fine = [BONES.index(b) for b in ('Head', 'L Hand', 'R Hand')]
    for q in me.vertices:
        k = sum(g.weight for g in q.groups if g.group in feet); h = sum(g.weight for g in q.groups if g.group in fine); keep.add([q.index], max(0., min(1., .6 + .4 * k - .5 * h)), 'REPLACE')
    for level, goal in enumerate(LEVELS):
        ob.modifiers.clear()
        if goal < tris: d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = goal / tris; d.use_collapse_triangulate = True; d.vertex_group = 'coarse'; d.vertex_group_factor = 1.2 if level == 0 else .8
        dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); m = ev.to_mesh(); m.calc_loop_triangles(); uv = m.uv_layers[0].data
        P = np.array([q.co for q in m.vertices]); W = np.zeros((len(P), len(BONES)))
        for i, q in enumerate(m.vertices):
            for g in q.groups:
                if g.group < len(BONES): W[i, g.group] = g.weight
        N = np.empty_like(P)
        for i, q in enumerate(m.vertices):          # shading of the full model
            p, _, f, _ = tree.find_nearest(q.co); a, b, c = (co[k] for k in faces[f]); e, g, h = b - a, c - a, np.array(p) - a; d00, d01, d11, d20, d21 = e @ e, e @ g, g @ g, h @ e, h @ g; den = d00 * d11 - d01 * d01 or 1; s = (d11 * d20 - d01 * d21) / den; t = (d00 * d21 - d01 * d20) / den; nn = ref[faces[f][0]] * (1 - s - t) + ref[faces[f][1]] * s + ref[faces[f][2]] * t; own = np.array(q.normal); l = np.linalg.norm(nn); nn = nn / l if l > 1e-6 else own; N[i] = nn if nn @ own > .1 else own
        seen = {}; idx = []; vi = []; vu = []; vk = []
        for t in m.loop_triangles:
            for l in t.loops:
                i = m.loops[l].vertex_index; u = uv[l].uv; key = (i, round(u.x * 8192), round(u.y * 8192), t.material_index)
                if key not in seen: seen[key] = len(vi); vi.append(i); vu.append((u.x, u.y)); vk.append(t.material_index)
                idx.append(seen[key])
        out.update({'p%d' % level: P[vi], 'n%d' % level: N[vi], 'w%d' % level: W[vi], 'u%d' % level: np.array(vu), 'k%d' % level: np.array(vk), 'i%d' % level: np.array(idx).reshape(-1, 3)}); ev.to_mesh_clear()
    np.savez(os.path.join(work, name + '.npz'), **out); print('AVATAR %-19s %5d triangles -> %s, vertices %s, %.2f m, %s' % (name, tris, [len(out['i%d' % l]) for l in range(3)], [len(out['p%d' % l]) for l in range(3)], out['height'], mats))


if names == ['clips']: clips()
else:
    for a in names: avatar(a)
