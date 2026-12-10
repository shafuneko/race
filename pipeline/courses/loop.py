import xml.etree.ElementTree as ET, json, math, collections, sys, pickle
TARGET = {'suzuka': 5807, 'fuji': 4563, 'motegi': 4801, 'tsukuba': 2045, 'okayama': 3703, 'sugo': 3586, 'autopolis': 4674}
BAD = ['pit', 'ピット', 'カート', 'kart', 'KART', 'ショート', 'ドリフト', 'ジムカーナ', 'オーバル', '西コース', 'ミニ', 'レイクサイド', 'MOTO', 'モーターサイクル', 'トレーニング', '1000', 'プッチ', 'Pit', 'マルチ']
GAP2 = 16.0
UNDIR = set()
def load(k):
    r = ET.parse(f'osm/{k}.xml').getroot()
    N = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in r.iter('node')}
    W = []
    for w in r.iter('way'):
        t = {x.get('k'): x.get('v') for x in w.iter('tag')}
        if t.get('highway') != 'raceway': continue
        if any(b in (t.get('name') or '') for b in BAD): continue
        W.append((w.get('id'), [x.get('ref') for x in w.iter('nd')], t))
    # heal small gaps: an end node within 4 m of another raceway node is merged into it
    allnodes = {n for _, nd, _ in W for n in nd}
    import math as _m
    def d2(a, b):
        la = _m.radians(N[a][0]); return ((N[a][1] - N[b][1]) * 111320 * _m.cos(la)) ** 2 + ((N[a][0] - N[b][0]) * 110574) ** 2
    remap = {}
    for wid, nd, t in W:
        own = set(nd)
        for e in (nd[0], nd[-1]):
            best, bd = None, GAP2
            for n in allnodes:
                if n in own: continue
                dd = d2(e, n)
                if dd < bd: bd, best = dd, n
            if best and e not in remap and best not in remap: remap[e] = best
    W = [(wid, [remap.get(n, n) for n in nd], t) for wid, nd, t in W]
    return N, W
def dist(N, a, b):
    la = math.radians((N[a][0] + N[b][0]) / 2)
    return math.hypot((N[a][1] - N[b][1]) * 111320 * math.cos(la), (N[a][0] - N[b][0]) * 110574)
res = {}
import os
ONLY = os.environ.get('ONLY')
if os.environ.get('GAP'): GAP2 = float(os.environ['GAP']) ** 2
if os.environ.get('UND'): UNDIR = set(os.environ['UND'].split(','))
for k, T in TARGET.items():
    if ONLY and k != ONLY: continue
    N, W = load(k)
    # junction nodes: endpoints or nodes shared by >1 way
    cnt = collections.Counter(n for _, nd, _ in W for n in nd)
    edges = []  # (a, b, nodes, length, oneway)
    for wid, nd, t in W:
        cut = [0] + [i for i in range(1, len(nd) - 1) if cnt[nd[i]] > 1] + [len(nd) - 1]
        for a, b in zip(cut[:-1], cut[1:]):
            seg = nd[a:b + 1]; L = sum(dist(N, seg[i], seg[i + 1]) for i in range(len(seg) - 1))
            edges.append((seg[0], seg[-1], seg, L, t.get('oneway') == 'yes' and k not in UNDIR, t))
    adj = collections.defaultdict(list)
    for ei, (a, b, seg, L, ow, t) in enumerate(edges):
        adj[a].append((b, ei, False))
        if not ow: adj[b].append((a, ei, True))
    best = None
    def dfs(start, node, used, nodes_seen, length, path, depth):
        global best
        if depth > 160 or length > T * 1.15: return
        for nb, ei, rev in adj[node]:
            if ei in used: continue
            L2 = length + edges[ei][3]
            if nb == start and len(path) >= 1:
                cand = (abs(L2 - T), path + [(ei, rev)], L2)
                if best is None or cand[0] < best[0]: best = cand
                continue
            if nb in nodes_seen: continue
            dfs(start, nb, used | {ei}, nodes_seen | {nb}, L2, path + [(ei, rev)], depth + 1)
    for s in list(adj):
        dfs(s, s, frozenset(), frozenset([s]), 0, [], 0)
        if best and best[0] < 5: break
    if not best: print(k, 'NO LOOP'); continue
    pts = []
    flags = []
    for ei, rev in best[1]:
        seg = edges[ei][2][::-1] if rev else edges[ei][2]; t = edges[ei][5]
        for n in (seg if not pts else seg[1:]):
            pts.append(N[n]); flags.append((t.get('bridge') == 'yes', t.get('tunnel') == 'yes', int(t.get('layer', '0') or 0)))
    if pts[0] == pts[-1]: pts.pop(); flags.pop()
    directed = all(edges[ei][4] for ei, _ in best[1])
    # signed area (lon-lat, CCW positive on a map)
    A = sum(pts[i][1] * pts[(i + 1) % len(pts)][0] - pts[(i + 1) % len(pts)][1] * pts[i][0] for i in range(len(pts)))
    print(f'{k:10s} target {T} got {best[2]:.0f} m  edges {len(best[1])} directed {directed} orientation {"CCW" if A > 0 else "CW"} bridges {sum(f[0] for f in flags)} layers {collections.Counter(f[2] for f in flags)}')
    res[k] = {'pts': pts, 'flags': flags, 'directed': directed, 'ccw': A > 0, 'len': best[2]}
old = pickle.load(open('loops.pkl', 'rb')) if os.path.exists('loops.pkl') else {}
old.update(res); pickle.dump(old, open('loops.pkl', 'wb'))
