"""Street graph with surveyed centre lines, and the carriageway / pavement split."""
import math
import numpy as np
from shapely import STRtree, make_valid, prepare
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union
from geo import OSM, R, tiles

DRIVE = {'primary': 5, 'secondary': 4, 'tertiary': 3, 'unclassified': 2, 'residential': 1, 'service': 0}
HALF = R['half'][0]
VIEW = HALF + 45          # streets are drawn a little beyond the playable square


def polys(g):
    if g.is_empty: return []
    return [p for p in getattr(g, 'geoms', [g]) if isinstance(p, Polygon) and p.area > .01] if not isinstance(g, Polygon) else [g]


def area(g): return MultiPolygon([q for p in getattr(make_valid(g), 'geoms', [make_valid(g)]) for q in polys(p)])


def unit(a, b):
    d = np.subtract(b, a); n = math.hypot(*d); return d / n if n else np.array([1., 0.])


def left(t): return np.array([-t[1], t[0]])


class Tiles:
    """A large area cut into cells, so that local queries never touch the whole outline."""
    def __init__(self, g, size=48.):
        self.size, self.cell, self.memo = size, {}, {}
        x0, y0, x1, y1 = g.bounds; whole = polys(g); tree = STRtree(whole)
        for i in range(math.floor(x0 / size), math.floor(x1 / size) + 1):
            for j in range(math.floor(y0 / size), math.floor(y1 / size) + 1):
                b = box(i * size - 1, j * size - 1, (i + 1) * size + 1, (j + 1) * size + 1); near = [whole[k] for k in tree.query(b)]
                if near:
                    c = area(unary_union([q.intersection(b) for q in near]))
                    if not c.is_empty: self.cell[i, j] = c

    def near(self, g, pad=0.):
        x0, y0, x1, y1 = g.bounds; k = tuple(math.floor(v / self.size) for v in (x0 - pad, y0 - pad, x1 + pad, y1 + pad))
        if k not in self.memo: self.memo[k] = area(unary_union([self.cell[i, j] for i in range(k[0], k[2] + 1) for j in range(k[1], k[3] + 1) if (i, j) in self.cell]))
        return self.memo[k]


class Line:
    """Polyline addressed by distance."""
    def __init__(self, pts):
        keep = [np.asarray(pts[0], float)]
        for p in pts[1:]:
            if math.dist(p, keep[-1]) > .02: keep.append(np.asarray(p, float))
        self.p = np.array(keep); self.s = np.r_[0, np.cumsum(np.hypot(*np.diff(self.p, axis=0).T))] if len(keep) > 1 else np.zeros(1)
        self.length = float(self.s[-1])

    def at(self, s):
        s = min(max(s, 0), self.length); i = int(np.clip(np.searchsorted(self.s, s, 'right') - 1, 0, len(self.p) - 2))
        t = unit(self.p[i], self.p[i + 1]); return self.p[i] + t * (s - self.s[i]), t

    def smooth(self, s, span=1.5):
        a, b = self.at(s - span)[0], self.at(s + span)[0]; return self.at(s)[0], unit(a, b)

    def offset(self, d, s0=0, s1=None, step=2.):
        s1 = self.length if s1 is None else s1; n = max(1, math.ceil((s1 - s0) / step)); out = []
        for i in range(n + 1):
            s = s0 + (s1 - s0) * i / n; p, t = self.smooth(s); out.append(p + left(t) * (d(s) if callable(d) else d))
        return out

    def locate(self, q):
        q = np.asarray(q, float); best = (1e9, 0, 0)
        for i in range(len(self.p) - 1):
            a, b = self.p[i], self.p[i + 1]; ab = b - a; u = float(np.clip(np.dot(q - a, ab) / np.dot(ab, ab), 0, 1)); c = a + ab * u
            d = math.dist(c, q)
            if d < best[0]: t = unit(a, b); best = (d, self.s[i] + u * math.dist(a, b), float(np.dot(q - c, left(t))))
        return best


class Edge:
    def __init__(self, way, tags, a, b, refs, pts):
        self.way, self.tags, self.a, self.b, self.refs, self.raw = way, tags, a, b, refs, Line(pts)
        self.rank = DRIVE[tags['highway']]; self.spec = R['streets'].get(way, {}); self.oneway = tags.get('oneway') == 'yes'
        self.base = 0.; self.trim = [0., 0.]; self.zebra = []; self.square = way in R['square']['ways']

    def section(self, s):
        """Left and right half widths, kerbs and paint at a distance from node a."""
        k = self.spec; way_s = self.base + s
        for part in k.get('sections', []):
            if way_s <= part['to']: k = {**k, **part}; break
        l, r = k.get('left', self.half), k.get('right', self.half); p = k.get('pocket')
        if p:
            d = way_s if p['end'] == 'a' else self.way_length - way_s
            grow = p['extra'] * min(1, max(0, (p['length'] + p['taper'] - d) / p['taper'])); l += grow; r += grow
        return l, r, k

    def strip(self, s0=0, s1=None, extra=0):
        s1 = self.axis.length if s1 is None else s1
        a = self.axis.offset(lambda s: self.section(s)[0] + extra, s0, s1); b = self.axis.offset(lambda s: -self.section(s)[1] - extra, s0, s1)
        return make_valid(Polygon([*a, *b[::-1]])).buffer(0)


class Network:
    def __init__(self, raw):
        self.osm = OSM(raw + '/osm.xml'); M = self.osm
        found = [make_valid(Polygon(r[0], [h for h in r[1:] if len(h) > 3])).buffer(.03, join_style=2) for r, a in tiles(raw + '/roads') if len(r[0]) > 3]
        self.space = area(unary_union(found).buffer(-.03, join_style=2)).intersection(box(-VIEW - 60, -VIEW - 60, VIEW + 60, VIEW + 60))
        prepare(self.space); self.local = Tiles(self.space)
        self.flat = None
        self.build_edges(M); self.centre(); self.join()

    def cross(self, p, n, reach=18):
        """Distance to the edge of the public road space on each side of a point."""
        seg = LineString([p - n * reach, p + n * reach]); seg = seg.intersection(self.local.near(seg)); here = Point(p)
        for g in getattr(seg, 'geoms', [seg]):
            if isinstance(g, LineString) and g.length and g.distance(here) < .02:
                v = sorted(float(np.dot(np.subtract(c, p), n)) for c in g.coords); return v[-1], -v[0]
        return None

    def build_edges(self, M):
        use = {}
        ways = {i: (n, t) for i, (n, t) in M.ways.items() if t.get('highway') in DRIVE and t.get('area') != 'yes'}
        for i, (n, t) in list(ways.items()):
            pts = [q for q in M.line(n) if abs(q[0]) < VIEW and abs(q[1]) < VIEW]
            inside = [self.space.contains(Point(q)) for q in pts]
            if len(pts) < 2 or (t['highway'] == 'service' and sum(inside) < .7 * len(inside)): del ways[i]; continue
            for k in n: use[k] = use.get(k, 0) + 1
            for k in (n[0], n[-1]): use[k] = use.get(k, 0) + 1
        self.edges = []
        for i, (n, t) in ways.items():
            cut = [0] + [k for k in range(1, len(n) - 1) if use[n[k]] > 1] + [len(n) - 1]; base = 0
            total = Line(M.line(n)).length; group = []
            for a, b in zip(cut, cut[1:]):
                e = Edge(i, t, n[a], n[b], n[a:b + 1], M.line(n[a:b + 1])); e.base = base; e.way_length = total; base += e.raw.length
                if any(abs(q[0]) < VIEW and abs(q[1]) < VIEW for q in e.raw.p): group.append(e)
            self.edges += group
        self.nodes = {}
        for e in self.edges:
            for end, k in ((0, e.a), (1, e.b)): self.nodes.setdefault(k, []).append((e, end))

    def centre(self):
        for e in self.edges:
            n = max(2, math.ceil(e.raw.length / 2)); S = [e.raw.length * i / n for i in range(n + 1)]; got = []
            for s in S:
                p, t = e.raw.smooth(s, 3); got.append(self.cross(p, left(t)))
            full = sorted(sum(g) for g in got if g and sum(g) < 24); e.width = full[len(full) // 2] if full else 4.
            # Keep surveyed overrides. On newly covered streets, take speed
            # and lane count from OSM; the PLATEAU polygon includes sidewalks.
            if not e.spec and not e.square:
                limit = e.tags.get('maxspeed', '')
                if limit.isdigit() and 20 <= int(limit) <= 60:
                    e.spec['limit'] = int(limit)
                if not e.oneway and e.rank >= 3 and e.width >= 6:
                    wide = e.tags.get('lanes') == '4' and e.width >= 11
                    half = min(5.75 if wide else 3.35, e.width / 2 - .25)
                    e.spec.update(left=half, right=half, lanes=4 if wide else 2,
                                  centre='solid' if wide or e.rank >= 4 else 'dash', edge='both')
                    if e.width > 2 * half + 2.4: e.spec['kerb'] = 'both'
            ok = [g is not None and abs(sum(g) - e.width) < max(.9, e.width * .16) for g in got]
            shift = np.array([(g[0] - g[1]) / 2 if o else 0. for g, o in zip(got, ok)]); w = np.array(ok, float)
            e.half = max(1.2, e.width / 2 - (.5 if e.width >= 5.3 else 0.)); osm = e.spec.get('axis') == 'osm' or e.square
            if not osm and w.sum() > 1:
                out = []
                for s in S:
                    k = np.exp(-.5 * ((np.array(S) - s) / 7) ** 2) * w + 1e-9; out.append(float((k * shift).sum() / k.sum()))
                shift = np.array(out)
            else: shift[:] = 0
            e.axis = Line([e.raw.smooth(s, 3)[0] + left(e.raw.smooth(s, 3)[1]) * d for s, d in zip(S, shift)])
            e.weight = 900 if osm else e.width ** 2 * (1 if w.sum() > 1 else .01)

    def join(self):
        """Move every junction to where the surveyed centre lines meet."""
        self.place = {}
        for k, ends in self.nodes.items():
            A, b, mean, total = np.zeros((2, 2)), np.zeros(2), np.zeros(2), 0
            for e, end in ends:
                s = 0 if end == 0 else e.axis.length; p = e.axis.at(s)[0]; far = e.axis.at(min(12, e.axis.length) if end == 0 else max(0, e.axis.length - 12))[0]
                n = left(unit(p, far)); w = e.weight; A += w * np.outer(n, n); b += w * n * np.dot(n, p); mean += w * p; total += w
            mean /= total; A += np.eye(2) * total * .012; b += mean * total * .012; q = np.linalg.solve(A, b)
            raw = np.array(self.osm.nodes[k][0])
            if math.dist(q, raw) > 5: q = raw + unit(raw, q) * 5
            self.place[k] = q
        for e in self.edges:
            p = e.axis.p.copy(); s = e.axis.s; L = e.axis.length; fade = min(14, L / 2)
            for end, k in ((0, e.a), (1, e.b)):
                d = self.place[k] - p[0 if end == 0 else -1]; u = np.clip((s if end == 0 else L - s) / fade, 0, 1); p = p + np.outer(1 - u * u * (3 - 2 * u), d)
            e.axis = Line(p)

    # ---- areas -------------------------------------------------------------------------------
    def split(self):
        """Pavements beside kerbed streets; everything else in the road space is carriageway."""
        near = self.space.intersection(box(-VIEW, -VIEW, VIEW, VIEW)); strips = {id(e): e.strip(0, None) for e in self.edges}
        square = Polygon(R['square']['carriageway']); isle = R['square']['island']
        c, s = math.cos(math.radians(isle['turn'])), math.sin(math.radians(isle['turn'])); ring = []
        for i in range(28):
            u = i / 28 * 2 * math.pi; x, y = isle['half'][0] * math.cos(u), isle['half'][1] * math.sin(u); ring.append((isle['at'][0] + x * c - y * s, isle['at'][1] + x * s + y * c))
        self.island = Polygon(ring); walk = []
        for e in self.edges:
            if e.square: continue
            kerbed = []
            step = 1.
            for i in range(max(1, int(e.axis.length / step))):
                kerbed.append(e.section((i + .5) * step)[2].get('kerb', 'none') != 'none')
            i = 0
            while i < len(kerbed):
                if not kerbed[i]: i += 1; continue
                j = i
                while j < len(kerbed) and kerbed[j]: j += 1
                band = area(LineString(e.axis.offset(0, i * step, min(e.axis.length, j * step))).buffer(e.width / 2 + 5.5, cap_style=2)); walk.append(band.intersection(near)); i = j
        pave = unary_union(walk + [Polygon(R['square']['carriageway']).buffer(16).intersection(near)])
        drive = unary_union([g for e, g in ((e, strips[id(e)]) for e in self.edges) if not e.square] + [square])
        for r in (3.2,): drive = drive.buffer(r, quad_segs=6).buffer(-r, quad_segs=6)
        pave = area(pave.difference(drive)); pave = area(pave.buffer(-.42).buffer(.42, join_style=2, mitre_limit=2).intersection(pave))
        pave = area(MultiPolygon([p for p in polys(pave) if p.area > 6]))
        if self.flat is not None: pave = area(MultiPolygon([p for p in polys(area(pave.difference(self.flat))) if p.area > 6]))
        # The land register leaves gaps under some streets: the carriageway itself is always road.
        near = area(unary_union([near, unary_union([strips[id(e)] for e in self.edges if e.width >= 4 and not e.square]).intersection(box(-VIEW, -VIEW, VIEW, VIEW))]))
        near = unary_union([Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 9]) for p in polys(near)])
        self.pave = area(unary_union([pave, self.island])); self.drive = area(near.difference(self.pave)); self.near = near
        self.lane_tiles = Tiles(self.drive)
        return self.drive, self.pave
