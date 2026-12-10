# mountain-pass (touge) sprint courses: OSM road A->B + GSI DEM heights + a DEM terrain grid.
# The track stays a closed loop for the sim: after the finish run-off a hidden connector curves back
# (deep underground) to the start runway; the game hides it and respawns anything that reaches it.
import pickle, json, math, base64, sys, collections, heapq, numpy as np
from scipy import ndimage
sys.path.insert(0, '.')
from build import dem_tiles
OUT = '/home/claude/racing/src/data/courses'; AOUT = '/home/claude/racing/assets'
A_, F_ = 6378137.0, 1 / 298.257222101; E2_ = F_ * (2 - F_)

def road(k, match, a, b):
    nodes, ways = pickle.load(open(f'osm/t/{k}.pkl', 'rb'))
    adj = collections.defaultdict(list); flag = {}
    for wid, (nd, t) in ways.items():
        if not match(t): continue
        br = 1 if t.get('bridge') == 'yes' else 0; tu = 1 if t.get('tunnel') == 'yes' else 0
        for p, q in zip(nd, nd[1:]):
            if p in nodes and q in nodes:
                d = math.dist(nodes[p], nodes[q]); adj[p].append((q, d)); adj[q].append((p, d)); flag[(p, q)] = flag[(q, p)] = (br, tu)
    near = lambda ll: min(adj, key=lambda n: (nodes[n][0] - ll[0]) ** 2 + (nodes[n][1] - ll[1]) ** 2)
    s, e = near(a), near(b)
    dist, prev, pq = {s: 0}, {}, [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == e: break
        if d > dist.get(u, 1e9): continue
        for v, w in adj[u]:
            if d + w < dist.get(v, 1e9): dist[v] = d + w; prev[v] = u; heapq.heappush(pq, (d + w, v))
    path = [e]
    while path[-1] != s: path.append(prev[path[-1]])
    path = path[::-1]
    ll = np.array([nodes[n] for n in path]); fl = [flag[(p, q)] for p, q in zip(path, path[1:])] + [(0, 0)]
    return ll, np.array(fl, float)

def make(cid, name, jp, a, b, kmatch, osmk, hw, desc, night=False, maxg=0.13):
    ll, fl = road(osmk, kmatch, a, b)
    la0, lo0 = ll[:, 0].mean(), ll[:, 1].mean(); lr = math.radians(la0)
    N0 = A_ / math.sqrt(1 - E2_ * math.sin(lr) ** 2); M0 = A_ * (1 - E2_) / (1 - E2_ * math.sin(lr) ** 2) ** 1.5
    toxz = lambda lat, lon: (np.radians(lon - lo0) * N0 * math.cos(lr), -np.radians(lat - la0) * M0)
    tolat = lambda x, z: (la0 - np.degrees(z / M0), lo0 + np.degrees(x / (N0 * math.cos(lr))))
    x, z = toxz(ll[:, 0], ll[:, 1])
    seg = np.hypot(np.diff(x), np.diff(z)); cum = np.concatenate([[0], np.cumsum(seg)]); Lr = cum[-1]
    s = np.arange(0, Lr, 2.0)
    xs, zs = np.interp(s, cum, x), np.interp(s, cum, z)
    fi = np.clip(np.round(np.interp(s, cum, np.arange(len(x)))).astype(int), 0, len(fl) - 1); br = fl[fi, 0]
    xs = ndimage.gaussian_filter1d(xs, 2.0, mode='nearest'); zs = ndimage.gaussian_filter1d(zs, 2.0, mode='nearest')
    # DEM: road heights + terrain grid
    m = 1400
    lat_, lon_ = tolat(np.array([xs.min() - m, xs.max() + m]), np.array([zs.max() + m, zs.min() - m]))
    smp = dem_tiles(lat_.min(), lat_.max(), lon_.min(), lon_.max())
    la, lo = tolat(xs, zs); g = smp(la, lo)
    g = ndimage.median_filter(g, 5, mode='nearest')
    # bridges: straight deck between the abutments (the DEM there is the valley floor)
    idx = np.where(br > 0)[0]
    if len(idx):
        for r in np.split(idx, np.where(np.diff(idx) > 1)[0] + 1):
            i0, i1 = max(0, r[0] - 4), min(len(g) - 1, r[-1] + 4)
            g[i0:i1 + 1] = np.linspace(g[i0], g[i1], i1 - i0 + 1)
    y = ndimage.gaussian_filter1d(g, 5, mode='nearest')
    for _ in range(4000):
        d = np.diff(y) / 2.0
        if np.abs(d).max() <= maxg: break
        y = ndimage.gaussian_filter1d(y, 1.5, mode='nearest')
    print(cid, 'road', round(Lr), 'm', 'rise', round(y[-1] - y[0]), 'min', round(y.min()), 'max', round(y.max()), 'maxgrade', round(float(np.abs(np.diff(y) / 2).max()), 3), 'bridges', len(idx))
    # runways: 250 m straight before the start, 300 m after the finish (grade eased to flat)
    def ext(px, pz, py, tx, tz, gr, n, back):
        k = np.arange(1, n + 1) * 2.0; gr_k = gr * np.maximum(0, 1 - k / 80)
        dy = np.cumsum(gr_k * 2.0)
        if back: return (px - tx * k)[::-1], (pz - tz * k)[::-1], (py - dy)[::-1]
        return px + tx * k, pz + tz * k, py + dy
    t0 = np.array([xs[3] - xs[0], zs[3] - zs[0]]); t0 /= np.linalg.norm(t0); t1 = np.array([xs[-1] - xs[-4], zs[-1] - zs[-4]]); t1 /= np.linalg.norm(t1)
    g0 = (y[3] - y[0]) / 6; g1 = (y[-1] - y[-4]) / 6
    ax, az, ay = ext(xs[0], zs[0], y[0], t0[0], t0[1], g0, 125, True)
    bx, bz, by = ext(xs[-1], zs[-1], y[-1], t1[0], t1[1], g1, 150, False)
    X = np.concatenate([ax, xs, bx]); Z = np.concatenate([az, zs, bz]); Y = np.concatenate([ay, y, by])
    startS = 250.0; finishS = 250.0 + (len(xs) - 1) * 2.0; endVis = (len(X) - 1) * 2.0
    # hidden connector: cubic Hermite from the end of the finish run-off back to the start of the runway, deep underground
    P0, P3 = np.array([X[-1], Z[-1]]), np.array([X[0], Z[0]])
    T0 = np.array([X[-1] - X[-2], Z[-1] - Z[-2]]); T0 /= np.linalg.norm(T0); T3 = np.array([X[1] - X[0], Z[1] - Z[0]]); T3 /= np.linalg.norm(T3)
    D = np.linalg.norm(P3 - P0); Lc = D * 1.3 + 600
    u = np.linspace(0, 1, 4000)[:, None]
    h00, h10, h01, h11 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
    C = h00 * P0 + h10 * T0 * Lc + h01 * P3 + h11 * T3 * Lc
    cl = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(C, axis=0).T))]); sc = np.arange(2.0, cl[-1] - 1.0, 2.0)
    cx, cz = np.interp(sc, cl, C[:, 0]), np.interp(sc, cl, C[:, 1]); uu = sc / cl[-1]
    cy = Y[-1] + (Y[0] - Y[-1]) * uu - 400 * np.sin(np.pi * uu) ** 2
    PX = np.concatenate([X, cx]); PZ = np.concatenate([Z, cz]); PY = np.concatenate([Y, cy])
    L = len(PX) * 2.0
    ys0 = float(Y.min())
    elev = [[round(float(i * 2.0), 1), round(float(PY[i] - ys0), 2)] for i in range(0, len(PX), 2)]
    # terrain grid (15 m) around the visible road
    gx0, gx1, gz0, gz1 = X.min() - m + 100, X.max() + m - 100, Z.min() - m + 100, Z.max() + m - 100
    dx = 15.0; nx = int((gx1 - gx0) / dx) + 1; nz = int((gz1 - gz0) / dx) + 1
    GX, GZ = np.meshgrid(gx0 + np.arange(nx) * dx, gz0 + np.arange(nz) * dx)
    gla, glo = tolat(GX.ravel(), GZ.ravel()); gh = smp(gla, glo).reshape(nz, nx) - ys0
    q = np.clip(np.round((gh + 200) * 10), 0, 65535).astype('<u2')
    json.dump({'x0': round(float(gx0), 2), 'z0': round(float(gz0), 2), 'dx': dx, 'nx': nx, 'nz': nz, 'off': -200, 'scale': 0.1,
               'h': base64.b64encode(q.tobytes()).decode()}, open(f'{AOUT}/dem_{cid}.json', 'w'))
    print('   grid', nx, 'x', nz, 'loop', round(L), 'hidden from', round(endVis))
    lay = {
        'id': cid, 'name': name, 'jp': jp, 'real': True, 'desc': desc, 'tag': desc, 'theme': 'touge', 'night': night,
        'walls': 'tight', 'wallGap': 0.9, 'curbs': False, 'run': 'paved', 'version': 1,
        'path': json.dumps([round(float(v), 2) for p in zip(PX, PZ) for v in p]),
        'elevation': json.dumps(elev), 'bank': [[0, 0], [L, 0]], 'halfWidth': [[0, hw], [L, hw]],
        'startS': startS, 'spawnS': startS - 25, 'quickS': startS - 140, 'quickV': 16.0,
        'sectors': [round(startS + (finishS - startS) / 3, 1), round(startS + (finishS - startS) * 2 / 3, 1)],
        'gravel': [], 'paved': [], 'tunnels': [], 'city': False,
        'sprint': {'finishS': round(finishS, 1), 'hidden': [[round(endVis, 1), round(L, 1)]]},
        'dem': f'./dem_{cid}.json', 'geo': [round(la0, 6), round(lo0, 6)],
    }
    s_ = json.dumps(lay, ensure_ascii=False)
    s_ = s_.replace('"path": "', '"path": ').replace(']", "elevation": "', '], "elevation": ').replace(']]", "bank"', ']], "bank"')
    open(f'{OUT}/{cid}.json', 'w').write(s_)
    json.loads(open(f'{OUT}/{cid}.json').read())

if __name__ == '__main__':
    make('turnpike', 'HAKONE TURNPIKE', '箱根ターンパイク', (35.24236, 139.13982), (35.18593, 139.05134),
         lambda t: 'ターンパイク' in t.get('name', '') or t.get('ref') == 'D18a', 'turnpike', 3.6,
         '小田原料金所から大観山へ。標高差約1,000mを一気に駆け上がる高速ヒルクライム。')
    make('haruna', 'MT. HARUNA', '榛名山', (36.48093, 138.89543), (36.49952, 138.91716),
         lambda t: t.get('ref') == '33', 'haruna', 3.2,
         '峠の頂上から伊香保へ下るダウンヒル。終盤に5連ヘアピンが待つ狭いワインディング。')
