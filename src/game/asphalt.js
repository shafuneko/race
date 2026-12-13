// Tileable dry asphalt: rounded, non-uniform aggregate embedded in a finer
// binder bed. One surface drives the three maps so bright stones also have
// physical relief and a corresponding roughness, rather than unrelated noise.
export const ASPHALT_SIZE = 512;
const N = ASPHALT_SIZE;
const TAU = 2 * Math.PI;

export function asphaltMaps() {
  let seed = 8461;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const grid = new Float32Array(32 * 32).map(random);
  const height = new Float32Array(N * N), color = new Float32Array(height.length);
  const top = new Float32Array(height.length);
  const wrap = x => x & (N - 1);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = x => x * x * (3 - 2 * x);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, gx = x >> 4, gy = y >> 4, fx = smooth((x & 15) / 16), fy = smooth((y & 15) / 16);
    const a = gy * 32, b = ((gy + 1) & 31) * 32, r = (gx + 1) & 31;
    const n = mix(mix(grid[a + gx], grid[a + r], fx), mix(grid[b + gx], grid[b + r], fx), fy);
    height[i] = 0.10 + n * 0.13 + random() * 0.045;
    color[i] = 49 + 14 * n + random() * 6;
  }
  // Draw individual worn stones with random size, orientation and shade.
  for (let k = 0; k < 13500; k++) {
    const x = random() * N, y = random() * N, a = TAU * random();
    const u = 1.0 + 2.5 * random() ** 2, v = u * (0.44 + 0.52 * random());
    const h = 0.25 + 0.65 * random(), c = 56 + 39 * random() ** 1.5;
    const ca = Math.cos(a), sa = Math.sin(a), r = Math.ceil(u + 1);
    for (let py = Math.floor(y) - r; py <= y + r; py++) for (let px = Math.floor(x) - r; px <= x + r; px++) {
      const dx = px - x, dy = py - y;
      const xx = (dx * ca + dy * sa) / u, yy = (dy * ca - dx * sa) / v;
      const edge = Math.max(0, 1 - xx * xx - yy * yy);
      const i = wrap(py) * N + wrap(px), high = h * smooth(edge);
      if (high <= top[i]) continue;
      top[i] = high;
      height[i] = 0.14 + high * 0.72;
      const weight = 0.25 + 0.75 * smooth(edge);
      color[i] = mix(color[i], c, weight);
    }
  }
  const albedo = new Uint8ClampedArray(N * N * 4), normal = new Uint8ClampedArray(albedo.length);
  const roughness = new Uint8ClampedArray(albedo.length);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, p = i * 4;
    const c = color[i] * (0.94 + 0.1 * top[i]);
    albedo[p] = c; albedo[p + 1] = c * 1.01; albedo[p + 2] = c * 1.03; albedo[p + 3] = 255;
    const dx = (height[y * N + wrap(x - 1)] - height[y * N + wrap(x + 1)]) * 1.45;
    const dy = (height[wrap(y - 1) * N + x] - height[wrap(y + 1) * N + x]) * 1.45;
    const len = Math.sqrt(1 + dx * dx + dy * dy);
    normal[p] = (dx / len * 0.5 + 0.5) * 255;
    normal[p + 1] = (dy / len * 0.5 + 0.5) * 255;
    normal[p + 2] = (1 / len * 0.5 + 0.5) * 255;
    normal[p + 3] = 255;
    const r = 219 - 19 * top[i] + 5 * height[i];
    roughness[p] = roughness[p + 1] = roughness[p + 2] = r; roughness[p + 3] = 255;
  }
  return { albedo, normal, roughness };
}
