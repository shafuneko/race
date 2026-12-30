"""Ground height, building footprints, plots, walls, parking and planting."""
import json, math, random
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
import shapely
from shapely import STRtree, coverage_simplify, make_valid, prepare, voronoi_polygons
from shapely.geometry import LineString, MultiPoint, MultiPolygon, Point, Polygon, box
from shapely.ops import linemerge, unary_union
from geo import Elevation, en, tiles
from network import HALF, VIEW, Line, Tiles, area, left, polys, unit
from paint import lines

STEP, REACH, DATUM = 4., HALF + 90., 71.


def ground(N, raw):
    """Smooth height grid: level across each street, gentle along it, faithful elsewhere."""
    dem = Elevation(raw + '/dem'); n = int(2 * REACH / STEP) + 1; axis = np.arange(n) * STEP - REACH
    H = np.array([[dem.at(e, m) for e in axis] for m in axis])                      # rows north-up
    fill = np.isnan(H); H[fill] = np.nanmedian(H); W = np.where(fill, .02, .6)
    P, Z, G = [], [], []
    def follow(line, sigma, half, weight):
        s = np.arange(0, line.length + .1, 3); z = np.array([dem.at(*line.at(v)[0]) for v in s])
        if np.isnan(z).all(): return
        z = np.where(np.isnan(z), np.nanmedian(z), z)
        k = np.exp(-.5 * ((s[:, None] - s[None]) / sigma) ** 2); z = (k * z).sum(1) / k.sum(1)
        for v, h in zip(s, z): P.append(line.at(v)[0]); Z.append(h); G.append((half, weight))
    for e in N.edges: follow(e.axis, 11, e.width / 2 + 1, 5)
    for t in N.tracks: follow(t, 45, 5, 14)
    P = np.array(P); Z = np.array(Z); G = np.array(G); num = np.zeros_like(H); den = np.zeros_like(H)
    for (x, y), z, (half, weight) in zip(P, Z, G):
        r = half + STEP; i0, i1 = int((x - r + REACH) // STEP), int((x + r + REACH) // STEP) + 1; j0, j1 = int((y - r + REACH) // STEP), int((y + r + REACH) // STEP) + 1
        for j in range(max(0, j0), min(n, j1 + 1)):
            for i in range(max(0, i0), min(n, i1 + 1)):
                d = math.hypot(axis[i] - x, axis[j] - y)
                if d < r: w = weight * (1 - d / r) ** 1.2; num[j, i] += w * z; den[j, i] += w
    road = den > 0; W = np.where(road, W * .15 + np.minimum(den, 9), W); H = np.where(road, (H * .1 + num) / (.1 + den), H)
    N1 = n * n; D = sp.diags([1, -2, 1], [0, 1, 2], shape=(n - 2, n), dtype=float); I = sp.identity(n)
    A = sp.diags(W.ravel()) + 2.2 * (sp.kron(I, D.T @ D) + sp.kron(D.T @ D, I)); x, info = spl.cg(A.tocsr(), W.ravel() * H.ravel(), x0=H.ravel(), rtol=1e-7, maxiter=1500)
    if info or not np.isfinite(x).all(): raise ValueError('Invalid elevation grid')
    N.height = x.reshape(n, n) - DATUM
    return N.height


def tidy(p, tol=.12):
    """Outline with collinear points removed, counter-clockwise."""
    q = shapely.geometry.polygon.orient(Polygon(p.exterior).simplify(tol), 1.)
    return q if q.is_valid and q.area > 3 else shapely.geometry.polygon.orient(p, 1.)


def buildings(N, raw):
    got = []
    for b in json.load(open(raw + '/buildings.json', encoding='utf-8')):
        ring = [en(la, lo) for lo, la in b['rings'][0]]; p = make_valid(Polygon(ring))
        p = max(polys(area(p)), key=lambda q: q.area, default=None)
        if p is None or p.area < 3.5: continue
        c = p.centroid; r = max(abs(c.x), abs(c.y)); h = b['measured'] or b['height']
        if r > VIEW + 100: continue
        b.update(shape=tidy(p), far=r > VIEW - 5, h=max(2.2, h)); got.append(b)
    corridor = unary_union([LineString(t.p).buffer(3.2) for t in N.tracks]) if N.tracks else Polygon()
    for b in got:
        b['bridge'] = b['shape'].intersection(corridor).area > 6
        s = b['storeys']
        if not s: s = max(1, round((b['h'] - .8) / 2.9))
        b['storeys'] = int(min(s, max(1, b['h'] // 2.3)))
        b['annex'] = b['shape'].area < 24 or b['cls'] == '普通無壁舎' or (b['use'] == '不明' and b['h'] < 3.6 and b['shape'].area < 60)
    N.buildings = [b for b in got if not b['far']]; N.far = [b for b in got if b['far']]
    # footprints may not reach into the carriageway or stand on the pavement
    for b in N.buildings:
        if b['bridge']: continue
        cut = b['shape'].difference(N.local.near(b['shape']).buffer(.05)); best = max(polys(area(cut)), key=lambda q: q.area, default=None)
        if best is not None and best.area > b['shape'].area * .55: b['shape'] = tidy(best, .05)
        else: b['drop'] = True
    N.buildings = [b for b in N.buildings if not b.get('drop')]
    return N.buildings


CLASS = {'畑': 'field', '田': 'field', '山林': 'wood', '水面': 'water', '公共空地': 'park', 'その他③': 'asphalt', '低未利用': 'bare', 'その他④': 'bare', '道路用地': 'asphalt', 'その他自然地': 'weeds'}


def plots(N, raw):
    """Give every main building a plot: Voronoi cells of the footprints inside each block."""
    box_ = box(-VIEW, -VIEW, VIEW, VIEW); track = unary_union([LineString(t.p).buffer(4.6) for t in N.tracks]) if N.tracks else Polygon()
    N.rail_land = area(track.difference(N.space).intersection(box_)); taken = [N.space.intersection(box_), N.rail_land]; special = []
    footprints = STRtree([b['shape'] for b in N.buildings])
    for rings, a in tiles(raw + '/landuse'):
        kind = next((v for k, v in CLASS.items() if a.get('luse_class', '').startswith(k)), None)
        if not kind or len(rings[0]) < 4: continue
        p = area(make_valid(Polygon(rings[0], [h for h in rings[1:] if len(h) > 3])).intersection(box_)); special.append((kind, p))
    M = N.osm
    for n, t in M.ways.values():
        if len(n) < 4 or n[0] != n[-1]: continue
        kind = {'forest': 'wood', 'cemetery': 'grave', 'grass': 'weeds'}.get(t.get('landuse')) or {'park': 'park'}.get(t.get('leisure')) or {'parking': 'asphalt'}.get(t.get('amenity'))
        if kind and t.get('landuse') != 'residential': special.append((kind, area(make_valid(Polygon(M.line(n))).intersection(box_))))
    used = unary_union(taken); N.zones = []; houses = unary_union([b['shape'].buffer(1.2) for b in N.buildings if not b['annex']])
    for kind in ('wood', 'water', 'grave', 'field', 'park', 'asphalt', 'weeds', 'bare'):       # earlier kinds win where they overlap
        q = area(unary_union([p for k, p in special if k == kind and not p.is_empty]).difference(used))
        if kind not in ('wood', 'park'): q = area(q.difference(houses))
        q = area(MultiPolygon([x for x in polys(area(q.buffer(-.4).buffer(.4))) if x.area > 12]))
        if not q.is_empty: N.zones.append((kind, q)); used = unary_union([used, q])
    free = area(box_.difference(used)); prepare(free); pts, own, seen = [], [], set()
    mains = [i for i, b in enumerate(N.buildings) if not b['annex'] and not b['bridge']]
    for i in mains:
        ring = N.buildings[i]['shape'].buffer(-.15, join_style=2); ring = ring if isinstance(ring, Polygon) and not ring.is_empty else N.buildings[i]['shape']
        L = ring.exterior.length; k = max(4, int(L / 1.1))
        for j in range(k):
            c = ring.exterior.interpolate(L * j / k); c = (round(c.x, 1), round(c.y, 1))
            if c not in seen: seen.add(c); pts.append(Point(c)); own.append(i)
    cells = shapely.get_parts(voronoi_polygons(MultiPoint(pts), extend_to=box_)); group = {}
    for j, c in zip(*STRtree(cells).query(np.array(pts, dtype=object), predicate='within')): group.setdefault(own[j], []).append(cells[c])
    raw_plots = []
    open_land = Tiles(free)
    for i, g in group.items():
        p = shapely.union_all([make_valid(c) for c in g], grid_size=.01); p = area(p.intersection(open_land.near(p))); parts = [q for q in polys(p) if q.intersects(N.buildings[i]['shape'])]
        if parts: raw_plots.append((i, max(parts, key=lambda q: q.area)))
    shapes = [max(polys(area(p.buffer(0))), key=lambda q: q.area) for _, p in raw_plots]
    try: shapes = list(coverage_simplify(shapes, .55))
    except Exception as e: print('coverage simplify skipped:', e)
    N.plots = []
    for (i, _), p in zip(raw_plots, shapes):
        p = max(polys(area(p)), key=lambda q: q.area, default=None)
        if p is None: continue
        N.plots.append({'b': i, 'shape': shapely.geometry.polygon.orient(p, 1.), 'use': N.buildings[i]['use'], 'extra': []})
    index = STRtree([q['shape'] for q in N.plots])
    for i, b in enumerate(N.buildings):
        if b['annex']:
            near = [j for j in index.query(b['shape']) if N.plots[j]['shape'].intersection(b['shape']).area > .4 * b['shape'].area]
            if near: N.plots[near[0]]['extra'].append(i); b['plot'] = near[0]
    for j, q in enumerate(N.plots): N.buildings[q['b']]['plot'] = j
    left_over = area(free.difference(unary_union([q['shape'] for q in N.plots]).buffer(.05))); left_over = area(area(left_over.buffer(-.6).buffer(.55)).simplify(.12)); left_over = area(MultiPolygon([q for q in polys(left_over) if q.area > 4]))
    N.zones.append(('bare', left_over))
    return N.plots


def faces(N):
    """Per wall: distance to the street in front of it and the clearance to the next building."""
    tree = STRtree([b['shape'] for b in N.buildings])
    for b in N.buildings:
        ring = list(b['shape'].exterior.coords); b['street'], b['clear'] = [], []
        for p, q in zip(ring, ring[1:]):
            t = unit(p, q); n = -left(t); m = (np.array(p) + q) / 2                 # outward for a counter-clockwise ring
            ray = LineString([m + n * .12, m + n * 26]); hit = ray.intersection(N.local.near(ray)); d = 26 if hit.is_empty else Point(m).distance(hit)
            c = 12.
            for j in tree.query(LineString([m + n * .12, m + n * 12])):
                if N.buildings[j] is b: continue
                x = LineString([m + n * .12, m + n * 12]).intersection(N.buildings[j]['shape'])
                if not x.is_empty: c = min(c, Point(m).distance(x))
            b['street'].append(d if d < c + 1.5 else 26.); b['clear'].append(c)


def frontage(N, plot):
    """Runs of the plot boundary that touch the street, each as a Line with the street on its right."""
    p = plot['shape']; ring = p.exterior; near = N.local.near(p, 1).intersection(p.buffer(2)).buffer(.75); out = []
    g = ring.intersection(near); g = linemerge(g) if g.geom_type == 'MultiLineString' else g
    for x in lines(g):
        if x.length < 1.2: continue
        q = Line(x.coords); m, t = q.at(q.length / 2); inside = p.contains(Point(m + left(t) * .4))
        out.append(q if inside else Line(q.p[::-1]))
    return sorted(out, key=lambda q: -q.length)


HOME = {'住宅', '共同住宅', '店舗等併用住宅', '作業所併用住宅', '店舗等併用共同住宅'}


def yards(N):
    """Walls, gates, car spaces, carports, hedges and garden trees for every plot."""
    N.fences, N.cars, N.ports, N.trees, N.throats, N.shrubs = [], [], [], [], [], []
    N.paths = area(unary_union([LineString(N.osm.line(n)).buffer(1.1) for n, t in N.osm.ways.values() if t.get('highway') in ('footway', 'pedestrian', 'path') and t.get('area') != 'yes' and len(N.osm.line(n)) > 1 and t.get('bridge') != 'yes']).difference(N.space).intersection(box(-VIEW, -VIEW, VIEW, VIEW)))
    walls = STRtree([b['shape'] for b in N.buildings]); ways = Tiles(N.paths)
    for j, plot in enumerate(N.plots):
        rnd = random.Random(j * 7919 + 13); b = N.buildings[plot['b']]; p = plot['shape']; keep = ways.near(p); home = b['use'] == '住宅' or (b['use'] == '不明' and b['storeys'] <= 3 and b['shape'].area < 220)
        solid = unary_union([N.buildings[k]['shape'] for k in walls.query(p) if N.buildings[k]['shape'].intersects(p)]); fronts = frontage(N, plot); open_ = area(p.difference(solid.buffer(.05)))
        depth = fronts and fronts[0].length > 2; plot['front'] = fronts; spaces = []; used = solid.buffer(.12)
        shop = b['use'] in ('商業施設', '店舗等併用住宅', '店舗等併用共同住宅', '業務施設')
        want = (2 if b['shape'].area > 95 and rnd.random() < .35 else 1) if home and rnd.random() < .86 else (3 if shop else 6 if b['use'] == '共同住宅' else 2)
        for f in fronts:
            s = .15 + rnd.random() * .3
            order = list(np.arange(s, max(s + .01, f.length - 2.45), .35))
            if rnd.random() < .5: order.reverse()
            for s in order:
                if len(spaces) >= want: break
                a, t = f.at(s); n = left(t); w = 2.5
                if f.at(s + w)[1] @ t < .985: continue
                rect = Polygon([a + n * .1, a + t * w + n * .1, a + t * w + n * 4.9, a + n * 4.9])
                if p.buffer(.12).contains(rect) and not rect.intersects(used) and not rect.intersects(keep):
                    spaces.append((s, s + w, f, rect)); used = used.union(rect.buffer(.05))
            if len(spaces) < want and home and not spaces:                          # parallel space along a shallow front
                for s in np.arange(.3, max(.31, f.length - 5.1), .5):
                    a, t = f.at(s); n = left(t)
                    if f.at(s + 5)[1] @ t < .99: continue
                    rect = Polygon([a + n * .1, a + t * 5 + n * .1, a + t * 5 + n * 2.1, a + n * 2.1])
                    if p.buffer(.12).contains(rect) and not rect.intersects(used): spaces.append((s, s + 5, f, rect)); used = used.union(rect.buffer(.05)); break
        for s0, s1, f, rect in spaces:                         # keep the way in clear of poles and rails
            a, t = f.at(s0); c, _ = f.at(s1); n = left(t); N.throats.append(Polygon([a - t * .3 - n * 3.4, c + t * .3 - n * 3.4, c + t * .3, a - t * .3]))
        for s0, s1, f, rect in spaces:
            a, t = f.at((s0 + s1) / 2); n = left(t); long = s1 - s0 > 3; at = a + n * (1.1 if long else 2.55); d = t if long else (n if rnd.random() < .55 else -n)
            if rnd.random() < (.72 if home else .55): N.cars.append((at, d, rnd.randrange(1 << 16), 'yard'))
            if home and not long and rnd.random() < .3 and not plot['extra']: N.ports.append((a + n * 2.6, n, s1 - s0, rnd.randrange(4)))
        style = rnd.random(); old = b['storeys'] <= 2 and rnd.random() < .45
        kind = ('block' if style < .34 else 'low' if style < .56 else 'hedge' if style < .7 else 'mesh' if style < .78 else 'open') if home else ('mesh' if b['use'] in ('文教厚生施設', '供給処理施設', '官公庁施設', '運輸倉庫施設', '工場') else 'open' if shop or style < .55 else 'low')
        gate = None
        for f in fronts:
            if f.length < 1.8: continue
            free = [(0, f.length)]
            for s0, s1, g, _ in spaces:
                if g is f: free = [r for a, c in free for r in ((a, min(c, s0 - .05)), (max(a, s1 + .05), c)) if r[1] - r[0] > .3]
            if gate is None and free:
                a, c = max(free, key=lambda r: r[1] - r[0])
                if c - a > 1.1:
                    m = a + (c - a) * (.25 + .5 * rnd.random()); w = min(1.25, (c - a) * .7) / 2; gate, t = f.at(m); n = left(t); plot['gate'] = gate; N.throats.append(Polygon([gate - t * .8 - n * 2.6, gate + t * .8 - n * 2.6, gate + t * .8, gate - t * .8]))
                    free = [r for x, y in free for r in ((x, min(y, m - w)), (max(x, m + w), y)) if r[1] - r[0] > .3]
            if kind == 'open': continue
            for a, c in free:
                q = [f.at(v)[0] + left(f.at(v)[1]) * .12 for v in np.linspace(a, c, max(2, int((c - a) / 4) + 2))]; mid = LineString(q)
                if mid.distance(solid) < .22 or mid.intersects(keep): continue
                N.fences.append((kind, q, rnd.randrange(1 << 16)))
        plot['kind'] = kind; plot['home'] = home
        ring = p.exterior
        # planting in what is left of the garden
        yard = area(open_.buffer(-.55).difference(unary_union([r.buffer(.35) for *_, r in spaces]) if spaces else Polygon()))
        yard = area(yard.difference(Point(gate).buffer(1.6))) if gate is not None else yard
        green = home and kind != 'open' or b['use'] in ('文教厚生施設',) or (home and rnd.random() < .5)
        for q in polys(yard):
            if q.area < 1.2: continue
            x0, y0, x1, y1 = q.bounds; count = min(9, q.area * (.13 if green else .03) + rnd.random())
            for _ in range(int(count)):
                for _ in range(6):
                    c = (x0 + (x1 - x0) * rnd.random(), y0 + (y1 - y0) * rnd.random())
                    if q.contains(Point(c)):
                        room = q.exterior.distance(Point(c)); big = room > 1.1 and rnd.random() < .3
                        (N.trees if big else N.shrubs).append((c, rnd.random(), min(2.2, .7 + room) if big else min(.9, .35 + room), 'garden')); break
        plot['ground'] = 'gravel' if home and kind != 'open' else 'concrete' if home or shop else 'asphalt'
        plot['paved'] = [r for *_, r in spaces]
    # shared boundaries between plots
    seen = STRtree([q['shape'] for q in N.plots]); solid = STRtree([b['shape'] for b in N.buildings]); N.sides = []
    for j, a in enumerate(N.plots):
        for k in seen.query(a['shape']):
            if k <= j: continue
            c = N.plots[k]
            if not (a['home'] or c['home']): continue
            g = a['shape'].exterior.intersection(c['shape'].exterior.buffer(.06)); g = linemerge(g) if g.geom_type == 'MultiLineString' else g
            for x in lines(g):
                if x.length < 2: continue
                x = x.simplify(.15); near = [b for b in solid.query(x.buffer(.3)) if N.buildings[b]['shape'].distance(x) < .2]
                if near: x = x.difference(unary_union([N.buildings[b]['shape'].buffer(.22) for b in near]))
                for y in lines(x):
                    if y.length > 1.5: N.sides.append((list(y.coords), random.Random(j * 31 + int(k)).randrange(1 << 16)))
    return N.fences


def parking(N):
    """Marked bays in surface car parks, some of them taken."""
    N.bays = []; lots = [q for kind, g in N.zones if kind == 'asphalt' for q in polys(g) if q.area > 60]; solid = unary_union([b['shape'].buffer(.3) for b in N.buildings]); rnd = random.Random(5)
    for q in lots:
        q = q.difference(solid)
        for part in polys(area(q)):
            if part.area < 55: continue
            r = part.minimum_rotated_rectangle; c = list(r.exterior.coords); t = unit(c[0], c[1]) if math.dist(c[0], c[1]) > math.dist(c[1], c[2]) else unit(c[1], c[2]); n = left(t); o = np.array(r.centroid.coords[0])
            Lx = max(abs(np.dot(np.subtract(v, o), t)) for v in c); Ly = max(abs(np.dot(np.subtract(v, o), n)) for v in c); rows = []; y = -Ly + .1; flip = 1
            while y + 4.9 <= Ly + .05:
                rows.append((y, flip)); y += 4.9 + (5.4 if flip > 0 else 0); flip = -flip
            ok = prepare(part)
            for y, flip in rows:
                x = -Lx + .1
                while x + 2.5 <= Lx:
                    a = o + t * x + n * y; rect = Polygon([a, a + t * 2.5, a + t * 2.5 + n * 4.9, a + n * 4.9])
                    if part.buffer(.15).contains(rect):
                        N.bays.append((a, t, n));
                        if rnd.random() < .58: N.cars.append((a + t * 1.25 + n * 2.45, n if rnd.random() < .5 else -n, rnd.randrange(1 << 16), 'lot'))
                    x += 2.5
    return N.bays
