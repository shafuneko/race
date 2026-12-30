"""Open data -> one compact town file.

    python fetch.py <cache>          download the sources
    node   buildings.mjs <cache>     decode the building tiles
    python build.py <cache> <out>    write the town

Lengths are integer centimetres in the game frame: x east, z south. Rings and polylines are delta coded.
"""
import base64, json, math, os, sys, time
import numpy as np
from shapely.geometry import LineString, box
from geo import R
from network import HALF, VIEW, Network, polys
from paint import paint, rail, rules
import lots, props

SHOPS = {'convenience': 'mart', 'restaurant': 'food', 'fast_food': 'food', 'cafe': 'cafe', 'pub': 'izakaya', 'hairdresser': 'hair', 'dry_cleaning': 'laundry', 'laundry': 'laundry', 'confectionery': 'sweets',
         'dentist': 'clinic', 'doctors': 'clinic', 'pharmacy': 'drug', 'car_parts': 'garage', 'furniture': 'shop', 'general': 'shop', 'estate_agent': 'estate', 'prep_school': 'school', 'alcohol': 'shop', 'stationery': 'shop',
         'adult_gaming_centre': 'game', 'fuel': 'fuel', 'baby_goods': 'shop', 'place_of_worship': 'shrine', 'supermarket': 'super', 'fab_lab': 'shop', 'atm': 'bank', 'bank': 'bank'}


def xz(p): return round(float(p[0]) * 100), round(-float(p[1]) * 100)


def pack(pts):
    out, x, z = [], 0, 0
    for p in pts: a, b = xz(p); out += [a - x, b - z]; x, z = a, b
    return out


def rings(p, closed=True):
    return [pack(list(r.coords)[:-1]) for r in (p.exterior, *p.interiors)]


def areas(g): return [rings(p) for p in polys(g) if p.area > .05]


def tiled(g, size=48):
    """The same area cut on a grid. One street network with a hundred holes defeats a browser's triangulation."""
    out = []
    for p in polys(g):
        x0, y0, x1, y1 = (math.floor(v / size) for v in p.bounds)
        for i in range(x0, x1 + 1):
            for j in range(y0, y1 + 1): out += [rings(q) for q in polys(p.intersection(box(i * size, j * size, (i + 1) * size, (j + 1) * size))) if q.area > .002]
    return out


def main(raw, out):
    t0 = time.time(); N = Network(raw); say = lambda m: print(f'{time.time() - t0:5.1f}s {m}')
    N.split(); rules(N); rail(N)
    from shapely.ops import unary_union
    N.flat = unary_union([c['edge'].strip(c['s'][0] - .6, c['s'][1] + .6, 6) for c in N.crossings]); N.split()        # no kerb across the rails
    marks = paint(N); say('streets'); H = lots.ground(N, raw); lots.buildings(N, raw); lots.plots(N, raw); lots.faces(N); say('plots'); lots.yards(N); lots.parking(N); say('yards')
    props.clear_zones(N); props.poles(N); props.signals(N); props.signs(N); props.verge(N); props.planting(N); say('props')
    streets = unary_union([N.drive, N.pave, N.rail_land]).buffer(.02); N.zones = [(k, g.difference(streets)) for k, g in N.zones]
    for q in N.plots:                                                                     # land registers and road edges disagree by a few centimetres
        if q['shape'].intersects(streets): q['shape'] = max(polys(q['shape'].difference(streets)) or [q['shape']], key=lambda p: p.area)
    eid = {id(e): i for i, e in enumerate(N.edges)}; nid = {k: i for i, k in enumerate(N.nodes)}; far = lots.REACH; n = H.shape[0]
    grid = np.clip(np.round(H[::-1] * 100), -32000, 32000).astype('<i2')                  # rows run north to south, like z
    def edge(e):
        l, r, spec = e.section(e.axis.length / 2); wide = spec.get('lanes', 2) == 4; half = min(l, r)
        lane = [1.45, 4.3] if wide else [min(1.65, half / 2 + .08)] if e.width >= 4.6 else [max(0., (e.width - 2.3) / 2 - .1)]
        o = {'a': nid[e.a], 'b': nid[e.b], 'p': pack(LineString(e.axis.p).simplify(.05).coords), 'w': round(e.width * 100), 'h': [round(l * 100), round(r * 100)], 'n': [round(v * 100) for v in lane], 'v': spec.get('limit', 30), 'r': e.rank,
             't': [round(v * 100) for v in e.trim], 'c': [[round(s * 100), int(light)] for s, light in e.zebra], 'way': e.way}
        if e.oneway: o['one'] = 1
        if e.square: o['sq'] = 1
        if spec.get('kerb', 'none') != 'none': o['kerb'] = 1
        p = e.spec.get('pocket')
        if p and (e.base < 1 if p['end'] == 'a' else e.base + e.axis.length > e.way_length - 2): o['pocket'] = [0 if p['end'] == 'a' else 1, p['length'] * 100, p['taper'] * 100]
        return o
    def mark(m):
        c = [m['k']]
        if m['k'] == 'l': return ['l', round(m['w'] * 100), m['c'], m['d'] and [v * 100 for v in m['d']], pack(m['p'])]
        c += [*xz(m['at']), round(m['yaw'] * 1000)]
        if m['k'] == 'z': c += [round(m['w'] * 100), round(m['l'] * 100)]
        if m['k'] == 'a': c += [m['t']]
        if m['k'] == 't': c += [m['t'], round(m['w'] * 100), round(m['h'] * 100)]
        return c
    uses = ['住宅', '共同住宅', '店舗等併用住宅', '店舗等併用共同住宅', '作業所併用住宅', '商業施設', '業務施設', '文教厚生施設', '運輸倉庫施設', '工場', '官公庁施設', '供給処理施設', '農林漁業用施設', '宿泊施設', 'その他', '不明']
    hard = {'耐火': 2, '準耐火造': 1}
    def building(b):
        return {'p': rings(b['shape'])[0], 'h': round(b['h'] * 100), 's': b['storeys'], 'u': uses.index(b['use']) if b['use'] in uses else 14, 'f': hard.get(b['structure'], 0) or (2 if b['cls'] == '堅ろう建物' else 0),
                'd': [min(255, round(v * 10)) for v in b['street']], 'c': [min(120, round(v * 10)) for v in b['clear']], 'x': (1 if b['annex'] else 0) | (2 if b['bridge'] else 0) | (4 if b['cls'] == '普通無壁舎' else 0), 'q': b.get('plot', -1)}
    shapes = lots.STRtree([b['shape'] for b in N.buildings]); shops = []; M = N.osm
    from shapely.geometry import Point
    for p, t in M.nodes.values():
        kind = SHOPS.get(t.get('shop') or t.get('amenity') or t.get('office') or t.get('leisure') or t.get('craft') or '')
        if kind and max(abs(p[0]), abs(p[1])) < VIEW:
            j = shapes.nearest(Point(p))
            if N.buildings[j]['shape'].distance(Point(p)) < 9: shops.append([int(j), kind, *xz(p)])
    things = [[{'vending_machine': 'vend', 'bicycle_parking': 'cycles', 'telephone': 'phone', 'post_box': 'post', 'taxi': 'taxi', 'bench': 'bench', 'clock': 'clock'}[t['amenity']], *xz(p)] for p, t in M.nodes.values() if t.get('amenity') in ('vending_machine', 'bicycle_parking', 'telephone', 'post_box', 'taxi', 'bench', 'clock') and max(abs(p[0]), abs(p[1])) < VIEW]
    town = {
        'id': R['id'], 'origin': R['origin'], 'half': HALF, 'view': VIEW, 'datum': lots.DATUM,
        'credit': ['© OpenStreetMap contributors (ODbL)', '国土交通省 PLATEAU 国立市 2025年度（建築物・道路・土地利用）を加工', '国土地理院 標高タイルを加工'],
        'ground': {'n': n, 'step': lots.STEP * 100, 'from': -far * 100, 'cm': base64.b64encode(grid.tobytes()).decode()},
        'drive': areas(N.drive), 'road': tiled(N.drive), 'pave': areas(N.pave), 'kerbs': [pack(k.p) for k in N.kerbs], 'lowered': [[*xz(p), round(math.atan2(t[0], -t[1]) * 1000), round(h * 100)] for p, t, h in N.lowered], 'marks': [mark(m) for m in marks],
        'nodes': [[*xz(N.place[k]), int(k in N.signals), (M.nodes[k][1].get('name') or '') if k in N.signals else '', [[eid[id(e)], end] for e, end in N.through.get(k, [])]] for k in N.nodes],
        'edges': [edge(e) for e in N.edges], 'stops': [[eid[id(x['edge'])], x['end'], round(x['d'] * 100), int(x['kind'] == 'signal'), int(x['painted'])] for x in N.stops],
        'heads': [[nid[h['node']], eid[id(h['edge'])], h['end'], *xz(h['at']), round(h['face'] * 1000), round(h['arm'] * 100), round(h['side'] * 1000)] for h in N.heads],
        'walkers': [[nid[h['node']], eid[id(h['edge'])], h['end'], *xz(h['at']), round(h['face'] * 1000)] for h in N.walkers],
        'tracks': [pack(t.p) for t in N.tracks], 'crossings': [{'e': eid[id(c['edge'])], 's': [round(v * 100) for v in c['s']], 'k': [[i, round(s * 100)] for i, s in c['tracks']]} for c in N.crossings],
        'railLand': areas(N.rail_land), 'railFence': [pack(p) for p in N.rail_fence], 'platforms': [pack(M.line(r)[:-1]) for r, t in M.ways.values() if t.get('railway') == 'platform'],
        'zones': [[k, areas(g)] for k, g in N.zones], 'paths': areas(N.paths),
        'buildings': [building(b) for b in N.buildings], 'far': [[pack(list(b['shape'].minimum_rotated_rectangle.exterior.coords)[:-1]), round(b['h'] * 100)] for b in N.far if b['shape'].area > 25],
        'plots': [[rings(q['shape'])[0], q['b'], {'gravel': 0, 'concrete': 1, 'asphalt': 2}[q['ground']], [xz(c) for c in [q['gate']]][0] if q.get('gate') is not None else 0, [pack(list(r.exterior.coords)[:-1]) for r in q['paved']]] for q in N.plots],
        'fences': [[k, seed, pack(p)] for k, p, seed in N.fences], 'sides': [[seed, pack(p)] for p, seed in N.sides],
        'cars': [[*xz(at), round(math.atan2(d[0], -d[1]) * 1000), seed, int(k == 'lot')] for at, d, seed, k in N.cars], 'ports': [[*xz(at), round(math.atan2(n_[0], -n_[1]) * 1000), round(w * 100), k] for at, n_, w, k in N.ports], 'bays': [[*xz(a), round(math.atan2(t[0], -t[1]) * 1000), round(math.atan2(m[0], -m[1]) * 1000)] for a, t, m in N.bays],
        'trees': [[*xz(c), round(v * 100), round(r * 100)] for c, v, r, _ in N.trees], 'shrubs': [[*xz(c), round(v * 100), round(r * 100)] for c, v, r, _ in N.shrubs], 'wood': [[*xz(c), round(v * 100), int(k == 'wood')] for c, v, k in N.wood], 'avenue': [[*xz(c), round(v * 100)] for c, v in N.avenue], 'hedges': [pack(p) for p in N.hedges],
        'poles': [[*xz(p['at']), round(p['yaw'] * 1000), round(p['h'] * 100), int(p['gear']) | int(p['lamp']) * 2, round(math.atan2(p['out'][0], -p['out'][1]) * 1000)] for p in N.poles], 'wires': N.wires, 'drops': [[j, *xz(p), round(h * 100)] for j, p, h in N.drops],
        'signs': [[s['k'], *xz(s['at']), round(s['yaw'] * 1000), round(s['h'] * 100)] for s in N.signs], 'busStops': [[*xz(s['at']), round(s['yaw'] * 1000), s['name']] for s in N.stopposts], 'guard': [pack(LineString(p).simplify(.04).coords) for p in N.rails_], 'lamps': [[*xz(p), round(y * 1000)] for p, y in N.lamps],
        'shops': shops, 'things': things,
        'footbridge': {'deck': pack(R['footbridge']['deck']), 'stairs': [pack(p) for p in R['footbridge']['stairs']]}, 'station': {'passage': pack(R['station']['passage']), 'stairs': [pack(p) for p in R['station']['stairs']]},
    }
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True); text = json.dumps(town, ensure_ascii=False, separators=(',', ':'), default=int)
    with open(out, 'w', encoding='utf-8', newline='\n') as f: f.write(text)
    import gzip
    say(f'{len(text.encode()) / 1e6:.2f} MB, {len(gzip.compress(text.encode(), 6)) / 1e6:.2f} MB gzipped')
    for k, v in town.items():
        if isinstance(v, list): print(f'  {k}: {len(v)}  {len(json.dumps(v, separators=(",", ":"), default=int)) / 1e3:.0f} kB')
    return N, town


if __name__ == '__main__': main(sys.argv[1], sys.argv[2])
