"""Shared readers: local projection, OpenStreetMap XML, vector tiles and elevation tiles."""
import glob, json, math, os, struct, xml.etree.ElementTree as E
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
R = json.load(open(os.path.join(HERE, 'region.json'), encoding='utf-8'))
LAT, LON = R['origin']
KX = 111412.84 * math.cos(math.radians(LAT)) - 93.5 * math.cos(3 * math.radians(LAT))
KY = 111132.92 - 559.82 * math.cos(2 * math.radians(LAT)) + 1.175 * math.cos(4 * math.radians(LAT))


def en(lat, lon):
    """Degrees to metres east and north of the origin."""
    return (lon - LON) * KX, (lat - LAT) * KY


class OSM:
    def __init__(self, path):
        root = E.parse(path).getroot()
        tags = lambda e: {t.get('k'): t.get('v') for t in e.findall('tag')}
        self.nodes = {n.get('id'): (en(float(n.get('lat')), float(n.get('lon'))), tags(n)) for n in root.iter('node')}
        self.ways = {w.get('id'): ([x.get('ref') for x in w.findall('nd')], tags(w)) for w in root.iter('way')}
        self.relations = {w.get('id'): ([(m.get('type'), m.get('ref'), m.get('role')) for m in w.findall('member')], tags(w)) for w in root.iter('relation')}

    def line(self, refs): return [self.nodes[r][0] for r in refs if r in self.nodes]


def _varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, i


def _fields(b):
    i = 0
    while i < len(b):
        k, i = _varint(b, i); f, w = k >> 3, k & 7
        if w == 0: v, i = _varint(b, i)
        elif w == 2: n, i = _varint(b, i); v = b[i:i + n]; i += n
        elif w == 5: v = struct.unpack('<f', b[i:i + 4])[0]; i += 4
        elif w == 1: v = struct.unpack('<d', b[i:i + 8])[0]; i += 8
        yield f, v


def _packed(b):
    out, i = [], 0
    while i < len(b): v, i = _varint(b, i); out.append(v)
    return out


def tiles(folder):
    """Polygon features of every vector tile in a folder: (rings in metres, attributes)."""
    out = []
    for path in sorted(glob.glob(os.path.join(folder, '*.mvt'))):
        z, x, y = [int(v) for v in os.path.basename(path)[:-4].split('_')[1:]]
        for f, layer in _fields(open(path, 'rb').read()):
            if f != 3: continue
            keys, values, features, extent = [], [], [], 4096
            for g, v in _fields(layer):
                if g == 2: features.append(v)
                elif g == 3: keys.append(v.decode())
                elif g == 4:
                    kind, w = next(_fields(v)); values.append(w.decode() if kind == 1 else w)
                elif g == 5: extent = v
            n = 2 ** z
            def place(px, py):
                lon = (x + px / extent) / n * 360 - 180
                lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / extent) / n))))
                return en(lat, lon)
            for feature in features:
                kind, tags, geometry = 0, [], []
                for g, v in _fields(feature):
                    if g == 2: tags = _packed(v)
                    elif g == 3: kind = v
                    elif g == 4: geometry = _packed(v)
                if kind != 3: continue
                rings, ring, cx, cy, i = [], [], 0, 0, 0
                while i < len(geometry):
                    op, count = geometry[i] & 7, geometry[i] >> 3; i += 1
                    if op == 7: rings.append(ring); ring = []; continue
                    for _ in range(count):
                        dx, dy = geometry[i], geometry[i + 1]; i += 2
                        cx += (dx >> 1) ^ -(dx & 1); cy += (dy >> 1) ^ -(dy & 1); ring.append(place(cx, cy))
                out.append((rings, {keys[a]: values[b] for a, b in zip(tags[::2], tags[1::2])}))
    return out


class Elevation:
    """GSI PNG elevation, 5 m airborne laser with the 10 m grid as a fallback."""
    def __init__(self, folder):
        self.layers = []
        for layer, z in (('dem5a_png', 15), ('dem_png', 14)):
            got = {}
            for path in glob.glob(os.path.join(folder, f'{layer}_{z}_*.png')):
                x, y = [int(v) for v in os.path.basename(path)[:-4].split('_')[-2:]]
                a = np.asarray(Image.open(path).convert('RGB')).astype(np.int64)
                v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
                h = np.where(v == 1 << 23, np.nan, np.where(v > 1 << 23, v - (1 << 24), v) * .01)
                got[x, y] = h
            self.layers.append((z, got))

    def pixel(self, z, got, px, py):
        t = got.get((int(px // 256), int(py // 256)))
        return np.nan if t is None else t[int(py % 256), int(px % 256)]

    def at(self, e, n):
        lon, lat = LON + e / KX, LAT + n / KY
        for z, got in self.layers:
            px = (lon + 180) / 360 * 2 ** z * 256 - .5
            py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z * 256 - .5
            x0, y0 = math.floor(px), math.floor(py); total = weight = 0
            for dx in (0, 1):
                for dy in (0, 1):
                    w = (1 - abs(px - x0 - dx)) * (1 - abs(py - y0 - dy)); h = self.pixel(z, got, x0 + dx, y0 + dy)
                    if not math.isnan(h): total += w * h; weight += w
            if weight > .3: return total / weight
        return float('nan')
