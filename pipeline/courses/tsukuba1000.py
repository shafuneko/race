"""Generate Course 1000 independently of the legacy city and circuit caches."""
import argparse
import json
import math
import os
from pathlib import Path
import urllib.request
import xml.etree.ElementTree as ET

import build

SHORT_LOOP, OUTER_SECTION = "264443876", "264443879"
SOURCE = "https://api.openstreetmap.org/api/0.6/map?bbox=139.9225,36.149,139.926,36.1525"
ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="directory for OSM XML and GSI tiles")
    args = parser.parse_args()
    cache = args.cache.resolve()
    (cache / "dem").mkdir(parents=True, exist_ok=True)
    osm_file = cache / "tsukuba1000.osm"
    if not osm_file.exists():
        with urllib.request.urlopen(SOURCE, timeout=30) as response:
            osm_file.write_bytes(response.read())
    osm = ET.parse(osm_file).getroot()
    def refs_for(way_id):
        way = osm.find(f"way[@id='{way_id}']")
        if way is None or way.find("tag[@k='name']").get("v") != "コース1000":
            raise ValueError(f"Expected the Course 1000 centerline way {way_id}")
        print(f"OpenStreetMap way {way_id}, revision {way.get('version')}")
        return [nd.get("ref") for nd in way.findall("nd")]

    short, outer = refs_for(SHORT_LOOP), refs_for(OUTER_SECTION)
    if short[0] != short[-1]:
        raise ValueError("Expected a closed short layout")
    # Replace the short-loop shortcut with the outside section used by cars.
    ring = short[:-1]
    cut = ring.index(outer[0])
    if ring[(cut + 1) % len(ring)] != outer[-1]:
        outer.reverse()
        cut = ring.index(outer[0])
    if ring[(cut + 1) % len(ring)] != outer[-1]:
        raise ValueError("Outer section does not join the expected shortcut")
    refs = ring[:cut + 1] + outer[1:-1] + ring[cut + 1:]
    if len(refs) < 60 or len(set(refs)) != len(refs):
        raise ValueError("Expected a single closed long centerline")
    nodes = {nd.get("id"): (float(nd.get("lat")), float(nd.get("lon"))) for nd in osm.findall("node")}
    pts = [nodes[ref] for ref in refs]
    os.chdir(cache)
    build.OUT = str(ROOT / "src/data/courses")
    desc = "約1 kmの短いテクニカルコース。右回りの通常レイアウト。"
    # Centerline nearest the main straight by the mapped pit lane (way 1577050083).
    # This is an approximate game timing line, not a surveyed start location.
    pit = {"mid": [36.15072, 139.92476], "dir": [-0.00018, -0.0004], "oneway": True}
    lay = build.make("tsukuba1000", "TSUKUBA COURSE 1000", "筑波コース1000", pts,
               [(0, 0, 0)] * len(pts), 6.15, "circuit", False, desc + " 地図：© OpenStreetMap contributors／標高：国土地理院。", desc, pit)
    path = list(zip(lay["path"][::2], lay["path"][1::2]))
    length = sum(math.dist(a, b) for a, b in zip(path, path[1:] + path[:1]))
    if not 1000 < length < 1070:
        raise ValueError(f"Unexpected centerline length: {length:.1f} m")
    lay["spawnS"] = round((lay["startS"] - 60) % length, 1)
    (Path(build.OUT) / "tsukuba1000.json").write_text(json.dumps(lay, separators=(",", ":")))


if __name__ == "__main__":
    main()
