# Builds the right-hand-drive 86 interior and bakes its daylight.
#   blender -b -P pipeline/town/cabin.py -- <out dir> [preview.png ...]
# Car frame: origin on the ground under the middle of the car, +X left, +Y up, +Z forward (right-handed). Metres.
import bpy, bmesh, math, struct, sys, os, json
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = ARGS[0]
SOFT, HARD, LIGHT, GLOSS, METAL, CLOTH, RUBBER, LEATHER, PAINT, CARPET, LAMP, RED = range(12)
ALBEDO = [.035, .05, .5, .012, .4, .07, .015, .03, .7, .03, .6, .12]
GROUPS = ['body', 'wheel', 'turn', 'wipe', 'lever', 'outside']
EYE = Vector((-.37, 1.19, -.03))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
objects = []

def mix(a, b, t): return a + (b - a) * t
def clamp(v, a=0., b=1.): return max(a, min(b, v))
def smooth(v, a, b): t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t)

def add(name, verts, faces, mat, group='body', sub=0, bevel=0, seg=2, face=None, angle=38, solid=None):
    """One part. `face`: a point the surface looks at; without it the part is closed and looks outwards."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    if face is None: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        p = Vector(face); s = sum((f.normal.dot(p - f.calc_center_median()) * f.calc_area() for f in bm.faces))
        if s < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    if solid: m = ob.modifiers.new('t', 'SOLIDIFY'); m.thickness = solid; m.offset = -1
    if bevel: m = ob.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(30)
    if sub: m = ob.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = sub
    ob['mat'] = mat; ob['grp'] = GROUPS.index(group); ob['ang'] = angle; objects.append(ob); return ob

def grid(name, rows, mat, close=False, caps=False, **kw):
    n, m = len(rows), len(rows[0]); v = [p for r in rows for p in r]; f = []
    for i in range(n - 1):
        for j in range(m if close else m - 1): k = (j + 1) % m; f.append((i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j))
    if caps: f.append(tuple(range(m))[::-1]); f.append(tuple((n - 1) * m + j for j in range(m)))
    return add(name, v, f, mat, **kw)

def both(fn):
    for s in (-1, 1): fn(s)

def box(name, c, size, mat, rot=None, bevel=.004, seg=2, **kw):
    w, h, d = (k / 2 for k in size); R = rot or Matrix.Identity(3); c = Vector(c)
    v = [c + R @ Vector((x * w, y * h, z * d)) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return add(name, v, f, mat, bevel=min(bevel, min(size) * .49), seg=seg, **kw)

# A positive x tips the far side of a part down, so that its near face looks up at the driver.
def turn(x=0, y=0, z=0): return (Matrix.Rotation(y, 3, 'Y') @ Matrix.Rotation(x, 3, 'X') @ Matrix.Rotation(z, 3, 'Z'))

def ring(w, h, power=2., n=16):
    """Superellipse outline, counter-clockwise."""
    o = []
    for i in range(n):
        t = i / n * 2 * math.pi; c, s = math.cos(t), math.sin(t)
        o.append((w * math.copysign(abs(c) ** (2 / power), c), h * math.copysign(abs(s) ** (2 / power), s)))
    return o

def curve(pts, n):
    """Catmull-Rom through the points, n samples."""
    P = [Vector(p) for p in pts]; P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]; o = []; k = len(P) - 3
    for i in range(n):
        u = i / (n - 1) * k; j = min(k - 1, int(u)); t = u - j; a, b, c, d = P[j:j + 4]
        o.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return o

def sweep(name, path, section, mat, side=None, scale=None, caps=True, **kw):
    """Carry a closed outline along a path. `side`: direction of the outline's first axis."""
    rows = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); s = Vector(side(p) if callable(side) else side or (1, 0, 0)); s = (s - t * s.dot(t)).normalized(); u = t.cross(s); k = scale(i / (len(path) - 1)) if scale else 1
        rows.append([p + s * a * k + u * b * k for a, b in section])
    return grid(name, rows, mat, close=True, caps=caps, **kw)

def rod(name, a, b, r, mat, n=12, r1=None, **kw):
    a, b = Vector(a), Vector(b); t = (b - a).normalized(); s = t.orthogonal().normalized(); u = t.cross(s)
    rows = [[p + (s * math.cos(q) + u * math.sin(q)) * k for q in (i / n * 2 * math.pi for i in range(n))] for p, k in ((a, r), (b, r1 or r))]
    return grid(name, rows, mat, close=True, caps=True, **kw)

def lathe(name, c, axis, prof, mat, n=28, **kw):
    """Turned part: profile of (radius, along the axis)."""
    t = Vector(axis).normalized(); s = t.orthogonal().normalized(); u = t.cross(s); c = Vector(c)
    rows = [[c + t * a + (s * math.cos(q) + u * math.sin(q)) * max(r, 1e-5) for q in (i / n * 2 * math.pi for i in range(n))] for r, a in prof]
    return grid(name, rows, mat, close=True, **kw)

# ---- dashboard ----
HX = -.37                                            # middle of the driver's side
def belt(z): return mix(.915, .985, clamp((.87 - z) / 3.1))
def base_z(x): return 1.0 - .13 * abs(x / .72) ** 2.3
LOW = [(.640, .785), (.626, .772), (.612, .72), (.602, .62), (.62, .52), (.68, .44), (.80, .41)]
def dash_profile(x):
    u = abs(x - HX) / .205; zw = base_z(x); up = (1 - smooth(u, .62, 1.13)); arch = max(0., 1 - (u / 1.13) ** 3.4) ** .5 if u < 1.13 else 0; deep = 1 - smooth(u, .86, .965)
    drop = .012 * smooth(abs(x), .5, .72)
    A = [(zw, .950), (zw - .05, .957), (.86, .955), (.80, .953), (.74, .949), (.69, .943), (.655, .934), (.634, .918), (.624, .898), (.621, .876), (.621, .860), (.621, .846), (.622, .832), (.624, .818), (.628, .806), (.634, .796)]
    B = [(zw, .950), (zw - .05, .957), (.86, .962), (.80, .980), (.735, 1.001), (.665, 1.012), (.612, 1.007), (.598, .998), (.601, .988), (.655, .974), (.716, .960), (.703, .896), (.691, .832), (.645, .823), (.613, .812), (.616, .798)]
    o = []
    for i, (a, b) in enumerate(zip(A, B)):
        k = arch * .55 + up * .45 if i <= 8 else deep if i <= 13 else up; o.append((mix(a[0], b[0], k), mix(a[1], b[1], k) - drop))
    sag = .03 * smooth(abs(x - .02), .10, .13) * (1 - smooth(abs(x), .60, .72))
    return o + [(z + (sag if i > 1 else 0), y - drop) for i, (z, y) in enumerate(LOW)]
xs = sorted(set([round(v, 4) for v in np.linspace(-.725, .725, 43)] + [round(HX + s * k * .205, 4) for s in (-1, 1) for k in (.80, .86, .895, .93, .965, 1.0, 1.05, 1.1, 1.16)]))
prof = [dash_profile(x) for x in xs]; CUT = 15
grid('dash top', [[(x, y, z) for z, y in p[:CUT + 1]] for x, p in zip(xs, prof)], SOFT, sub=1, face=(0, 1.3, .1), angle=60)
grid('dash low', [[(x, y, z) for z, y in p[CUT:]] for x, p in zip(xs, prof)], HARD, sub=1, face=(0, .9, -.4), angle=60)
# Trim strip of brushed metal in front of the passenger, shut lines of the glove box, knee panel.
grid('strip', [[(x, .842 + a * .009, .6165 - .004 * math.cos(a * 1.5)) for a in np.linspace(-1, 1, 7)] for x in np.linspace(.155, .655, 26)], METAL, face=(0, 1.1, -.2), solid=.004)
grid('strip2', [[(x, .842 + a * .009, .6165 - .004 * math.cos(a * 1.5)) for a in np.linspace(-1, 1, 7)] for x in np.linspace(-.665, -.60, 5)], METAL, face=(0, 1.1, -.2), solid=.004)
def lowz(y): return float(np.interp(y, [.52, .62, .72, .772], [.65, .632, .642, .656]))
for a, b, c, d in ((.17, .745, .60, .745), (.17, .535, .60, .535), (.17, .535, .17, .745), (.60, .535, .60, .745)):
    n = 14; rows = []
    for i in range(n): t = i / (n - 1); x, y = mix(a, c, t), mix(b, d, t); w = (0, .0016) if b == d else (.0016, 0); z = lowz(y) - .0012; rows.append([(x - w[0], y - w[1], z), (x + w[0], y + w[1], z)])
    grid('glovebox line', rows, RUBBER, face=(.3, .8, -.4))
box('glovebox latch', (.385, .725, lowz(.725) - .004), (.085, .022, .012), HARD, bevel=.005)

def vent(cx, cy, cz, w, h, tilt=.08, fins=5):
    R = turn(tilt); c = Vector((cx, cy, cz)); O = ring(w / 2, h / 2, 5, 28); I = ring(w / 2 - .006, h / 2 - .006, 5, 28)
    put = lambda p, d: c + R @ Vector((p[0], p[1], d))
    grid('vent frame', [[put(p, .012) for p in O], [put(p, -.006) for p in O], [put((p[0] * .985, p[1] * .97), -.009) for p in O], [put(p, -.008) for p in I], [put(p, .03) for p in I]], METAL if fins else GLOSS, close=True, face=(cx, cy, -.4), angle=50)
    add('vent back', [put(p, .028) for p in I], [tuple(range(28))], RUBBER, face=(cx, cy, -.4))
    for i in range(fins):
        y = mix(-h / 2 + .006, h / 2 - .006, (i + .5) / fins); box('fin', c + R @ Vector((0, y, .008)), (w - .014, .0022, .02), GLOSS, rot=R @ turn(.35), bevel=.0008, seg=1)
    box('vent tab', c + R @ Vector((0, 0, -.004)), (.012, .012, .012), HARD, rot=R, bevel=.002)
# Circular end vents and recessed navigation between two satin rails.
for s in (-1, 1):
    x = s * .633
    axis = Vector((-.14 * s, .12, -1)).normalized()
    c = Vector((x, .875, .600))
    lathe('vent bezel', c, axis, [(.054,-.024), (.054,.002), (.052,.007), (.048,.009), (.046,.007), (.046,0)], METAL, n=48)
    lathe('vent throat', c, axis, [(.047,.006), (.043,.004), (.042,-.009), (0,-.009)], GLOSS, n=48)
    for i in range(-3,4):
        y = .011 * i
        box('louvre', c + Vector((0,y,y*.12)), (2 * math.sqrt(.042**2-y*y),.002,.012), HARD, rot=turn(.28,.14*s), bevel=.0008)
    box('grip', c + axis * .007, (.024,.007,.007), METAL, bevel=.002)
    vent(s * .069, .939, .609, .104, .040, fins=4)
    box('console rail', (s*.133,.810,.601), (.011,.273,.035), METAL, rot=turn(.08), bevel=.005)
    for j in range(4):
        box('nav key', (s*.110,.816+j*.023,.585), (.016,.020,.009), HARD, bevel=.002)
    for i in range(3):
        box('rocker', (s*(.021+.039*i),.648,.610), (.028,.018,.026), METAL, rot=turn(.37), bevel=.004)
box('hazard', (0,.939,.607), (.026,.036,.014), HARD, rot=turn(.08), bevel=.004)
box('nav frame', (0,.855,.607), (.254,.122,.037), GLOSS, rot=turn(.10), bevel=.006, seg=3)
box('piano black fascia', (.358,.866,.619), (.425,.108,.020), GLOSS, bevel=.009)
for y in [.812,.920]:
    box('fascia piping', (.358,y,.606), (.42,.002,.002), RED, bevel=.0007)
# Climate panel with three turning knobs, a row of keys below, a tray.
box('climate', (0, .752, .624), (.262, .076, .03), GLOSS, rot=turn(.10), bevel=.008, seg=3)
for x in (-.083, 0, .083):
    n = Vector((0, .10, -1)).normalized(); c = Vector((x, .752, .609)) + n * .0
    lathe('knob ring', c, n, [(.0265, 0), (.0265, .006), (.0245, .008), (.0225, .008)], METAL, n=36); lathe('knob', c, n, [(.0228, 0), (.0215, .021), (.0195, .0235), (0, .0235)], HARD, n=36)
    box('knob mark', c + n * .0238 + Vector((0, .012, .001)), (.0022, .011, .002), LAMP, rot=turn(.10), bevel=0)
for i in range(5): box('key', (-.092 + i * .046, .690, .622), (.040, .020, .016), HARD, rot=turn(.06), bevel=.003)
box('tray wall', (0, .665, .635), (.25, .006, .06), HARD, bevel=.002); box('start ring', (-.178, .800, .615), (.034, .034, .012), METAL, bevel=.0165, seg=5); box('start', (-.178, .800, .611), (.027, .027, .012), GLOSS, bevel=.013, seg=5)
for i in range(3): box('switch', (-.585 + i * .034, .752, .638), (.028, .020, .014), HARD, bevel=.003)
box('hood latch', (-.60, .60, .620), (.05, .022, .02), HARD, bevel=.005)

# ---- steering wheel (own frame: middle of the rim, plane XY) and column ----
WC, TILT = Vector((HX, .865, .425)), math.radians(21)
def rim_radius(a):
    # Grips a little thicker at ten to two.
    g = sum(math.exp(-((math.atan2(math.sin(a - q), math.cos(a - q))) / .2) ** 2) for q in (math.radians(28), math.radians(152))); return .0160 + .0026 * g
rows = []
for i in range(72):
    a = i / 72 * 2 * math.pi; r = rim_radius(a); c = Vector((math.cos(a), math.sin(a), 0)); rows.append([c * (.172 + math.cos(q) * r) + Vector((0, 0, math.sin(q) * r * 1.12)) for q in (j / 14 * 2 * math.pi for j in range(14))])
rows.append(rows[0]); grid('rim', rows, LEATHER, close=True, group='wheel', angle=80)
for i in range(4): a = [math.radians(48), math.radians(132), math.radians(222), math.radians(318)][i]; t = Vector((-math.sin(a), math.cos(a), 0)); c = Vector((math.cos(a), math.sin(a), 0)) * .172; sweep('rim seam', [c - t * .0012, c + t * .0012], ring(.0158, .0174, 2, 14), RUBBER, side=c, group='wheel')
for s in (-1,1):
    # Two rows of red thread on the inside of the leather rim.
    path = [Vector((math.cos(a)*(.172-rim_radius(a)*.70+s*.0017), math.sin(a)*(.172-rim_radius(a)*.70+s*.0017), -rim_radius(a)*.89+s*.0016)) for a in np.linspace(0,math.tau,145)]
    sweep('thread', path, ring(.0011,.0011,2,5), RED, side=(0,0,1), group='wheel')
    box('shift paddle', (s*.135,.033,.046), (.027,.100,.010), METAL, rot=turn(0,0,s*.17), bevel=.004, group='wheel')
    box('thumb rest', (s*.154,.027,-.006), (.026,.042,.023), LEATHER, bevel=.011, group='wheel')
hub = []
for k, (d, w, h) in enumerate([(.030, .070, .050), (.012, .083, .061), (-.006, .086, .064), (-.017, .080, .059), (-.022, .062, .045), (-.0235, .030, .022)]): hub.append([(x, y - .008 - (.010 if y < 0 else 0) * (1 - abs(x) / w), d) for x, y in ring(w, h, 3.1, 28)])
hub.append([(0, -.012, -.024)] * 28); grid('hub', hub, HARD, close=True, group='wheel', sub=1, angle=60)
for s in (-1, 1):
    # Side spokes carry the switches; a satin inlay runs along the lower edge.
    sec = lambda t: [(y * mix(.030, .017, t) - .004 * t, z * mix(.011, .009, t) + mix(-.004, .002, t)) for y, z in ring(1, 1, 3.4, 16)]
    grid('spoke', [[(s * mix(.070, .178, t), y, z) for y, z in sec(t)] for t in np.linspace(0, 1, 6)], HARD, close=True, group='wheel', sub=1, angle=60)
    grid('inlay', [[(s * mix(.082, .168, t), mix(-.026, -.0185, t) + y * .0042, mix(-.012, -.006, t) + z * .004) for y, z in ring(1, 1, 2.4, 10)] for t in np.linspace(0, 1, 6)], METAL, close=True, caps=True, group='wheel', angle=60)
    box('pod', (s * .117, .004, -.0085), (.040, .030, .008), GLOSS, group='wheel', bevel=.004, seg=3)
    for y in (-.0065, .0145): box('wheel key', (s * .117, y - .001, -.013), (.030, .010, .004), HARD, group='wheel', bevel=.0015)
    grid('leg', [[(s * mix(.015, .030, t) + x * mix(.016, .012, t), mix(-.055, -.161, t), z * .008 + mix(-.002, .003, t)) for x, z in ring(1, 1, 3, 12)] for t in np.linspace(0, 1, 6)], HARD, close=True, group='wheel', sub=1, angle=60)
lathe('badge', (0, -.012, -.0235), (0, 0, -1), [(.0165, -.004), (.0165, .0015), (.0148, .0025), (.0135, .0012), (0, .0012)], METAL, n=32, group='wheel')
back = Matrix.Rotation(-TILT, 3, 'X')
axis = Vector((0, math.sin(-TILT) * -1, math.cos(TILT)))                 # forwards and down along the column
axis = Vector((0, -math.sin(TILT), math.cos(TILT)))
sweep('column', [WC + axis * d + Vector((0, 0, 0)) for d in (.030, .045, .10, .17, .24)], ring(.056, .047, 3.2, 20), HARD, side=(1, 0, 0), scale=lambda t: mix(.92, 1.12, smooth(t, 0, .4)), sub=1, angle=60)
def stalk(name, s, group):
    root = WC + axis * .068 + Vector((s * .045, .006, 0)); tip = root + Vector((s * .118, .012, -.024)); path = curve([root, root + Vector((s * .04, .001, -.004)), root + Vector((s * .08, .006, -.014)), tip], 9)
    sweep(name, path, ring(.0085, .0065, 2.6, 14), HARD, side=(0, 1, 0), scale=lambda t: mix(.8, 1.25, smooth(t, .45, .75)), group=group, angle=60)
    sweep(name + ' ring', [path[-1], path[-1] + Vector((s * .012, .0015, -.003))], ring(.0125, .0095, 2.4, 16), GLOSS, side=(0, 1, 0), group=group)
stalk('turn stalk', -1, 'turn'); stalk('wiper stalk', 1, 'wipe')

# ---- doors ----
DOOR = [(.772, .000), (.757, .006), (.736, .005), (.716, -.008), (.707, -.045), (.708, -.085), (.704, -.130), (.692, -.165), (.655, -.192), (.634, -.208), (.628, -.226), (.640, -.250), (.688, -.268), (.702, -.330), (.704, -.45), (.690, -.57), (.704, -.70)]
def door(s, z0, z1, n, sill):
    rows = []
    for z in np.linspace(z0, z1, n):
        k = smooth(z, z0 - .02, z0 + .12) if z0 < z1 else 1; u = (z - min(z0, z1)) / abs(z1 - z0); arm = smooth(u, .03, .12) * (1 - smooth(u, .60, .80)); b = belt(z); r = []
        for x, y in DOOR: swell = (.704 - x) if x < .704 else 0; r.append((s * (x + swell * (1 - arm)), b + y, z))
        rows.append(r)
    grid('door', rows, HARD, sub=1, face=(0, .9, (z0 + z1) / 2), angle=60)
    grid('door cap', [[(s * x, belt(z) + y, z) for x, y in ((.762, .0075), (.750, .0105), (.735, .0095), (.722, .001), (.7145, -.014))] for z in np.linspace(z0, z1, n)], SOFT, face=(0, 1.3, (z0 + z1) / 2), angle=60)
    grid('glass seal', [[(s * (.772 + a), belt(z) + b, z) for a, b in ((.012, -.01), (.010, .013), (0, .016), (-.010, .011), (-.012, -.002))] for z in np.linspace(z0, z1, n)], RUBBER, face=(0, 1.6, (z0 + z1) / 2), angle=60)
def doors(s):
    door(s, -.98, .905, 44, 0)
    for z, w in ((.40, 1),):
        c = Vector((s * .700, belt(z) - .070, z)); box('handle dish', c, (.016, .046, .115 * w), GLOSS, bevel=.007, seg=3); box('handle', c + Vector((-s * .012, .002, .012)), (.010, .024, .080 * w), METAL, bevel=.0045, seg=3)
    box('window switches', (s * .652, belt(.25) - .1885, .26), (.050, .012, .16 if s < 0 else .07), GLOSS, rot=turn(0, 0, -s * .30), bevel=.005, seg=3)
    for i in range(2 if s < 0 else 1):
        for j in range(2 if s < 0 else 1): box('window key', (s * (.642 + j * .021), belt(.25) - .180 + j * .0045, .295 - i * .045), (.016, .010, .030), HARD, rot=turn(0, 0, -s * .30), bevel=.003)
    grid('speaker', [[(s * (.6985 - .003 * (1 - r * r)), .43 + math.sin(q) * .062 * r, .62 + math.cos(q) * .062 * r) for q in (i / 24 * 2 * math.pi for i in range(24))] for r in (1, .96, .6, .02)], RUBBER, close=True, face=(0, .45, .62))
    # Panel in the front corner of the window, the root of the door mirror.
    v = [(s * .772, belt(.93) + .004, .93), (s * .774, belt(.655) + .004, .655), (s * .752, 1.062, .690), (s * .742, 1.085, .715)]; add('sail', v, [(0, 1, 2, 3)], HARD, face=(0, 1.0, .6), solid=.02, bevel=.004)
both(doors)

# ---- pillars, roof ----
APATH = [(.752, .905, .955), (.735, .985, .845), (.706, 1.11, .665), (.675, 1.235, .485), (.648, 1.325, .345), (.628, 1.372, .235), (.622, 1.385, .10)]
def pillars(s):
    P = curve([(s * x, y, z) for x, y, z in APATH], 22); sweep('front pillar', P, [(a, b) for a, b in ring(.035, .021, 2.7, 16)], LIGHT, side=lambda p: Vector((s * .55, 0, -.83)), scale=lambda t: mix(1.25, .92, smooth(t, 0, .6)), angle=70)
    # Black rubber round the window openings, just outside the trim.
    run = [(.778, belt(.90) + .006, .905), (.752, 1.10, .700), (.716, 1.255, .470), (.688, 1.352, .300), (.676, 1.378, .19), (.674, 1.385, .05), (.676, 1.382, -.08), (.690, 1.36, -.118), (.735, 1.15, -.128), (.776, belt(-.13) + .006, -.136)]
    sweep('front seal', curve([(s * x, y, z) for x, y, z in run], 54), ring(.011, .013, 2.4, 8), RUBBER, side=(1, 0, 0), angle=70)
    run = [(.776, belt(-.26) + .006, -.262), (.735, 1.15, -.258), (.690, 1.355, -.262), (.676, 1.380, -.30), (.674, 1.383, -.50), (.677, 1.372, -.72), (.690, 1.335, -.83), (.735, 1.13, -.925), (.777, belt(-.96) + .006, -.965)]
    sweep('rear seal', curve([(s * x, y, z) for x, y, z in run], 50), ring(.011, .013, 2.4, 8), RUBBER, side=(1, 0, 0), angle=70)
    # Middle pillar.
    # Shift the belt anchor behind the longer coupe doors at assembly.
    rows = []
    for y, x, z, w in ((.30, .752, -.200, .085), (.60, .752, -.200, .080), (.90, .748, -.196, .072), (1.0, .738, -.194, .066), (1.12, .716, -.192, .060), (1.25, .686, -.190, .056), (1.34, .655, -.190, .058), (1.395, .610, -.190, .075)): rows.append([(s * (x + .02), y, z + w), (s * (x - .004), y, z + w * .92), (s * (x - .018), y, z + w * .5), (s * (x - .020), y, z), (s * (x - .018), y, z - w * .5), (s * (x - .004), y, z - w * .92), (s * (x + .02), y, z - w)])
    grid('middle pillar', rows, LIGHT, sub=1, face=(0, 1.1, -.19), angle=70)
    # Belt: anchor and strap.
    box('belt anchor', (s * .672, 1.215, -.19), (.022, .075, .036), HARD, bevel=.007, seg=3); strap = [(s * x, y, z) for x, y, z in ((.656, 1.21, -.186), (.655, 1.0, -.215), (.652, .75, -.24), (.648, .45, -.25))]; grid('belt', [[p + Vector((0, 0, -.023)), p + Vector((0, 0, .023))] for p in curve(strap, 9)], CARPET, face=(0, 1, -.2), solid=.0015)
    # Rear quarter: from the roof down to the shelf behind the seats.
    rows = []
    for y, x, z0, z1 in ((.60, .74, -.99, -1.60), (.93, .745, -.975, -1.60), (1.05, .728, -.935, -1.475), (1.18, .698, -.885, -1.32), (1.30, .660, -.84, -1.175), (1.375, .612, -.80, -1.075)): rows.append([(s * (x + .022), y, z0 + .015)] + [(s * (x - .008 * math.sin(t * 3.14)), y, mix(z0, z1, t)) for t in (0, .15, .4, .7, .9, 1)] + [(s * (x - .05), y - .002, z1 - .02)])
    grid('quarter', rows, LIGHT, sub=1, face=(0, 1.1, -1.0), angle=70)
both(pillars)
# Roof lining, dropping to the rails above the doors and to the header above the windscreen.
def lining(x, z):
    a = abs(x); y = 1.421 - .020 * (a / .55) ** 2 - .060 * smooth(a, .52, .685) - .012 * clamp((-z - .5) / .7) ** 2; y -= .040 * smooth(z, .06, .315) + .030 * smooth(-z, .92, 1.13); return y
grid('lining', [[(x, lining(x, z + (-.035 * (x / .6) ** 2 if z > .2 else 0)), z - (.035 * (x / .6) ** 2 if z > .2 else 0)) for x in np.linspace(-.684, .684, 23)] for z in list(np.linspace(.318, -1.13, 27))], LIGHT, sub=1, face=(0, .9, -.3), angle=70)
grid('header', [[(x, 1.379 - .012 * (x / .6) ** 2 + b, .315 - .035 * (x / .6) ** 2 + a) for a, b in ((-.02, .012), (.0, .0), (.012, -.001), (.022, .006), (.026, .018))] for x in np.linspace(-.64, .64, 17)], LIGHT, sub=1, face=(0, 1.0, .2), angle=70)
for s in (-1, 1): box('visor', (s * .37, 1.379, .185), (.375, .016, .145), LIGHT, rot=turn(.20), bevel=.0078, seg=4); rod('visor rod', (s * .565, 1.362, .256), (s * .20, 1.366, .256), .004, HARD); box('visor card', (s * .37, 1.3705, .180), (.13, .002, .07), HARD, rot=turn(.20), bevel=.0008)
box('map lamps', (0, 1.397, .16), (.17, .026, .12), LIGHT, rot=turn(.16), bevel=.010, seg=4)
for s in (-1, 1): box('map lamp', (s * .045, 1.3830, .165), (.055, .004, .055), LAMP, rot=turn(.16), bevel=.0015); box('map key', (s * .012, 1.3905, .118), (.018, .005, .010), HARD, rot=turn(.16), bevel=.001)
for s, z in ((1, .02), (1, -.52), (-1, -.52)):
    P = curve([(s * .628, 1.372, z + .095), (s * .606, 1.348, z + .080), (s * .602, 1.340, z), (s * .606, 1.348, z - .080), (s * .628, 1.372, z - .095)], 16); sweep('grip', P, ring(.010, .007, 2.6, 10), LIGHT, side=(0, 1, 0), angle=70)
# Rear-view mirror.
def room_mirror(c, yaw, pitch, w, h):
    M = turn(pitch, yaw); c = Vector(c); rows = [[c + M @ Vector((x, y, d)) for x, y in ring(w / 2 * k, h / 2 * k, 4.2, 28)] for d, k in ((.026, .55), (.022, .82), (.010, .97), (.0, 1), (-.003, .985), (-.0035, .955))]; grid('mirror shell', rows, HARD, close=True, face=c + M @ Vector((0, 0, .4)), angle=60)
    v = [c + M @ Vector((x, y, .026)) for x, y in ring(w / 2 * .55, h / 2 * .55, 4.2, 28)]; add('mirror back', v, [tuple(range(28))], HARD, face=c + M @ Vector((0, 0, .4))); return M
MIRROR = [dict(c=(-.060, 1.262, .445), yaw=math.radians(15.5), pitch=math.radians(-4.4), w=.232, h=.064)]
for m in MIRROR: room_mirror(**m)
rod('mirror stem', (-.060, 1.275, .462), (-.045, 1.325, .440), .010, HARD); lathe('mirror foot', (-.045, 1.319, .444), (0, -.88, -.48), [(.022, -.012), (.022, .004), (.018, .010), (0, .012)], HARD, n=24)
box('recorder', (.112, 1.322, .400), (.058, .038, .048), GLOSS, rot=turn(.25), bevel=.007, seg=3); rod('recorder lens', (.112, 1.318, .42), (.112, 1.316, .438), .012, RUBBER); rod('recorder stem', (.112, 1.335, .405), (.112, 1.352, .392), .008, HARD); box('sensor cover', (-.035, 1.350, .378), (.085, .026, .06), HARD, rot=turn(.50), bevel=.009, seg=3)
# Ceramic edge of the windscreen: a band on the glass, wider at the top.
def glass_at(x, t): return Vector((mix(.745, .655, t) * x, mix(.960, 1.392, t) - .008 * x * x, mix(1.052, .318, t) - (.135 * (1 - t) + .045 * t) * abs(x) ** 2.2))
def band(path): grid('screen band', path, RUBBER, face=EYE, angle=70)
band([[glass_at(x, 1.0), glass_at(x, .958)] for x in np.linspace(-1, 1, 33)]); band([[glass_at(x, 0), glass_at(x, .055)] for x in np.linspace(-1, 1, 33)])
for s in (-1, 1): band([[glass_at(s, t), glass_at(s * .955, t)] for t in np.linspace(0, 1, 17)])

# ---- seats, console, floor ----
def seat_back(c, w, y0, y1, lean, mat=CLOTH, thick=.11):
    """Cushioned back: rows from the seat up, bolsters forward at the sides."""
    rows = []; n = 11
    for i in range(n):
        t = i / (n - 1); y = mix(y0, y1, t); z = c[1] - (y - y0) * lean; half = w * (.90 + .10 * math.sin(t * 2.4) - .16 * smooth(t, .72, 1)); f = .059 * (1 - smooth(t, .79, 1)); r = []
        for u, d in ((-1, .0), (-.96, .055), (-.78, .070 * f / .04 + .012), (-.55, .022), (-.2, .012), (.2, .012), (.55, .022), (.78, .070 * f / .04 + .012), (.96, .055), (1, .0), (.97, -thick * .75), (.6, -thick), (0, -thick * 1.05), (-.6, -thick), (-.97, -thick * .75)): r.append((c[0] + u * half, y - (.03 * abs(u) ** 3 * smooth(t, .8, 1)), z + d))
        rows.append(r)
    top = [Vector(p) for p in rows[-1]]; m = sum(top, Vector()) / len(top); rows.append([m + (p - m) * .55 + Vector((0, .016, 0)) for p in top]); rows.append([m + Vector((0, .018, 0))] * len(top))
    return grid('seat back', rows, mat, close=True, sub=1, angle=70)
def cushion(c, w, d, y, mat=CLOTH):
    rows = []
    for i, z in enumerate(np.linspace(-.5, .5, 9)):
        r = []; e = 1 - .10 * smooth(abs(z), .35, .5); rise = .022 * smooth(z, .1, .5) - .030 * smooth(z, .44, .5)
        for u, h in ((-1, -.10), (-1.0, -.015), (-.93, .020), (-.74, .024), (-.5, .004), (0, .0), (.5, .004), (.74, .024), (.93, .020), (1.0, -.015), (1, -.10)): r.append((c[0] + u * w * e, y + h + (rise if h > -.05 else 0), c[1] + z * d))
        rows.append(r)
    grid('cushion', rows, mat, sub=1, face=(c[0], y + .8, c[1]), angle=70); grid('cushion front', [rows[-1], [(p[0], p[1] - .10, p[2] - .01) for p in rows[-1]]], mat, face=(c[0], y, c[1] + 2), angle=70)
def headrest(c, w, h, lean=.32, mat=CLOTH):
    rows = [[(c[0] + x * (1 - .16 * (y / h + .5)), c[1] + y - .010 * (x / w * 2) ** 2, c[2] - (y) * lean + d - .018 * (x / w * 2) ** 2) for x, y in ring(w / 2 * k, h / 2 * k, 2.9, 24)] for d, k in ((-.050, .30), (-.048, .72), (-.030, .95), (.0, 1.0), (.028, .95), (.044, .74), (.047, .30))]; grid('headrest', rows, mat, close=True, caps=True, sub=1, angle=80)
    for s in (-1, 1): rod('post', (c[0] + s * .055, c[1] - h * .35, c[2] + .035), (c[0] + s * .055, c[1] - h * .5 - .11, c[2] + .085), .006, METAL)
for s in (-1, 1): seat_back((s * .37, -.175), .245, .46, .985, .36); cushion((s * .37, .06), .245, .50, .465); headrest((s * .37, 1.115, -.405), .255, .175)
rows = []
for x in np.linspace(-.66, .66, 25):
    dip = .018 * (math.exp(-((abs(x) - .35) / .17) ** 2)); r = []
    for z, y in ((-.52, .30), (-.49, .43), (-.52, .475), (-.62, .480), (-.85, .455), (-.985, .455), (-1.005, .50), (-1.045, .65), (-1.085, .80), (-1.115, .895), (-1.145, .935), (-1.195, .935)): r.append((x, y - (dip if .44 < y < .49 else 0), z - (dip if .5 < y < .9 else 0)))
    rows.append(r)
grid('rear seat', rows, CLOTH, sub=1, face=(0, 1.0, -.3), angle=70)
for x in (-.36, 0, .36): headrest((x, 1.005 if x else .975, -1.175), .24 if x else .19, .125 if x else .08, .25)
grid('shelf', [[(x, .932 - .004 * abs(x), z) for x in np.linspace(-.74, .74, 15)] for z in np.linspace(-1.17, -1.62, 8)], CARPET, face=(0, 1.3, -1.3), angle=70); box('stop lamp', (0, .962, -1.52), (.20, .046, .06), HARD, rot=turn(.2), bevel=.010, seg=3)
for s in (-1, 1): box('shelf speaker', (s * .45, .940, -1.38), (.20, .012, .13), HARD, bevel=.005, seg=3)
def rear_glass(x, t): return Vector((mix(.70, .575, t) * x, mix(.945, 1.372, t) - .006 * x * x, mix(-1.600, -1.085, t) + .05 * abs(x) ** 2.2))
for path in ([[rear_glass(x, 1.02), rear_glass(x, .93)] for x in np.linspace(-1, 1, 25)], [[rear_glass(x, 0), rear_glass(x, .07)] for x in np.linspace(-1, 1, 25)], [[rear_glass(-1.02, t), rear_glass(-.92, t)] for t in np.linspace(0, 1, 13)], [[rear_glass(1.02, t), rear_glass(.92, t)] for t in np.linspace(0, 1, 13)]): grid('rear band', path, RUBBER, face=EYE, angle=70)
for i in range(11): t = .14 + i * .068; sweep('heater wire', [rear_glass(x, t) for x in np.linspace(-.93, .93, 13)], ring(.0002, .0002, 2, 4), RUBBER, side=(0, 1, 0), caps=False)
# Console between the seats with the selector gate, cup holders and the parking brake.
rows = []
for z, y, w in ((.66, .660, .128), (.60, .655, .128), (.52, .632, .118), (.43, .600, .108), (.30, .577, .102), (.20, .566, .100), (.05, .560, .098), (-.10, .560, .096), (-.24, .568, .094), (-.30, .565, .092), (-.315, .50, .092), (-.32, .30, .092)): rows.append([(-w - .004, .24, z), (-w, y - .06, z), (-w + .002, y - .015, z), (-w + .014, y, z), (-w * .5, y + .002, z), (0, y + .002, z), (w * .5, y + .002, z), (w - .014, y, z), (w - .002, y - .015, z), (w, y - .06, z), (w + .004, .24, z)])
grid('console', rows, HARD, sub=1, face=(0, 1.5, .1), angle=60)
G = turn(-.165); box('gate', (.0, .588, .335), (.128, .010, .190), GLOSS, rot=G, bevel=.004, seg=3); box('gate slot', (.0, .5924, .335), (.016, .004, .120), RUBBER, rot=G, bevel=.001)
LEVER = Vector((0, .585, .335)); rod('lever rod', (0, 0, 0), (0, .070, -.012), .0065, METAL, group='lever'); lathe('lever boot', (0, .004, 0), (0, 1, 0), [(.026, 0), (.018, .012), (.011, .018), (.009, .022)], LEATHER, n=24, group='lever')
grid('knob', [[(x * w, y, z * d - .012 + o) for x, z in ring(1, 1, 2.7, 20)] for y, w, d, o in ((.060, .010, .010, 0), (.066, .017, .019, 0), (.082, .021, .026, -.002), (.100, .024, .031, -.004), (.114, .023, .030, -.005), (.122, .016, .021, -.005), (.1235, .001, .001, -.005))], LEATHER, close=True, caps=True, sub=1, group='lever', angle=70); box('knob key', (-.0235, .098, -.012), (.006, .014, .016), METAL, group='lever', bevel=.002)
for z in (.165, .080): lathe('cup', (.0, .5625, z), (0, 1, 0), [(.040, .001), (.040, .005), (.037, .006), (.035, .002), (.033, -.055), (0, -.055)], HARD, n=32)
P = curve([(-.052, .565, .055), (-.052, .585, .0), (-.052, .602, -.07), (-.052, .612, -.15)], 12); sweep('parking brake', P, ring(.012, .015, 2.8, 12), HARD, side=(1, 0, 0), scale=lambda t: mix(.8, 1.12, smooth(t, .2, .5)), angle=60); lathe('brake key', (-.052, .6125, -.152), (0, .10, -1), [(.007, 0), (.007, .010), (.005, .012), (0, .012)], METAL, n=16)
box('armrest', (.012, .610, -.215), (.150, .060, .195), LEATHER, bevel=.022, seg=5)
grid('floor', [[(x, .235 + (.0 if z < .78 else (z - .78) * 1.2), z) for x in np.linspace(-.78, .78, 9)] for z in np.linspace(1.02, -1.0, 14)], CARPET, face=(0, 1, 0))
for x, w in ((-.466, .030), (-.330, .058)): box('pedal', (x, .315, .80), (w * 1.3, .085, .012), RUBBER, rot=turn(.5), bevel=.004); rod('pedal arm', (x, .33, .81), (x, .52, .90), .008, METAL)
box('footrest', (-.214, .31, .82), (.09, .20, .02), RUBBER, rot=turn(.7), bevel=.005)

# ---- outside: bonnet and wings (the same curves as the car seen from outside), wipers, mirrors ----
TOP = [(0, .66, 0), (.14, .745, .1), (.6, .860, .25), (1.1, .964, .06), (1.86, 1.4, .24)]; HALF, LEAN, PLAN = 1.775 / 2 - .008, .235, .19
def top_at(d):
    for i in range(1, len(TOP) - 1):
        x, y, r = TOP[i]
        if r and abs(d - x) < r: a, b = TOP[i - 1], TOP[i + 1]; s = (y - a[1]) / (x - a[0]); t = (b[1] - y) / (b[0] - x); u = d - x + r; return y - s * r + s * u + (t - s) * u * u / (4 * r)
    i = 1
    while TOP[i][0] < d: i += 1
    a, b = TOP[i - 1], TOP[i]; return a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0])
def width_at(d): return HALF - PLAN * .9 * clamp(1 - d / .75) ** 2.6
rows = []
for d in [.085, .11, .15, .2, .27, .35, .45, .56, .68, .80, .92, 1.0, 1.06, 1.095]:
    T, w = top_at(d), width_at(d); b = min(float(np.interp(d, [0, 1.3], [.84, .915])), T - .045); e = min(.075, (T - b) * .8); xt = w * .975 - max(0, T - e - b) * LEAN; half = [(w, b - .30), (w, b - .14), (w * .996, b - .05), (w * .975, b), (xt, T - e), (xt - e * .28, T - e * .38), (xt - e * .95, T - e * .06), (xt * .78, T + .010), (xt * .55, T + .011), (xt * .25, T + .009), (0, T + .008)]
    bow = lambda x: -PLAN * .5 * (x / HALF) ** 2 * clamp(1 - d / .8); rows.append([(x, y, 2.12 - d + bow(x)) for x, y in half] + [(-x, y, 2.12 - d + bow(x)) for x, y in half[-2::-1]])
grid('bonnet', rows, PAINT, face=(0, 3, 1.5), group='outside', angle=60)
for s in (-1, 1):
    line = []
    for d in np.linspace(.17, 1.085, 26): T, w = top_at(d), width_at(d); x = w * .975 - .115 + .02 * smooth(d, .6, 1.1); line.append(Vector((s * x, T + .0052 + .008 * (1 - ((x - .4) / .45) ** 2), 2.12 - d - PLAN * .5 * (x / HALF) ** 2 * clamp(1 - d / .8))))
    grid('shut line', [[p + Vector((-.0022, 0, 0)), p + Vector((.0022, 0, 0))] for p in line], RUBBER, face=(0, 3, 1.5), group='outside')
grid('cowl', [[(x, y - .006 * (x / .7) ** 2, z - .125 * abs(x / .72) ** 2.2) for z, y in ((1.13, .969), (1.10, .966), (1.075, .957), (1.052, .957), (1.035, .950))] for x in np.linspace(-.72, .72, 25)], RUBBER, face=(0, 3, 1.2), group='outside', angle=60)
def on_screen(x, up, off=.010): zc = 1.052 - .135 * abs(x / .745) ** 2.2; return Vector((x, .962 + up * .507 + off * .86, zc - up * .862 + off * .507))
for a, b, pivot in ((-.635, -.035, (-.655, .966, 1.0)), (.02, .47, (.0, .972, 1.075))):
    P = [on_screen(mix(a, b, t), .020 + .012 * math.sin(t * 3.1)) for t in np.linspace(0, 1, 13)]; sweep('wiper blade', P, ring(.006, .010, 3, 8), RUBBER, side=(0, .5, -.86), group='outside'); A = curve([pivot, Vector(pivot) + Vector((.10, .016, -.012)), (P[6] + Vector((-.06, .010, .006))), P[6] + Vector((0, .010, .004))], 12); sweep('wiper arm', A, ring(.007, .004, 3, 8), RUBBER, side=(0, .5, -.86), group='outside'); lathe('wiper pivot', pivot, (0, .86, .5), [(.014, -.02), (.014, .012), (.010, .017), (0, .018)], RUBBER, n=16, group='outside')
DM = dict(x=.922, y=1.030, z=.645, w=.087, h=.067)
def door_mirror(s):
    c = Vector((s * DM['x'], DM['y'], DM['z'])); rows = [[c + Vector((x, y - (.006 * k), d)) for x, y in ring(DM['w'] * k, DM['h'] * k, 3.6, 28)] for d, k in ((.088, .40), (.080, .64), (.060, .84), (.030, .96), (-.015, 1.0), (-.040, 1.0), (-.047, .985), (-.047, .945))]
    grid('mirror housing', rows, PAINT, close=True, face=None, group='outside', sub=1, angle=70); add('mirror nose', rows[0], [tuple(range(28))], PAINT, face=c + Vector((0, 0, 2)), group='outside'); add('mirror bed', [p + Vector((0, 0, .012)) for p in rows[-1]], [tuple(range(28))], RUBBER, face=c + Vector((0, 0, -2)), group='outside')
    grid('mirror rim', [rows[-1], [p + Vector((0, 0, .014)) for p in rows[-1]]], RUBBER, close=True, face=c + Vector((0, 0, -1)), group='outside')
    sweep('mirror arm', curve([(s * .755, .975, .745), (s * .795, .974, .715), (s * .840, .984, .685), (s * .880, 1.000, .672)], 9), ring(.038, .021, 3, 12), HARD, side=(0, 0, 1), group='outside', angle=70); box('side lamp', c + Vector((s * .040, .012, .066)), (.078, .012, .010), LAMP, rot=turn(0, s * .42), bevel=.004, group='outside')
both(door_mirror)

# Rubber grip inserts on alloy pedal faces, seat piping and console seams.
for x, width in ((-.466, .030), (-.330, .058)):
    c = Vector((x,.315,.80)); r = turn(.5)
    box('pedal plate', c + r @ Vector((0,0,-.007)), (width*1.23,.080,.003), METAL, rot=r, bevel=.001)
    for i in range(5):
        box('pedal grip', c + r @ Vector((0,(i-2)*.015,-.009)), (width,.006,.002), RUBBER, rot=r, bevel=.0008)
for s in (-1,1):
    for side in (-1,1):
        edge = [(s*.37+side*x, y, z) for x,y,z in [(.158,.49,-.079),(.172,.64,-.126),(.175,.79,-.179),(.159,.9,-.25),(.143,.969,-.317)]]
        sweep('bolster piping', curve(edge,22), ring(.002,.002,2,6), RED)
    sweep('console seam',curve([(s*.133,.685,.58),(s*.133,.783,.581),(s*.133,.906,.592)],12),ring(.0015,.0015,2,6),RED)
# ---- one mesh ----
bpy.ops.object.select_all(action='DESELECT')
for ob in objects:
    name = ob.name.split('.')[0]
    if name in ('middle pillar','belt anchor','belt'):
        ob.data.transform(Matrix.Translation((0,0,-.235)))
    if name in ('front seal','rear seal'):
        for v in ob.data.vertices:
            v.co.z -= .235 * (1 - smooth(abs(v.co.z+.19),.095,.53))
    ob.select_set(True)
bpy.context.view_layer.objects.active = objects[0]; bpy.ops.object.convert(target='MESH')
for ob in objects:
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.shade_smooth_by_angle(angle=math.radians(ob['ang']))
    me = ob.data; n = len(me.polygons)
    for name, v in (('part', ob['mat']), ('grp', ob['grp'])): a = me.attributes.new(name, 'INT', 'FACE'); a.data.foreach_set('value', np.full(n, v, np.int32))
# Moving parts are modelled in their own frames; for the bake they stand where they rest.
for ob in objects:
    g = GROUPS[ob['grp']]
    if g == 'wheel': ob.data.transform(Matrix.Translation(WC) @ Matrix.Rotation(TILT, 4, 'X'))
    elif g == 'lever': ob.data.transform(Matrix.Translation(LEVER))
mats = []
for i, k in enumerate(ALBEDO):
    m = bpy.data.materials.new('m%d' % i); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (k, k, k, 1); nt.links.new(d.outputs[0], o.inputs[0]); mats.append(m)
for ob in objects: ob.data.materials.clear(); ob.data.materials.append(mats[ob['mat']])
bpy.ops.object.select_all(action='DESELECT')
for ob in objects: ob.select_set(True)
bpy.context.view_layer.objects.active = objects[0]; bpy.ops.object.join(); cabin = bpy.context.view_layer.objects.active; cabin.name = 'cabin'
# Texture space goes where the driver looks: far and hidden parts are packed smaller.
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0, area_weight=.3, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
me = cabin.data; uv = me.uv_layers.active.data; co = np.zeros(len(uv) * 2, np.float32); uv.foreach_get('uv', co); co = co.reshape(-1, 2)
part = np.zeros(len(me.polygons), np.int32); me.attributes['part'].data.foreach_get('value', part); grp = np.zeros(len(me.polygons), np.int32); me.attributes['grp'].data.foreach_get('value', grp)
for p in me.polygons:
    c = p.center; far = c.z < -.35 or c.y < .45; k = .45 if far else .55 if grp[p.index] == 5 else .8 if part[p.index] == LIGHT else 1.
    for l in p.loop_indices: co[l] *= k
uv.foreach_set('uv', co.ravel())
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.0025, rotate=True, scale=True); bpy.ops.object.mode_set(mode='OBJECT')
print('cabin:', len(me.vertices), 'vertices', sum(len(p.vertices) - 2 for p in me.polygons), 'triangles')

# ---- light: sky above, a street of houses and tarmac below, through the windows only ----
walls = []
def wall(*v): walls.append(v)
def lid(s): wall((s * .80, .15, 1.1), (s * .80, .15, -1.7), (s * .80, belt(-1.7) - .012, -1.7), (s * .80, belt(1.1) - .012, 1.1))
both(lid); wall((-.8, .15, 1.1), (.8, .15, 1.1), (.8, .945, 1.055), (-.8, .945, 1.055)); wall((-.8, .15, -1.7), (.8, .15, -1.7), (.8, .915, -1.65), (-.8, .915, -1.65)); wall((-.8, .15, 1.1), (.8, .15, 1.1), (.8, .15, -1.7), (-.8, .15, -1.7)); wall((-.70, 1.44, .32), (.70, 1.44, .32), (.70, 1.44, -1.10), (-.70, 1.44, -1.10))
for s in (-1, 1): wall((s * .70, 1.44, .32), (s * .70, 1.44, -1.10), (s * .70, 1.385, -1.10), (s * .70, 1.385, .32))
me2 = bpy.data.meshes.new('walls'); me2.from_pydata([p for w in walls for p in w], [], [tuple(range(i * 4, i * 4 + 4)) for i in range(len(walls))]); me2.materials.append(mats[HARD]); blocker = bpy.data.objects.new('walls', me2); scene.collection.objects.link(blocker)
world = bpy.data.worlds.new('sky'); scene.world = world; world.use_nodes = True; nt = world.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground'); tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB'); mp = nt.nodes.new('ShaderNodeMapRange'); mp.inputs[1].default_value = -1; mp.inputs[2].default_value = 1
nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs[1], mp.inputs[0]); nt.links.new(mp.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], o.inputs[0]); e = ramp.color_ramp.elements
for i, (p, v) in enumerate([(0, .34), (.49, .30), (.53, .34), (.62, .95), (1, 1.05)]):
    k = e[i] if i < 2 else e.new(p); k.position = p; k.color = (v, v, v, 1)
scene.render.engine = 'CYCLES'; cy = scene.cycles
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'OPTIX'; prefs.get_devices(); [setattr(d, 'use', d.type == 'OPTIX') for d in prefs.devices]; cy.device = 'GPU'
except Exception as x: print('no gpu:', x)
SIZE = 1024; img = bpy.data.images.new('light', SIZE, SIZE, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
for m in mats: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n
if 'nobake' not in ARGS:
    cy.samples = 1500; cy.use_denoising = False; cy.max_bounces = 6; cy.diffuse_bounces = 5; scene.render.bake.use_pass_direct = True; scene.render.bake.use_pass_indirect = True; scene.render.bake.use_pass_color = False; scene.render.bake.margin = 5
    bpy.ops.object.select_all(action='DESELECT'); cabin.select_set(True); bpy.context.view_layer.objects.active = cabin; bpy.ops.object.bake(type='DIFFUSE')
    px = np.zeros(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(px); light = px.reshape(SIZE, SIZE, 4)[::-1, :, 0].copy()
    for _ in range(2):                                # even out the grain of the bake, but not across edges
        total, weight = light.copy(), np.ones_like(light)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx or dy: q = np.roll(light, (dy, dx), (0, 1)); w = np.exp(-((q - light) / (.02 + .07 * light)) ** 2) * (q > 0) * (light > 0); total += q * w; weight += w
        light = total / weight
    print('light', float(light.min()), float(light.mean()), float(light.max()))
    np.clip(np.sqrt(np.clip(light, 0, 1.2) / 1.2) * 255 + .5, 0, 255).astype(np.uint8).tofile(os.path.join(OUT, 'light.gray'))

# ---- file: header JSON, then positions (1/15000 m), normals, light uv, part, indices per group ----
me = cabin.data; me.calc_loop_triangles(); nl = len(me.loops); vi = np.zeros(nl, np.int32); me.loops.foreach_get('vertex_index', vi); pos = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', pos); pos = pos.reshape(-1, 3); nor = np.zeros(nl * 3, np.float32); me.corner_normals.foreach_get('vector', nor); nor = nor.reshape(-1, 3)
uvs = np.zeros(nl * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2); nt_ = len(me.loop_triangles); tri = np.zeros(nt_ * 3, np.int32); me.loop_triangles.foreach_get('loops', tri); tp = np.zeros(nt_, np.int32); me.loop_triangles.foreach_get('polygon_index', tp); lp = np.zeros(nl, np.int32)
for p in me.polygons: lp[p.loop_start:p.loop_start + p.loop_total] = p.index
g = grp[lp]; P = pos[vi].astype(np.float64); N = nor.astype(np.float64)
for i, name in enumerate(GROUPS):
    k = g == i
    if name == 'wheel': R = np.array(Matrix.Rotation(-TILT, 3, 'X')); P[k] = (P[k] - np.array(WC)) @ R.T; N[k] = N[k] @ R.T
    elif name == 'lever': P[k] -= np.array(LEVER)
key = np.concatenate([np.round(P * 15000), np.round(N * 127), np.round(np.clip(uvs, 0, 1) * 65535), part[lp][:, None]], 1).astype(np.int32); uniq, first, back_ = np.unique(key, axis=0, return_index=True, return_inverse=True); idx = back_.reshape(-1)[tri].reshape(-1, 3); tg = grp[tp]
o = np.argsort(tg, kind='stable'); idx = idx[o]; tg = tg[o]; order = {}; remap = np.full(len(uniq), -1, np.int64); seq = idx.ravel(); _, f = np.unique(seq, return_index=True); f.sort(); remap[seq[f]] = np.arange(len(f)); uniq = uniq[seq[f]]; idx = remap[idx]
ranges = {GROUPS[i]: [int((tg < i).sum() * 3), int((tg == i).sum() * 3)] for i in range(len(GROUPS))}
head = json.dumps(dict(carId='TOY_86', v=len(uniq), i=int(idx.size), groups=ranges, wheel=dict(c=list(WC), tilt=TILT), lever=list(LEVER), mirrors=MIRROR, door=DM)).encode(); head += b' ' * (-(len(head) + 4) % 4)
with open(os.path.join(OUT, 'cabin.bin'), 'wb') as fh:
    fh.write(struct.pack('<I', len(head))); fh.write(head); fh.write(uniq[:, 0:3].astype('<i2').tobytes()); fh.write(b'\0' * (len(uniq) * 6 % 4)); fh.write(np.concatenate([uniq[:, 3:6], uniq[:, 8:9]], 1).astype('<i1').tobytes()); fh.write(uniq[:, 6:8].astype('<u2').tobytes()); fh.write(idx.astype('<u4' if len(uniq) > 65535 else '<u2').tobytes())
print('file:', len(uniq), 'corners', idx.size // 3, 'triangles', os.path.getsize(os.path.join(OUT, 'cabin.bin')), 'bytes', ranges)

# ---- pictures for checking ----
shots = [a for a in ARGS[1:] if a.endswith('.png')]
if shots:
    TONE = [(.035, .035, .037), (.05, .05, .052), (.50, .48, .45), (.012, .012, .013), (.45, .45, .46), (.07, .07, .075), (.015, .015, .015), (.03, .03, .03), (.72, .72, .71), (.03, .03, .032), (.7, .68, .62)]; ROUGH = [.75, .5, .95, .1, .3, .95, .6, .5, .2, 1, .4]
    for i, m in enumerate(mats):
        nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfPrincipled'); b.inputs['Base Color'].default_value = (*TONE[i], 1); b.inputs['Roughness'].default_value = ROUGH[i]; b.inputs['Metallic'].default_value = .9 if i == METAL else 0; nt.links.new(b.outputs[0], o.inputs[0])
    blocker.hide_render = True; bg.inputs[1].default_value = 1.0; sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4; sun.angle = .01; so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so); so.rotation_mode = 'QUATERNION'; so.rotation_quaternion = Vector((-.45, .74, .5)).to_track_quat('Z', 'Y')
    cam = bpy.data.cameras.new('eye'); cam.clip_start = .02; co_ = bpy.data.objects.new('eye', cam); scene.collection.objects.link(co_); scene.camera = co_; scene.render.resolution_x, scene.render.resolution_y = 1600, 900; cam.sensor_fit = 'VERTICAL'; cy.samples = 64; cy.use_denoising = True; scene.view_settings.view_transform = 'AgX'; scene.view_settings.exposure = .6
    VIEW = dict(front=(EYE, 0, -.05, 60), down=(EYE, .30, -.62, 70), left=(EYE, 1.12, -.12, 60), right=(EYE, -1.0, -.18, 60), back=(EYE + Vector((.16, .02, .05)), 2.75, -.08, 65), wide=(Vector((.05, 1.22, -.95)), 0, -.16, 62), up=(EYE, .35, .35, 70), mirror=(EYE, .62, .02, 25))
    for path in shots:
        p, yaw, pitch, fov = VIEW[os.path.splitext(os.path.basename(path))[0].split('_')[-1]]; d = Vector((math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch))); r = d.cross(Vector((0, 1, 0))).normalized(); u = r.cross(d); co_.matrix_world = Matrix((( r.x, u.x, -d.x, p.x), (r.y, u.y, -d.y, p.y), (r.z, u.z, -d.z, p.z), (0, 0, 0, 1))); cam.angle_y = math.radians(fov); scene.render.filepath = path; bpy.ops.render.render(write_still=True)
