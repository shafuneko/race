"""Things standing beside the street: poles and wires, signals, signs, rails, trees and lamps."""
import math, random
import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import linemerge, unary_union
from network import HALF, VIEW, Line, area, left, polys, unit
from paint import lines, yaw


def clear_zones(N):
    """Places nothing may stand in: crossings, rail crossings, junction mouths and driveways."""
    z = [e.strip(s - 3.2, s + 3.2, 3) for e in N.edges for s, _ in e.zebra] + [c['edge'].strip(c['s'][0] - 4, c['s'][1] + 4, 4) for c in N.crossings]
    N.keep = z + N.throats; N.keep_tree = STRtree(N.keep)
    return N.keep


def blocked(N, p, r=.25):
    q = Point(p).buffer(r); return any(N.keep[i].intersects(q) for i in N.keep_tree.query(q))


def side(N, e, s, sgn):
    """Outer edge of the street space on one side."""
    p, t = e.axis.smooth(s); n = left(t) * sgn; g = N.cross(p, n); return p, t, n, (g[0] if g else e.width / 2)


def poles(N):
    N.poles, N.wires = [], []; ways = {}
    for e in N.edges:
        if not e.square and e.width > 2.4: ways.setdefault(e.way, []).append(e)
    solid = STRtree([b['shape'] for b in N.buildings]); ends = []
    for way, group in sorted(ways.items()):
        rnd = random.Random(int(way)); sgn = 1 if int(way) // 7 % 2 else -1; group.sort(key=lambda e: e.base); run = []; carry = rnd.uniform(4, 14)
        if group[0].spec.get('trees') or group[0].spec.get('lanes') == 4: gap = 34
        else: gap = 29
        for e in group:
            s = carry
            while s < e.axis.length:
                spot = None
                for shift in (0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6, 5, -5, 7, -7):
                    q = s + shift
                    if not (e.trim[0] + 1.2 < q < e.axis.length - e.trim[1] - 1.2): continue
                    p, t, n, d = side(N, e, q, sgn)
                    if d > e.width / 2 + 3 or max(abs(p)) > VIEW - 2: continue
                    c = p + n * (d - .32)
                    if blocked(N, c) or any(N.buildings[i]['shape'].distance(Point(c)) < .25 for i in solid.query(Point(c).buffer(.3))): continue
                    spot = (c, t); break
                if spot: run.append(len(N.poles)); N.poles.append({'at': spot[0], 'yaw': yaw(spot[1]), 'h': rnd.choice([10.6, 11.2, 11.8]), 'gear': rnd.random() < .42, 'lamp': rnd.random() < .62, 'rank': e.rank, 'way': way, 'out': -n if spot else n})
                s += gap * rnd.uniform(.9, 1.08)
            carry = max(0, s - e.axis.length)
        for a, b in zip(run, run[1:]):
            if math.dist(N.poles[a]['at'], N.poles[b]['at']) < 52: N.wires.append((a, b))
        if run: ends += [run[0], run[-1]]
    for i in ends:                                      # tie each run to its neighbour across the junction
        near = sorted((math.dist(N.poles[i]['at'], q['at']), j) for j, q in enumerate(N.poles) if q['way'] != N.poles[i]['way'])
        if near and near[0][0] < 34 and (near[0][1], i) not in N.wires and (i, near[0][1]) not in N.wires: N.wires.append((i, near[0][1]))
    N.drops = []; at = np.array([p['at'] for p in N.poles]); used = {}
    for b in N.buildings:
        if b['annex'] or b['bridge'] or b['shape'].area < 30: continue
        c = b['shape'].centroid; d = np.hypot(at[:, 0] - c.x, at[:, 1] - c.y); j = int(d.argmin())
        if d[j] > 27 or used.get(j, 0) > 7: continue
        used[j] = used.get(j, 0) + 1; q = b['shape'].exterior.interpolate(b['shape'].exterior.project(Point(at[j]))); N.drops.append((j, (q.x, q.y), min(b['h'] * .8, 3 * b['storeys'] - .2)))


def signals(N):
    """One mast per approach on the far left, with walking signals at each zebra."""
    N.heads, N.walkers = [], []
    for k in N.signals:
        for e, end in N.nodes[k]:
            if e.oneway and end == 0: continue
            t = -e.way_dir[end]; best = None                                        # travel direction into the junction
            for f, b in N.nodes[k]:
                c = float(np.dot(t, f.way_dir[b]))
                if (f, b) != (e, end) and c > .8 and (best is None or c > best[0]): best = (c, f, b)
            n = left(t); c0 = N.place[k]
            if best:
                _, f, b = best; d = max([f.trim[b]] + [(z[0] if b == 0 else f.axis.length - z[0]) + 2 for z in f.zebra if (z[0] if b == 0 else f.axis.length - z[0]) < 24]) + .9
                s = d if b == 0 else f.axis.length - d; p, u = f.axis.smooth(s); u = u if b == 0 else -u; m = left(u); l, r, spec = f.section(s); half = l if b == 0 else r
                g = N.cross(p, m); reach = min(half + .55, (g[0] - .3) if g else half + .55); at = p + m * reach; arm = max(1.2, reach - half * .5)
            else:
                d = 2.
                while d < 22 and N.drive.contains(Point(c0 + t * d)): d += .5
                at = c0 + t * (d + .4) + n * 1.2; arm = .4; u = t
            N.heads.append({'node': k, 'edge': e, 'end': end, 'at': at, 'face': yaw(-t), 'arm': arm, 'side': yaw(-left(u))})
        for e, end in N.nodes[k]:
            for s, _ in e.zebra:
                d = s if end == 0 else e.axis.length - s
                if d > 24: continue
                for sgn in (1, -1):
                    q = s + (2.3 if end == 0 else -2.3); p, t, n, out = side(N, e, q, sgn); l, r, spec = e.section(q); half = l if sgn > 0 else r
                    N.walkers.append({'node': k, 'edge': e, 'end': end, 'at': p + n * min(half + .55, out - .25), 'face': yaw(-n)})


def signs(N):
    N.signs = []
    def put(kind, e, s, sgn, face, inset=.3, h=2.1):
        p, t, n, out = side(N, e, s, sgn); l, r, spec = e.section(s); half = l if sgn > 0 else r
        d = min(half + .4, out - .2) if spec.get('kerb', 'none') != 'none' else out - inset
        # Never on the carriageway itself, where a side street opens it up.
        while N.drive.contains(Point(p + n * (d - .12))) and N.drive.boundary.distance(Point(p + n * d)) > .3 and d < e.width / 2 + 5: d += .15
        q = p + n * d
        if max(abs(q)) < VIEW and not any(N.keep[i].contains(Point(q)) for i in N.keep_tree.query(Point(q)) if i >= len(N.keep) - len(N.throats)): N.signs.append({'k': kind, 'at': q, 'yaw': face, 'h': h})
    for x in N.stops:
        e, end = x['edge'], x['end']
        if x['kind'] != 'stop' or not x['painted']: continue
        s = x['d'] - .3 if end == 0 else e.axis.length - x['d'] + .3; t = e.axis.smooth(s)[1] * (-1 if end == 0 else 1)
        put('stop', e, s, -1 if end == 0 else 1, yaw(-t))
    for e in N.edges:
        L = e.axis.length
        for s, light in e.zebra:
            if not light and e.rank > 0:
                for sgn in (1, -1): put('zebra', e, s - 2.6 * sgn, sgn, yaw(-e.axis.smooth(s)[1] * sgn), h=2.3)
        if e.spec.get('limit') and L > 60:
            for sgn in (1, -1):
                s = e.trim[0] + 16 if sgn > 0 else L - e.trim[1] - 16; put(f"limit{e.spec['limit']}", e, s, sgn, yaw(-e.axis.smooth(s)[1] * sgn), h=2.4)
        if e.oneway and not e.square and L > 25:
            s = e.trim[0] + 1.5; put('oneway', e, s, 1, yaw(-e.axis.smooth(s)[1]))
            s = L - e.trim[1] - 1.5; put('noentry', e, s, -1, yaw(e.axis.smooth(s)[1]))
    for c in N.crossings:
        e = c['edge']
        for sgn, s in ((1, c['s'][0] - 38), (-1, c['s'][1] + 38)):
            if e.trim[0] + 2 < s < e.axis.length - e.trim[1] - 2: put('rail', e, s, sgn, yaw(-e.axis.smooth(s)[1] * sgn), h=2.3)
    N.stopposts = []
    for p, t in N.osm.nodes.values():
        if t.get('highway') != 'bus_stop' or max(abs(p[0]), abs(p[1])) > VIEW: continue
        d, s, off, e = min(((*e.axis.locate(p), e) for e in N.edges), key=lambda x: x[0])
        if d < 12:
            q, u, n, out = side(N, e, s, 1 if off > 0 else -1); l, r, spec = e.section(s); half = l if off > 0 else r; at = q + n * min(half + .6, out - .3)
            # In the station square the stop is mapped on the carriageway: put it on the pavement beside it.
            if e.square: at = next((q + n * (k * .25 + .45) for k in range(4, 80) if N.pave.contains(Point(q + n * k * .25))), at)
            N.stopposts.append({'at': at, 'yaw': yaw(-n), 'name': t.get('name', '')})
        else: N.stopposts.append({'at': np.array(p), 'yaw': 0., 'name': t.get('name', '')})


def verge(N):
    """Kerbs, guard pipes, avenue trees, lamps and dropped kerbs."""
    walk = N.pave; edge = N.drive.buffer(.02).intersection(walk.boundary); edge = linemerge(edge) if edge.geom_type in ('MultiLineString', 'GeometryCollection') and lines(edge) else edge
    N.kerbs = []
    for g in lines(edge):
        g = g.simplify(.03); q = Line(g.coords); p, t = q.at(q.length / 2)
        if q.length < .5: continue
        N.kerbs.append(q if walk.buffer(.05).contains(Point(p + left(t) * .2)) else Line(q.p[::-1]))
    N.lowered = []
    for e in N.edges:
        for s, light in e.zebra:
            p, t = e.axis.smooth(s); l, r, spec = e.section(s); n = left(t)
            if spec.get('kerb', 'none') != 'none' or e.square or 'kerb' in str(R_NEAR(N, e)):
                for sgn, half in ((1, l), (-1, r)): N.lowered.append((p + n * sgn * half, t, 2.2))
    for q in N.throats:
        c = list(q.exterior.coords); a, b = np.array(c[3]), np.array(c[2]); m = (a + b) / 2; t = unit(a, b)
        if walk.distance(Point(m)) < .9: N.lowered.append((m, t, math.dist(a, b) / 2))
    N.rails_, N.avenue, N.lamps, N.hedges = [], [], [], []
    for e in N.edges:
        if e.square or 'kerb' not in str(e.spec): continue
        L = e.axis.length
        for sgn in (1, -1):
            rnd = random.Random(int(e.way) + sgn); s = e.trim[0] + 3; run = []
            tree_next, lamp_next = s + rnd.uniform(1, 4), s + (6 if sgn > 0 else 22)
            while s < L - e.trim[1] - 3:
                p, t = e.axis.smooth(s); l, r, spec = e.section(s); n = left(t) * sgn; half = l if sgn > 0 else r; q = p + n * (half + .28)
                ok = spec.get('kerb', 'none') != 'none' and not blocked(N, q, .15) and walk.contains(Point(p + n * (half + .5)))
                if spec.get('trees'):
                    c = p + n * (half + .95)
                    if ok and s >= tree_next and not blocked(N, c, .6): N.avenue.append((c, rnd.random())); tree_next = s + rnd.uniform(7.4, 9)
                    if ok: run.append(p + n * (half + .75))
                elif ok: run.append(q)
                if (not ok or s + 1 >= L - e.trim[1] - 3) and run:
                    if len(run) > 3: (N.hedges if spec.get('trees') else N.rails_).append(run)
                    run = []
                if s >= lamp_next and (spec.get('trees') or spec.get('lanes') == 4) and ok: N.lamps.append((p + n * (half + .45), yaw(-n))); lamp_next = s + 33
                s += 1.
    # rail fence: the long sides of the rail land only
    N.rail_fence = []
    for g in lines(linemerge(N.rail_land.boundary) if N.rail_land.boundary.geom_type == 'MultiLineString' else N.rail_land.boundary):
        q = Line(g.simplify(.05).coords); run = []
        for i in range(int(q.length / 2) + 1):
            p, t = q.at(i * 2); tr = N.tracks[0]; u = tr.smooth(tr.locate(p)[1])[1]
            if abs(float(np.dot(t, u))) > .93: run.append(p + (left(t) * .25 if N.rail_land.contains(Point(p + left(t) * .3)) else -left(t) * .25))
            else:
                if len(run) > 2: N.rail_fence.append(run)
                run = []
        if len(run) > 2: N.rail_fence.append(run)


def R_NEAR(N, e): return [f.spec for k in (e.a, e.b) for f, _ in N.nodes[k]]


def planting(N):
    """Trees in woods and parks, rows in fields."""
    N.wood, N.rows = [], []; rnd = random.Random(11)
    for kind, g in N.zones:
        if kind not in ('wood', 'park'): continue
        gap = 5.2 if kind == 'wood' else 11
        for p in polys(g):
            inner = p.buffer(-1.4)
            if inner.is_empty: continue
            x0, y0, x1, y1 = inner.bounds; y = y0
            while y < y1:
                x = x0
                while x < x1:
                    c = (x + rnd.uniform(-.38, .38) * gap, y + rnd.uniform(-.38, .38) * gap)
                    if inner.contains(Point(c)): N.wood.append((c, rnd.random(), kind))
                    x += gap
                y += gap
