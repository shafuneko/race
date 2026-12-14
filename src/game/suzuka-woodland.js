// Full Suzuka scenery only. This adapts the correlated mask and westward
// foothill silhouettes from PR #15. These are art-directed groups and
// clearings, not a surveyed vegetation or elevation map.
import { woodlandCover, woodlandSpecies } from './sugo-woodland.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
export function suzukaWoodlandProbability(cover, setback) {
  const edge = clamp01((cover - 0.42) / 0.25);
  return 0.025 + edge * edge * (3 - 2 * edge) * (0.70 + 0.26 * clamp01(setback / 130));
}

// Ground sampling intentionally favors the lower road at the crossover.
// For tree clearance check both decks in plan, independent of ground height.
function protectedRoad(track) {
  const size = 32, buckets = new Map(), key = (a, b) => a + ',' + b;
  for (let i = 0; i < track.N; i += 4) {
    const x = track.x[i], z = track.z[i];
    const left = track.wallL[i] + 9, right = track.wallR[i] + 9;
    const pad = Math.max(left, right);
    for (let a = Math.floor((x - pad) / size); a <= Math.floor((x + pad) / size); a++) {
      for (let b = Math.floor((z - pad) / size); b <= Math.floor((z + pad) / size); b++) {
        const k = key(a, b);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(i);
      }
    }
  }
  return (x, z) => {
    const near = buckets.get(key(Math.floor(x / size), Math.floor(z / size)));
    return near?.some(i => {
      const dx = x - track.x[i], dz = z - track.z[i];
      const side = dx * track.lx[i] + dz * track.lz[i];
      const pad = (side >= 0 ? track.wallL[i] : track.wallR[i]) + 9;
      return dx * dx + dz * dz < pad * pad;
    });
  };
}

export function suzukaWoodland(track, count, random, nearest, inPaddock, groundY) {
  const items = [[], [], [], []], stems = new Map(), spacing = 4.2;
  const cellKey = (x, z) => x + ',' + z;
  const inRoadBuffer = protectedRoad(track);
  let accepted = 0;
  for (let attempt = 0; accepted < count && attempt < count * 34; attempt++) {
    const i = Math.floor(random() * track.N), side = random() < 0.5 ? 1 : -1;
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const setback = 8 + random() ** 1.13 * 280, d = side * (wall + setback);
    const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
    if (random() > suzukaWoodlandProbability(woodlandCover(x, z), setback)) continue;

    if (inRoadBuffer(x, z)) continue;
    const q = nearest(x, z);
    if (inPaddock(q.s, 20) && Math.abs(q.d) < 80) continue;
    const a = Math.floor(x / spacing), b = Math.floor(z / spacing);
    let clear = true;
    for (let dz = -1; dz <= 1 && clear; dz++) for (let dx = -1; dx <= 1 && clear; dx++) {
      const near = stems.get(cellKey(a + dx, b + dz));
      if (near?.some(([sx, sz]) => (sx - x) ** 2 + (sz - z) ** 2 < spacing ** 2)) clear = false;
    }
    if (!clear) continue;

    const mix = woodlandSpecies(x, z);
    const conifer = random() < 0.12 + mix * mix * 0.74;
    const type = conifer ? (random() < 0.62 ? 0 : 1) : (random() < 0.50 ? 2 : 3);
    const height = (conifer ? 15.5 : 12) * (0.69 + random() * 0.64);
    const crown = (conifer ? 0.48 : 0.76) * (0.87 + random() * 0.26);
    items[type].push([x, groundY(x, z, q) - 0.2, z, height, random() * 2 * Math.PI, crown]);
    const key = cellKey(a, b);
    if (!stems.has(key)) stems.set(key, []);
    stems.get(key).push([x, z]);
    accepted++;
  }
  return items;
}

const roundDistance = (t, center) => Math.abs(((t - center + 1.5) % 1) - 0.5);
const rise = (t, center, width) => Math.exp(-((roundDistance(t, center) / width) ** 2));

export function suzukaRidge(t, near, phase) {
  const a = t * Math.PI * 2;
  // West is negative world X; the foothills taper on the other bearings.
  const west = 0.43 + 0.57 * rise(t, 0.49, 0.16);
  const shape = 0.27 + 0.44 * rise(t, near ? 0.48 : 0.58, 0.13) +
    0.28 * rise(t, near ? 0.66 : 0.35, 0.08);
  const folds = 0.13 * Math.sin(a * 5 + phase[1]) + 0.073 * Math.sin(a * 11 + phase[2]) +
    0.041 * Math.sin(a * 23 + phase[3]) + 0.017 * Math.sin(a * 37 + phase[0]);
  return Math.max(0.12, (shape + folds) * west);
}

export function suzukaRidgeFacet(angle, phase) {
  return 0.041 * (Math.sin(angle * 7 + phase[0]) + 0.5 * Math.sin(angle * 16 + phase[2]));
}
