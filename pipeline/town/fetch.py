"""Download the open data behind a town map into a cache folder.

    python fetch.py <cache-dir> [--photo]

OpenStreetMap (ODbL), PLATEAU buildings and road outlines (CC BY 4.0 compatible),
GSI elevation tiles, and GSI aerial tiles that are only used to check the result by eye.
"""
import concurrent.futures as cf, gzip, json, math, os, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
R = json.load(open(os.path.join(HERE, 'region.json'), encoding='utf-8'))
OUT = sys.argv[1]
LAT, LON = R['origin']
KX, KY = 111412.84 * math.cos(math.radians(LAT)) - 93.5 * math.cos(3 * math.radians(LAT)), \
    111132.92 - 559.82 * math.cos(2 * math.radians(LAT)) + 1.175 * math.cos(4 * math.radians(LAT))
W, E = LON - R['half'][0] / KX, LON + R['half'][0] / KX
S, N = LAT - R['half'][1] / KY, LAT + R['half'][1] / KY


def get(url, timeout=40):
    req = urllib.request.Request(url, headers={'User-Agent': 'map-build-script/1.0'})
    body = urllib.request.urlopen(req, timeout=timeout).read()
    return gzip.decompress(body) if body[:2] == b'\x1f\x8b' else body


def save(name, body):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(body)
    return len(body)


def tiles(z, pad=0):
    tx = lambda lo: int((lo + 180) / 360 * 2 ** z)
    ty = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * 2 ** z)
    return [(x, y) for y in range(ty(N) - pad, ty(S) + 1 + pad) for x in range(tx(W) - pad, tx(E) + 1 + pad)]


def leaves(url):
    box = [math.radians(v) for v in (W, S, E, N)]
    stack, out = [(url, json.loads(get(url))['root'])], []
    while stack:
        base, t = stack.pop()
        r = t.get('boundingVolume', {}).get('region')
        if r and (r[2] < box[0] or r[0] > box[2] or r[3] < box[1] or r[1] > box[3]): continue
        c = t.get('content')
        if c and not t.get('children'): out.append(urllib.parse.urljoin(base, c.get('uri') or c.get('url')))
        stack += [(base, k) for k in t.get('children', [])]
    return out


def job(a):
    name, url, optional = a
    if os.path.exists(os.path.join(OUT, name)): return name, 0
    try: return name, save(name, get(url))
    except Exception as e:
        if optional: return name, -1
        raise RuntimeError(f'{url}: {e}') from e


src, jobs = R['sources'], []
jobs.append(('osm.xml', src['osm'].format(w=f'{W:.5f}', s=f'{S:.5f}', e=f'{E:.5f}', n=f'{N:.5f}'), False))
for k, u in enumerate(src['buildings']):
    jobs += [(f'bldg/{k}_{i}.b3dm', v, False) for i, v in enumerate(leaves(u))]
for kind in ('roads', 'landuse'):
    for k, u in enumerate(src[kind]):
        jobs += [(f'{kind}/{k}_16_{x}_{y}.mvt', u.format(z=16, x=x, y=y), True) for x, y in tiles(16)]
for layer, z in (('dem5a_png', 15), ('dem_png', 14)):
    jobs += [(f'dem/{layer}_{z}_{x}_{y}.png', src['elevation'].format(layer=layer, z=z, x=x, y=y), True) for x, y in tiles(z, 1)]
if '--photo' in sys.argv: jobs += [(f'photo/18_{x}_{y}.jpg', src['photo'].format(z=18, x=x, y=y), True) for x, y in tiles(18)]
with cf.ThreadPoolExecutor(12) as ex: done = list(ex.map(job, jobs))
kinds = {}
for name, size in done:
    k = kinds.setdefault(name.split('/')[0], [0, 0, 0]); k[0] += 1; k[1] += max(0, size); k[2] += size < 0
for k, (n, size, bad) in kinds.items(): print(f'{k}: {n} files, {size / 1e6:.2f} MB new, {bad} missing')
