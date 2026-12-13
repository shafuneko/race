"""Bake the east loop from Suzuka + the actual eastern shortcut; no C1 assets needed.

From repo root: python pipeline/courses/suzuka_east.py /path/to/east.osm
Extract: https://api.openstreetmap.org/api/0.6/map?bbox=136.5356,34.8434,136.5382,34.8465
Map data © OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright).
The shared centreline and GSI profile come from suzuka.json. The connector's
grade is interpolated, not surveyed. Length reference: https://www.suzukacircuit.jp/course_s/
"""
import json
import math
import sys
from pathlib import Path
from xml.etree import ElementTree

import numpy as np
from scipy.interpolate import CubicHermiteSpline
from scipy.ndimage import gaussian_filter1d

COURSES = Path(__file__).resolve().parents[2] / "src/data/courses"


def shortcut(osm, geo):
    root = ElementTree.parse(osm).getroot()
    way = root.find("way[@id='411295346']")
    if way is None or way.get("version") != "8":
        raise ValueError("Expected the east shortcut (OSM way 411295346 v8); check geometry before updating.")
    nodes = {n.get("id"): (float(n.get("lat")), float(n.get("lon"))) for n in root.findall("node")}
    lat, lon = np.array([nodes[n.get("ref")] for n in way.findall("nd")]).T
    # Same local east/south frame as build.py.
    lat0, lon0 = geo
    lr = math.radians(lat0)
    f = 1 / 298.257222101
    e2 = f * (2 - f)
    v = 1 - e2 * math.sin(lr) ** 2
    east = 6378137 * math.cos(lr) / math.sqrt(v)
    south = 6378137 * (1 - e2) / v ** 1.5
    return np.column_stack((np.radians(lon - lon0) * east, np.radians(lat0 - lat) * south))


def distance(path):
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]


def bake(osm):
    full = json.loads((COURSES / "suzuka.json").read_text())
    path = np.array(full["path"]).reshape(-1, 2)
    link = shortcut(osm, full["geo"])
    leave, join = [np.linalg.norm(path - p, axis=1).argmin() for p in link[[0, -1]]]
    if join >= leave or max(np.linalg.norm(path[i] - p) for i, p in zip([leave, join], link[[0, -1]])) > 2:
        raise ValueError("Shortcut no longer matches the full course.")
    # Follow the existing road from final bend through the S curves. Resample
    # the shortcut at the same ~2 m spacing, smoothing only near the join.
    shared = path[join:leave + 1]
    s_link = distance(link)
    u = np.linspace(0, s_link[-1], round(s_link[-1] / 2) + 1)[1:-1]
    combined = np.vstack([shared, np.column_stack([np.interp(u, s_link, col) for col in link.T])])
    softened = gaussian_filter1d(combined, 2, axis=0, mode="wrap")
    combined[:10] = softened[:10]
    combined[len(shared) - 10:] = softened[len(shared) - 10:]
    points = np.round(combined, 2)
    s = distance(np.vstack([points, points[0]]))
    length = float(s[-1])
    if abs(length - 2243) > 15:
        raise ValueError(f"Unexpected east lap length: {length:.1f} m")
    offset = distance(path)[join]
    shared_end = s[len(shared) - 1]
    line = round(full["startS"] - offset, 1)
    # Preserve the real S-curve climb; match height and grade at both joins.
    keys, heights = np.array(full["elevation"]).T
    h = np.interp(offset + np.array([0, 10, shared_end - 10, shared_end]), keys, heights)
    bridge = CubicHermiteSpline([shared_end, length], h[[3, 0]], [(h[3] - h[2]) / 10, (h[1] - h[0]) / 10])
    stations = np.arange(0, length - 4, 10)
    y = np.where(stations < shared_end, np.interp(stations + offset, keys, heights), bridge(stations))
    elevation = np.column_stack([stations, y.round(2)]).tolist()
    gravel = [[round(a - offset, 1), round(b - offset, 1), side] for a, b, side in full["gravel"]
              if offset < a < b < offset + shared_end]
    gravel.append([round(shared_end - 5, 1), round(length - 12, 1), "L"])
    # Separate ID keeps course records independent of the full figure eight.
    label = "ホームストレートからS字へ。東ショートカットを右に回り、最終コーナーに戻る。"
    full.update(id="suzuka_east", name="SUZUKA EAST", jp="鈴鹿 東コース",
                desc=label + " 接続部標高は推定。© OpenStreetMap contributors・国土地理院", tag=label,
                path=points.ravel().tolist(), elevation=elevation, ground=elevation,
                bank=[[0, 0], [round(length / 2, 1), 0]],
                halfWidth=[[0, 6.5], [160, 7.5], [710, 7.5], [890, 6.0], [1150, 5.5],
                           [round(shared_end, 1), 5.5], [round(length - 45, 1), 6.0]],
                startS=line, spawnS=round((line - 140) % length, 1),
                quickS=round((line - 300) % length, 1), quickV=16.0,
                sectors=[round(line + length * n / 3, 1) for n in (1, 2)], gravel=gravel)
    (COURSES / "suzuka_east.json").write_text(json.dumps(full, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"Suzuka East: {length:.1f} m, shortcut {length - shared_end:.1f} m")


if __name__ == "__main__":
    bake(sys.argv[1])
