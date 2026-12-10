# real-world loops -> game layouts (path + elevation from GSI DEM + structures), src/data/courses/<id>.json
import pickle, json, math, io, os, urllib.request, numpy as np, concurrent.futures as cf
from PIL import Image
from scipy import ndimage
OUT = '/home/claude/racing/src/data/courses'
def dem_tiles(lat0, lat1, lon0, lon1):
    def px(lat, lon, z): n = 2 ** z; return (lon + 180) / 360 * n * 256, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n * 256
    def tile(kind, z, x, y):
        p = f'dem/{kind}_{z}_{x}_{y}.png'
        if not os.path.exists(p):
            try: d = urllib.request.urlopen(f'https://cyberjapandata.gsi.go.jp/xyz/{kind}/{z}/{x}/{y}.png', timeout=30).read()
            except Exception: d = b''
            open(p, 'wb').write(d)
        d = open(p, 'rb').read()
        if not d: return None
        a = np.array(Image.open(io.BytesIO(d)).convert('RGB')).astype(np.int64); v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
        h = np.where(v >= 2 ** 23, v - 2 ** 24, v) * 0.01; h = h.astype(float); h[v == 2 ** 23] = np.nan; return h
    out = []
    for kind, z in (('dem5a_png', 15), ('dem_png', 14)):
        x0, y1 = px(lat0, lon0, z); x1, y0 = px(lat1, lon1, z)
        tx0, tx1, ty0, ty1 = int(x0 // 256), int(x1 // 256), int(y0 // 256), int(y1 // 256)
        big = np.full(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.nan)
        TT = [(x, y) for x in range(tx0, tx1 + 1) for y in range(ty0, ty1 + 1)]
        with cf.ThreadPoolExecutor(8) as ex: hs = list(ex.map(lambda t: tile(kind, z, *t), TT))
        for (x, y), h in zip(TT, hs):
            if h is not None: big[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = h
        out.append((z, tx0, ty0, big))
    def sample(lat, lon):
        res = np.full(len(lat), np.nan)
        for z, tx0, ty0, big in out:
            n = 2 ** z; fx = (lon + 180) / 360 * n * 256 - tx0 * 256 - 0.5; fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n * 256 - ty0 * 256 - 0.5
            v = ndimage.map_coordinates(np.nan_to_num(big, nan=-9999), [fy, fx], order=1)
            ok = np.isnan(res) & (v > -1000); res[ok] = v[ok]
        return np.where(np.isnan(res), np.nanmedian(res) if np.isfinite(res).any() else 0, res)
    return sample
def make(cid, name, jp, latlon, flags, hw, kind, ccw_wanted=None, desc='', tag='', pit=None, frame=None):
    lat = np.array([p[0] for p in latlon]); lon = np.array([p[1] for p in latlon])
    A = np.sum(lon * np.roll(lat, -1) - np.roll(lon, -1) * lat)
    if ccw_wanted is not None and (A > 0) != ccw_wanted: lat, lon, flags = lat[::-1], lon[::-1], flags[::-1]
    la0, lo0 = lat.mean(), lon.mean()
    A_, F_ = 6378137.0, 1 / 298.257222101; E2_ = F_ * (2 - F_)
    if frame: la0, lo0 = frame          # shared frame with the baked city (same projection as the city bake)
    lr = math.radians(la0); N0_ = A_ / math.sqrt(1 - E2_ * math.sin(lr) ** 2); M0_ = A_ * (1 - E2_) / (1 - E2_ * math.sin(lr) ** 2) ** 1.5
    x = np.radians(lon - lo0) * N0_ * math.cos(lr); z = -np.radians(lat - la0) * M0_
    # resample 2 m, smooth (closed)
    P = np.stack([x, z], 1); seg = np.hypot(*np.diff(np.vstack([P, P[:1]]), axis=0).T); cum = np.concatenate([[0], np.cumsum(seg)]); L = cum[-1]
    s = np.arange(0, L, 2.0)
    xs = np.interp(s, cum, np.append(x, x[0])); zs = np.interp(s, cum, np.append(z, z[0]))
    fl = np.array(flags, float)
    fi = np.interp(s, cum, np.append(np.arange(len(x)), len(x)))
    st = fl[np.clip(np.round(fi).astype(int), 0, len(fl) - 1) % len(fl)]       # bridge, tunnel, layer per sample
    sig = 1.5 if kind == 'circuit' else 4
    xs = ndimage.gaussian_filter1d(xs, sig, mode='wrap'); zs = ndimage.gaussian_filter1d(zs, sig, mode='wrap')
    seg = np.hypot(np.diff(np.append(xs, xs[0])), np.diff(np.append(zs, zs[0]))); s2 = np.concatenate([[0], np.cumsum(seg)])[:-1]; L = s2[-1] + seg[-1]
    # ground from GSI DEM
    latS = la0 - np.degrees(zs / M0_); lonS = lo0 + np.degrees(xs / (N0_ * math.cos(lr)))
    smp = dem_tiles(latS.min() - 0.002, latS.max() + 0.002, lonS.min() - 0.002, lonS.max() + 0.002)
    g = smp(latS, lonS)
    g = ndimage.median_filter(g, 9, mode='wrap'); g = ndimage.gaussian_filter1d(g, 6 if kind == 'circuit' else 10, mode='wrap')
    # structures: elevated / tunnel / cutting offsets, eased over ~120 m
    off = np.zeros(len(s2))
    br, tu, ly = st[:, 0], st[:, 1], st[:, 2]
    if kind == 'circuit': off = np.zeros(len(s2))
    else: off = np.where(tu > 0, -11.0, np.where(br > 0, 9.0 + 4 * np.maximum(ly - 1, 0), np.where(ly < 0, -6.0, 0.0)))
    off = ndimage.gaussian_filter1d(off, 18 if kind == 'circuit' else 30, mode='wrap')
    y = g + off
    if kind == 'circuit' and (ly >= 1).any():
        # overpass: the deck spans straight between the embankments either side of the bridge...
        n = len(y); idx = np.where(ly >= 1)[0]
        runs = np.split(idx, np.where(np.diff(idx) > 1)[0] + 1)
        for r in runs:
            a, b = (r[0] - 30) % n, (r[-1] + 30) % n
            span = (b - a) % n
            for j in range(span + 1): y[(a + j) % n] = y[a] + (y[b] - y[a]) * j / span
        # ...and must clear the road underneath by 7.5 m
        need = np.zeros(n)
        for i in idx:
            dd = (xs - xs[i]) ** 2 + (zs - zs[i]) ** 2; far = np.abs(((np.arange(n) - i + n // 2) % n) - n // 2) > 60
            dd[~far] = 1e18; j = int(np.argmin(dd))
            if dd[j] < 15 ** 2: need[i] = max(need[i], y[j] + 7.5 - y[i])
        if need.max() > 0: y = y + ndimage.gaussian_filter1d(ndimage.maximum_filter1d(need, 40, mode='wrap'), 25, mode='wrap') * 1.0
    # grade limit (circuits rarely exceed ~10 %, the expressway ~7 %)
    gmax = 0.11 if kind == 'circuit' else 0.07
    for _ in range(3000):
        d = np.diff(np.append(y, y[0])) / 2.0
        if np.abs(d).max() <= gmax: break
        y = ndimage.gaussian_filter1d(y, 2, mode='wrap')
    # curvature (math frame X=x, Y=-z; + = left)
    H = np.unwrap(np.arctan2(-np.gradient(zs), np.gradient(xs))); k = np.gradient(H) / 2.0
    k = ndimage.gaussian_filter1d(k, 3, mode='wrap')
    # start line: 55 % down the longest straight
    straight = ndimage.uniform_filter1d((np.abs(k) < 1 / 600).astype(float), 25, mode='wrap') > 0.95
    best, bl, cur, c0 = 0, 0, 0, 0
    sw = np.concatenate([straight, straight])
    for i, v in enumerate(sw):
        if v: cur += 1
        else:
            if cur > bl: bl, best = cur, i - cur
            cur = 0
    st0 = (best % len(s2)) * 2.0; slen = bl * 2.0
    startS = (st0 + slen * 0.55) % L
    gravel = []
    if kind == 'circuit':
        ks = ndimage.uniform_filter1d(k, 15, mode='wrap'); on = np.abs(ks) > 1 / 90
        i = 0
        while i < len(on):
            if on[i]:
                j = i
                while j < len(on) and on[j]: j += 1
                a, b = s2[i] - 10, s2[min(j, len(on) - 1)] + 30
                gravel.append([round(float(a) % L, 1), round(float(min(b, L - 1)), 1), 'R' if ks[i] > 0 else 'L'])
                i = j
            else: i += 1
    tunnels = []
    if kind != 'circuit':
        i = 0
        while i < len(tu):
            if tu[i] > 0:
                j = i
                while j < len(tu) and tu[j] > 0: j += 1
                if (j - i) * 2 > 40: tunnels.append([round(float(s2[i]), 1), round(float(s2[j - 1]), 1)])
                i = j
            else: i += 1
    if pit:
        px_ = np.radians(pit['mid'][1] - lo0) * 6378137 * math.cos(math.radians(la0)); pz_ = -np.radians(pit['mid'][0] - la0) * 6367000
        i = int(np.argmin((xs - px_) ** 2 + (zs - pz_) ** 2)); startS = float(s2[i])
        tx, tz = np.gradient(xs)[i], np.gradient(zs)[i]
        dx, dz = pit['dir'][0] * 91000, -pit['dir'][1] * 111000
        print('   pit start', round(startS), 'pit oneway', pit['oneway'], 'agrees' if tx * dx + tz * dz > 0 else 'OPPOSITE')
    # flying-start point ~300 m before the line, at a speed the corner allows (crude grip profile, 1.3 g)
    vlim = np.minimum(80, np.sqrt(1.3 * 9.81 / np.maximum(np.abs(k), 1e-4)))
    for _ in range(3):
        for i in range(len(vlim) - 1, -1, -1): vlim[i] = min(vlim[i], math.sqrt(vlim[(i + 1) % len(vlim)] ** 2 + 2 * 9.0 * 2.0))
    qS = (startS - 300) % L; qi = int(qS / 2.0) % len(vlim)
    quickV = round(float(min(55, 0.8 * vlim[qi])), 1)
    rel = (s2 - startS) % L
    y0 = 0.0 if frame else float(y.min())
    lay = {
        'id': cid, 'name': name, 'jp': jp, 'real': True, 'desc': desc, 'tag': tag,
        'theme': 'circuit' if kind == 'circuit' else 'highway', 'night': kind != 'circuit',
        'walls': 'tight' if kind != 'circuit' else None, 'wallGap': 0.45, 'curbs': kind == 'circuit', 'run': 'paved' if kind != 'circuit' else None,
        'version': 1,
        'path': [round(float(v), 2) for p in zip(xs, zs) for v in p],
        'elevation': [[round(float(s2[i]), 1), round(float(y[i] - y0), 2)] for i in range(0, len(s2), 5)],
        'ground': [[round(float(s2[i]), 1), round(float(g[i] - y0), 2)] for i in range(0, len(s2), 5)],
        'city': bool(frame),
        'bank': [[0, 0], [L / 2, 0]],
        'halfWidth': [[0, hw], [L / 2, hw]],
        'startS': round(float(startS), 1), 'spawnS': round(float((startS - 140) % L), 1),
        'quickS': round(float(qS), 1), 'quickV': quickV,
        'sectors': [round(float((startS + L / 3) % L), 1), round(float((startS + 2 * L / 3) % L), 1)],
        'gravel': gravel, 'paved': [], 'tunnels': tunnels,
        'geo': [round(float(la0), 6), round(float(lo0), 6)],
    }
    json.dump(lay, open(f'{OUT}/{cid}.json', 'w'), separators=(',', ':'))
    print(f'{cid:9s} L {L:6.0f} m  elev {y.min():.1f}..{y.max():.1f} (Δ{y.max() - y.min():.1f})  start {startS:.0f} straight {slen:.0f}  gravel {len(gravel)} tunnels {len(tunnels)}  max grade {np.abs(np.diff(y)).max() / 2 * 100:.1f}%')
    return lay
if __name__ == '__main__':
    R = pickle.load(open('loops.pkl', 'rb')); PITS = json.load(open('pits.json'))
    META = {
        'suzuka': ('SUZUKA', '鈴鹿', 6.8, None, '立体交差の8の字。S字・デグナー・スプーン・130R。'),
        'fuji': ('FUJI', '富士', 7.5, None, '1.5kmのストレートから1コーナーへのフルブレーキング。'),
        'motegi': ('MOTEGI', 'もてぎ', 7.0, False, 'ストップ＆ゴー。ヘアピンと90度コーナーの連続。'),
        'tsukuba': ('TSUKUBA', '筑波', 6.0, False, '2kmの短いテクニカルコース。最終コーナーの立ち上がりが全て。'),
        'okayama': ('OKAYAMA', '岡山', 6.5, None, '中低速コーナー主体。アトウッドからバックストレートへ。'),
        'sugo': ('SUGO', 'SUGO', 6.5, None, '高低差の大きい丘陵コース。最終コーナーからの急な上り。'),
        'autopolis': ('AUTOPOLIS', 'オートポリス', 7.0, None, '標高900mの山の上。アップダウンの激しい高速テクニカル。'),
    }
    # Shuto C1 (inner loop: counter-clockwise on the map), from the Tokyo OSM extract
    import sys as _s; _s.path.insert(0, '/home/claude/plateau')
    D = pickle.load(open('/home/claude/plateau/osm_mw.pkl', 'rb')); Nn, Wy = D['nodes'], D['ways']
    for p, ws in pickle.load(open('/home/claude/plateau/c1_loops.pkl', 'rb')):
        pts = [Nn[n] for n in p[:-1]]
        A = sum(pts[i][1] * pts[(i + 1) % len(pts)][0] - pts[(i + 1) % len(pts)][1] * pts[i][0] for i in range(len(pts)))
        if A > 0:   # CCW = inner loop
            fl = []
            for i in range(len(pts)):
                t = Wy[ws[min(i, len(ws) - 1)]]['tags']
                fl.append((t.get('bridge') in ('yes', 'viaduct'), t.get('tunnel') in ('yes', 'building_passage'), int((t.get('layer') or '0').split(';')[0] or 0)))
            make('c1', 'SHUTO C1', '首都高 都心環状線', pts, fl, 3.9, 'highway', None,
                 '首都高の都心環状線・内回り。高架とトンネル、ぎりぎりの壁、江戸橋・谷町・浜崎橋のきついコーナー。',
                 '首都高 都心環状線・内回りを夜に。実際の線形・高架・トンネル。', frame=(35.6740, 139.7400))
            break
    for cid, (nm, jp, hw, ccw, desc) in META.items():
        r = R[cid]
        make(cid, nm, jp, r['pts'], r['flags'], hw, 'circuit', ccw if not r['directed'] else None, desc, desc, PITS.get(cid))
