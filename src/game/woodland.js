// A seeded, position-correlated woodland mask. Larger patches leave ragged
// clearings; the small octave breaks up their edges. No track-specific
// vegetation survey is implied by this procedural scenery.
function hash(x, z, seed) {
  let h = (Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ seed) | 0;
  h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
  h = Math.imul(h ^ h >>> 15, 0x735a2d97);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

function field(x, z, size, seed) {
  const a = x / size, b = z / size, i = Math.floor(a), j = Math.floor(b);
  let u = a - i, v = b - j;
  u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
  const p = hash(i, j, seed), q = hash(i, j + 1, seed);
  const c = p + (hash(i + 1, j, seed) - p) * u;
  const d = q + (hash(i + 1, j + 1, seed) - q) * u;
  return c + (d - c) * v;
}

export function woodlandCover(x, z) {
  return 0.64 * field(x, z, 104, 221) + 0.25 * field(x, z, 39, 333) + 0.11 * field(x, z, 15, 448);
}

export function woodlandSpecies(x, z) {
  return field(x, z, 72, 191);
}

export function woodlandProbability(cover, setback) {
  // Meadows still occasionally carry a tree. Slightly favor the less manicured
  // ground farther from the barriers over an even line down the race corridor.
  const edge = Math.max(0, Math.min(1, (cover - 0.42) / 0.25));
  return 0.025 + edge * edge * (3 - 2 * edge) * (0.70 + 0.26 * Math.min(1, setback / 130));
}
