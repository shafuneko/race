import urllib.request, os, time, sys, concurrent.futures as cf
# name: lat0, lat1, lon0, lon1
B = {'turnpike': (35.190, 35.262, 139.060, 139.150), 'haruna': (36.455, 36.505, 138.855, 138.935)}
jobs = []
for k, (a0, a1, o0, o1) in B.items():
    st = 0.01; la = a0
    while la < a1:
        lo = o0
        while lo < o1:
            jobs.append((k, la, lo, st)); lo += st
        la += st
def get(j):
    k, la, lo, st = j; p = f'osm/t/{k}_{la:.3f}_{lo:.3f}.xml'
    if os.path.exists(p) and os.path.getsize(p) > 500: return p, 'cached'
    u = f'https://api.openstreetmap.org/api/0.6/map?bbox={lo:.4f},{la:.4f},{lo+st:.4f},{la+st:.4f}'
    for t in range(3):
        try: d = urllib.request.urlopen(u, timeout=120).read(); open(p, 'wb').write(d); return p, len(d) // 1000
        except Exception as e: err = e; time.sleep(2)
    return p, 'ERR ' + str(err)
with cf.ThreadPoolExecutor(4) as ex:
    for p, r in ex.map(get, jobs): print(p, r)
