import urllib.request, os, time, json
C = {  # name: (lat, lon, half-size deg)
 'suzuka': (34.8431, 136.5407, 0.012), 'fuji': (35.3717, 138.9271, 0.014), 'motegi': (36.5327, 140.2272, 0.012),
 'tsukuba': (36.1505, 139.9203, 0.006), 'okayama': (34.9150, 134.2210, 0.010), 'sugo': (38.1406, 140.7778, 0.010),
 'autopolis': (33.0371, 130.9746, 0.012),
}
C.update(json.load(open('circuits.json')))
for k, (la, lo, h) in C.items():
    p = f'osm/{k}.xml'
    if os.path.exists(p) and os.path.getsize(p) > 1000: continue
    u = f'https://api.openstreetmap.org/api/0.6/map?bbox={lo-h:.4f},{la-h:.4f},{lo+h:.4f},{la+h:.4f}'
    try: open(p, 'wb').write(urllib.request.urlopen(u, timeout=120).read()); print(k, os.path.getsize(p) // 1000, 'KB')
    except Exception as e: print(k, 'ERR', e)
    time.sleep(1)

