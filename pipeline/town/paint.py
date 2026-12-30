"""Junction rules, level crossings and road paint for the street network."""
import math
import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from network import DRIVE, HALF, VIEW, Line, left, unit


def lines(g):
    if g.is_empty: return []
    return [x for x in getattr(g, 'geoms', [g]) if isinstance(x, LineString) and x.length > .3]


def yaw(t): return math.atan2(t[0], -t[1])          # heading in the game frame: x east, z south


def pocket(e, end=None):
    """The street's right-turn pocket, only for the piece that reaches the signal."""
    p = e.spec.get('pocket')
    if not p or not (e.base < 1 if p['end'] == 'a' else e.base + e.axis.length > e.way_length - 2): return None
    return p if end is None or p['end'] == 'ab'[end] else None


def rules(N):
    """Trim streets at junctions, choose who has priority, and place crossings and stop lines."""
    M = N.osm; N.signals = {k for k, (p, t) in M.nodes.items() if t.get('highway') == 'traffic_signals' and len(N.nodes.get(k, [])) >= 3}
    for e in N.edges: e.way_dir = {0: e.axis.smooth(min(8, e.axis.length / 2), 4)[1], 1: -e.axis.smooth(max(e.axis.length - 8, e.axis.length / 2), 4)[1]}
    N.through = {}
    for k, ends in N.nodes.items():
        if len(ends) < 3: continue
        best = None
        for i in range(len(ends)):
            for j in range(i + 1, len(ends)):
                (e, a), (f, b) = ends[i], ends[j]; bend = -float(np.dot(e.way_dir[a], f.way_dir[b]))
                score = (min(e.rank, f.rank) * 3 + max(e.rank, f.rank) + min(e.width, f.width) * .35 + bend * 2.4 + (3 if e.way == f.way else 0))
                if best is None or score > best[0]: best = (score, (e, a), (f, b))
        N.through[k] = [best[1], best[2]]
    # distance from each junction to the first clear cross-section
    for k, ends in N.nodes.items():
        for e, end in ends:
            if len(ends) < 3: e.trim[end] = 0.; continue
            others = [f.strip(0 if b == 0 else max(0, f.axis.length - 26), min(26, f.axis.length) if b == 0 else None, .15) for f, b in ends
                      if (f, b) != (e, end) and float(np.dot(e.way_dir[end], f.way_dir[b])) > -.94]
            U = unary_union(others) if others else Polygon(); d = 0
            while d < min(24, e.axis.length * .46):
                s = d if end == 0 else e.axis.length - d; p, t = e.axis.smooth(s); l, r, _ = e.section(s); n = left(t)
                if not LineString([p + n * l, p - n * r]).intersects(U): break
                d += .5
            e.trim[end] = d + (1.2 if d else 0)
    # mapped crossings that sit on a street, plus one per leg where a signal has none mapped
    for e in N.edges:
        e.zebra = []
        for r in e.refs:
            p, t = M.nodes[r]
            if t.get('highway') == 'crossing' and r not in (e.a, e.b):
                d, s, _ = e.axis.locate(p)
                if d < 4: e.zebra.append([s, t.get('crossing') == 'traffic_signals'])
    for k in N.signals:
        for e, end in N.nodes[k]:
            s = lambda z: z[0] if end == 0 else e.axis.length - z[0]
            near = [z for z in e.zebra if s(z) < 24]
            for z in near: z[1] = True
            if not near and e.width >= 5 and e.axis.length > 20:
                d = e.trim[end] + 2.6; e.zebra.append([d if end == 0 else e.axis.length - d, True])
    # crossings may not sit inside the junction mouth
    for e in N.edges:
        for z in e.zebra:
            for end in (0, 1):
                d = z[0] if end == 0 else e.axis.length - z[0]
                if d < 24 and len(N.nodes[e.a if end == 0 else e.b]) > 2:
                    d = max(d, e.trim[end] + 2.1); z[0] = d if end == 0 else e.axis.length - d
    N.stops = []
    for k, ends in N.nodes.items():
        if len(ends) < 3: continue
        main = [(id(e), a) for e, a in N.through[k]]
        for e, end in ends:
            if e.square: continue
            if e.oneway and end == 0: continue        # nobody arrives against a one-way street
            kind = 'signal' if k in N.signals else None if (id(e), end) in main else 'stop'
            if kind is None: continue
            d = e.trim[end]
            for z in e.zebra:
                q = z[0] if end == 0 else e.axis.length - z[0]
                if q < 26: d = max(d, q + 2 + (1.6 if kind == 'signal' else 1.2))
            d = min(d + (.4 if kind == 'stop' else 0), e.axis.length * .8)
            big = max(f.rank for f, _ in N.through[k])
            N.stops.append({'edge': e, 'end': end, 'd': d, 'kind': kind, 'node': k, 'painted': kind == 'signal' or e.rank > 0 and (big >= 2 or len(ends) > 3)})


def rail(N):
    M = N.osm; tracks = []
    parts = [M.line(n) for n, t in M.ways.values() if t.get('railway') == 'rail']
    chains = [list(p) for p in parts if len(p) > 1]; joined = True
    while joined:
        joined = False
        for i in range(len(chains)):
            for j in range(len(chains)):
                if i != j and math.dist(chains[i][-1], chains[j][0]) < .05: chains[i] += chains[j][1:]; del chains[j]; joined = True; break
            if joined: break
    for c in chains:
        q = [p for p in c if max(abs(p[0]), abs(p[1])) < 900]
        if len(q) > 3 and min(math.hypot(*p) for p in q) < 60: tracks.append(Line(q))
    tracks.sort(key=lambda t: t.locate((0, 100))[0])                # north track first
    N.tracks = tracks; N.crossings = []
    pts = [p for p, t in M.nodes.values() if t.get('railway') in ('level_crossing', 'crossing')]
    used = set()
    for i, p in enumerate(pts):
        if i in used: continue
        group = [j for j, q in enumerate(pts) if math.dist(p, q) < 9 and j not in used]; used |= set(group)
        c = np.mean([pts[j] for j in group], axis=0)
        if max(abs(c)) > VIEW: continue
        best = min(((e.axis.locate(c), e) for e in N.edges), key=lambda x: x[0][0])
        if best[0][0] > 3: continue
        e = best[1]; hits = []
        for t in tracks:
            x = LineString(e.axis.p).intersection(LineString(t.p))
            for g in getattr(x, 'geoms', [x]):
                if not g.is_empty and math.dist((g.x, g.y), c) < 9: hits.append((e.axis.locate((g.x, g.y))[1], t.locate((g.x, g.y))[1], tracks.index(t)))
        if len(hits) < 2: continue
        hits.sort(); s0, s1 = hits[0][0], hits[-1][0]; q, d = e.axis.smooth((s0 + s1) / 2); a, tr = tracks[0].smooth(tracks[0].locate(q)[1])
        sin = abs(d[0] * tr[1] - d[1] * tr[0]); gap = 3.1 / sin
        N.crossings.append({'edge': e, 's': [s0 - gap, s1 + gap], 'tracks': [[h[2], h[1]] for h in hits], 'at': q, 'sin': sin})
    return tracks


def paint(N):
    """Marks as (kind, ...) tuples in east/north metres."""
    out = []; zebras = []
    def line(pts, w=.15, colour=0, dash=0):
        if len(pts) > 1: out.append({'k': 'l', 'p': pts, 'w': w, 'c': colour, 'd': dash})
    cross_zone = []
    for c in N.crossings:
        e = c['edge']; cross_zone.append(e.strip(c['s'][0] - 2.4, c['s'][1] + 2.4, .6))
    for e in N.edges:
        for s, light in e.zebra:
            p, t = e.axis.smooth(s); l, r, k = e.section(s); flat = k.get('kerb', 'none') == 'none'; w = 4. if light or e.rank > 1 else 3.
            n = left(t); seg = LineString([p - n * 9, p + n * 9]); seg = seg.intersection(N.lane_tiles.near(seg)); lo, hi = -r, l
            for g in lines(seg):
                if g.distance(Point(p)) < .05: v = sorted(float(np.dot(np.subtract(c, p), n)) for c in g.coords); lo, hi = max(v[0], -r - 1.2), min(v[-1], l + 1.2)
            lo += .15; hi -= .15; mid = p + left(t) * (lo + hi) / 2
            out.append({'k': 'z', 'at': mid, 'yaw': yaw(t), 'w': w, 'l': hi - lo}); zebras.append(e.strip(s - w / 2 - .5, s + w / 2 + .5, .5))
    blocked = unary_union(zebras + cross_zone) if zebras or cross_zone else Polygon()
    for e in N.edges:
        if e.square: continue
        L = e.axis.length; ends = [N.nodes[e.a], N.nodes[e.b]]; signal = [e.a in N.signals, e.b in N.signals]
        others = [f.strip(0 if b == 0 else max(0, f.axis.length - 30), min(30, f.axis.length) if b == 0 else None, .9) for node in ends for f, b in node
                  if f is not e and len(node) > 2 and not (float(np.dot(e.way_dir[0 if node is ends[0] else 1], f.way_dir[b])) < -.8 and f.width < e.width * 1.4 and f.rank == e.rank)]
        mouths = unary_union(others) if others else Polygon()
        def keep(pts, hole):
            return [list(g.coords) for g in lines(LineString(pts).difference(hole)) if g.length > .8]
        stop = [next((x['d'] for x in N.stops if x['edge'] is e and x['end'] == i), None) for i in (0, 1)]
        lo = max([z[0] + 2.6 for z in e.zebra if z[0] < 24] + [stop[0] or 0]); hi = min([z[0] - 2.6 for z in e.zebra if L - z[0] < 24] + [L - (stop[1] or 0)])
        centre = e.spec.get('centre')
        def main(i):
            node = ends[i]; k = e.a if i == 0 else e.b
            return len(node) < 3 or any(f is e and a == i for f, a in N.through.get(k, []))
        if centre and hi - lo > 3:
            a = lo if signal[0] or not main(0) else 0; b = hi if signal[1] or not main(1) else L
            wide = e.spec.get('lanes', 2) == 4
            p = pocket(e); near = 0 if p and p['end'] == 'a' else 1
            # The centre line moves over to make room for a right-turn pocket.
            def mid(s): return (1.35 if near == 0 else -1.35) * max(0, min(1, (p['length'] + p['taper'] - (s if near == 0 else L - s)) / p['taper'])) if p else 0
            for g in keep(e.axis.offset(mid if p else 0, a, b), blocked):
                if LineString(g).length > 5: line(g, .2 if wide else .15, 0, 0 if centre == 'solid' else [3, 3])
            if wide:
                for side in (1, -1):
                    for g in keep(e.axis.offset(side * 2.9, a, b), blocked): line(g, .15, 0, [5, 5])
            if p:                                       # right-turn lane divider: right of centre for traffic arriving at the signal
                s0 = stop[near] or 8
                f = (lambda s: -1.35) if near == 0 else (lambda s: 1.35)
                line(e.axis.offset(f, s0, p['length']) if near == 0 else e.axis.offset(f, L - p['length'], L - s0), .15)
        if e.spec.get('edge') == 'both' or e.spec.get('kerb') or e.spec.get('sections') or (e.width >= 5.3 and e.rank >= 1 and int(e.way) % 10 < 7):
            for side in (1, -1):
                def d(s):
                    l, r, k = e.section(s); v = l if side > 0 else r
                    return side * (v - (.42 if k.get('kerb', 'none') != 'none' else 0))
                hole = unary_union([blocked, mouths])
                for g in keep(e.axis.offset(d), hole):
                    if LineString(g).length > 2.2: line(g, .15)
    for x in N.stops:
        if not x['painted']: continue
        e, end = x['edge'], x['end']; s = x['d'] if end == 0 else e.axis.length - x['d']; p, t = e.axis.smooth(s); l, r, k = e.section(s); n = left(t)
        # traffic keeps left: arriving at node a it uses the right-hand half of the a->b frame
        a, b = (-.1, -r + .15) if end == 0 else (.1, l - .15)
        if e.oneway: a, b = -r + .15, l - .15
        if end == 0 and pocket(e, 0): a = 1.3
        line([p + n * a, p + n * b], .4)
        if x['kind'] == 'stop':
            q, t2 = e.axis.smooth(s + (2.7 if end == 0 else -2.7)); out.append({'k': 't', 't': '止まれ', 'at': q + left(t2) * (a + b) / 2, 'yaw': yaw(-t2 if end == 0 else t2), 'w': min(1.9, abs(b - a) - .35), 'h': 3.2})
    for c in N.crossings:
        e = c['edge']
        for end, s in ((0, c['s'][0] - 2.2), (1, c['s'][1] + 2.2)):
            p, t = e.axis.smooth(s); l, r, _ = e.section(s); n = left(t)
            if e.width >= 5: line([p + n * (.1 if end == 0 else -.1), p + n * (l - .15 if end == 0 else -r + .15)], .4)
            else: line([p + n * (l - .1), p - n * (r - .1)], .3)
    # lane arrows, diamonds ahead of unsignalled zebras and speed numerals
    for e in N.edges:
        L = e.axis.length
        if e.square or e.width < 5.3: continue
        for s, light in e.zebra:
            if light: continue
            for ahead in (30, 50):
                for direction in (1, -1):
                    q = s - ahead * direction
                    if not (e.trim[0] + 3 < q < L - e.trim[1] - 3): continue
                    p, t = e.axis.smooth(q); l, r, _ = e.section(q)
                    if Point(p).distance(blocked) > 4: out.append({'k': 'd', 'at': p + left(t) * (l / 2 if direction > 0 else -r / 2), 'yaw': yaw(t * direction)})
        for x in (x for x in N.stops if x['edge'] is e and x['kind'] == 'signal'):
            wide = e.spec.get('lanes', 2) == 4
            if not (wide or pocket(e, x['end'])): continue
            for back in (6, 24) if wide else (5, 19):
                d = x['d'] + back
                if d > L * .6: continue
                p, t = e.axis.smooth(d if x['end'] == 0 else L - d); side = -1 if x['end'] == 0 else 1; h = yaw(-t if x['end'] == 0 else t)
                lanes = ((4.3, 'sl'), (1.45, 'sr')) if wide else ((2.8, 'sl'), (0, 'r'))
                for off, kind in lanes: out.append({'k': 'a', 't': kind, 'at': p + left(t) * side * off, 'yaw': h})
        limit = e.spec.get('limit', 30); n = int(L // 90)
        if L > 45 and e.width >= 5.4:
            for i in range(max(1, n)):
                s = L * (i + .5) / max(1, n)
                for direction in (1, -1):
                    if e.oneway and direction < 0: continue
                    q = s + direction * 5; p, t = e.axis.smooth(q); l, r, _ = e.section(q)
                    if Point(p).distance(blocked) < 6: continue
                    off = (l if direction > 0 else r) / 2 if e.spec.get('lanes', 2) == 2 else 4.3
                    out.append({'k': 't', 't': str(limit), 'at': p + left(t) * off * direction, 'yaw': yaw(t * direction), 'w': 1.5, 'h': 3.6 if limit < 50 else 5})
    return out
