// Fictional circuit "Kirishima Ring" — built from straight/arc segments, curvature-smoothed
// (clothoid-like transitions), with elevation, banking, curbs, runoff zones and walls.
import { sin, cos, sqrt, abs, min, max, floor, clamp, PI, rng, smoothstep, atan2 } from './dmath.js';

const DEG = PI / 180;

export const LAYOUT = {
  id: 'kirishima', name: 'KIRISHIMA RING', jp: '霧島リンク',
  version: 2,
  segments: [["S", 558.471], ["A", 20, -95], ["S", 110], ["A", 65, -40], ["S", 70], ["A", 70, 50], ["S", 120], ["A", 95, -65], ["S", 15], ["A", 110, 35], ["S", 150], ["A", 230, -30], ["A", 120, -30], ["S", 220], ["A", 17, 50], ["S", 8], ["A", 17, -50], ["S", 190], ["A", 28, -92], ["S", 50], ["A", 19, -88], ["S", 160], ["A", 38, 60], ["S", 30], ["A", 55, 30], ["S", 560.741], ["A", 75, -55], ["S", 25], ["A", 95, -40]],
  // elevation keypoints [s, y]: downhill braking into T1, climb to a blind crest in the esses
  elevation: [[0, 0], [300, 1.5], [480, 0], [570, -3.5], [700, -1.5], [830, 2.5], [1000, 12], [1085, 19.5], [1160, 17], [1260, 12], [1400, 6], [1520, 2], [1750, -2], [1980, -4.5], [2100, -5], [2300, -3], [2600, 1], [2880, 3], [3000, 1.5]],
  // bank keypoints [s, rad] (+ = left side higher). T5 & T11/12 are off-camber
  bank: [[0, 0.012], [520, 0.012], [555, 0.035], [600, 0.035], [640, 0.012], [1095, 0.012], [1125, 0.045], [1190, 0.045], [1230, 0.012], [1330, 0.012], [1380, 0.04], [1520, 0.04], [1560, 0.012], [2240, 0.012], [2265, 0.03], [2350, 0.03], [2380, 0.012], [2890, 0.012], [2930, 0.05], [3050, 0.05]],
  halfWidth: [[0, 5.5], [480, 5.5], [560, 5.0], [2990, 5.0], [3050, 5.5]],
  startS: 120,
  spawnS: 2700,
  quickS: 2640, quickV: 44, // flying-start retry: ~160 km/h before the final corner
  sectors: [1250, 2150],
  gravel: [[540, 670, 'L'], [990, 1110, 'L'], [810, 890, 'R'], [1950, 2110, 'L'], [2900, 3076, 'L']],
  paved: [[1725, 1800, 'B']],
};

// Fictional "Shiokaze Bay": flat, fast seaside circuit. 600 m pit straight into a heavy-braking right, a
// climbing esses, a long back straight broken by a flat-out kink, a tight hairpin at the end of it (the main
// overtaking spot), a chicane and a quick S-bend onto the pit straight.
export const LAYOUT_BAY = {
  id: 'shiokaze', name: 'SHIOKAZE BAY', jp: '潮風ベイサーキット', theme: 'coast',
  version: 1,
  segments: [["S", 600], ["A", 28, -100], ["S", 120], ["A", 80, 45], ["A", 80, -45], ["S", 483.49], ["A", 60, -80], ["S", 250], ["A", 300, 20], ["S", 180], ["A", 40, -60], ["S", 629.2], ["A", 500, -8], ["A", 500, 8], ["S", 380], ["A", 16, -140], ["S", 220], ["A", 50, 60], ["S", 15], ["A", 50, -60], ["S", 300], ["A", 120, 30], ["A", 120, -30], ["S", 200]],
  elevation: [[0, 0], [560, -0.6], [700, -0.4], [900, 1.5], [1300, 3.5], [1500, 4.5], [1800, 6], [2050, 5.5], [2500, 3.5], [2900, 1.2], [3200, 0], [3600, -0.8], [3950, -0.3]],
  bank: [[0, 0.012], [1700, 0.012], [1730, 0.03], [1800, 0.03], [1830, 0.012], [3160, 0.012], [3190, 0.05], [3225, 0.05], [3260, 0.012]],
  halfWidth: [[0, 6.5], [560, 6.5], [620, 6.0], [3950, 6.0], [4150, 6.5]],
  startS: 250,
  spawnS: 4020,
  quickS: 3600, quickV: 46,
  sectors: [1460, 2900],
  gravel: [[560, 720, 'L'], [1360, 1500, 'L'], [1700, 1850, 'R'], [1980, 2090, 'L'], [3140, 3270, 'L']],
  paved: [[3430, 3590, 'B']],
};

// Fictional "Wangan Loop": a closed expressway ring. Three lanes, concrete walls right at the shoulder (no runoff
// - rubbing the wall and leaning on rivals is part of it), superelevated sweepers, a tight junction S and a
// twisty section before the long right-hander onto the 1 km straight.
export const LAYOUT_HWY = {
  id: 'wangan', name: 'WANGAN LOOP', jp: '湾岸ループ', theme: 'highway',
  walls: 'tight', wallGap: 0.6, curbs: false, run: 'paved',
  version: 1,
  segments: [["S", 1000], ["A", 350, -90], ["S", 184.24], ["A", 90, -50], ["A", 90, 50], ["S", 200], ["A", 300, -90], ["S", 1158.55], ["A", 200, -60], ["A", 120, -30], ["S", 550], ["A", 150, 45], ["A", 150, -45], ["A", 250, -90], ["S", 200]],
  elevation: [[0, 0], [900, 0.5], [1300, 4], [1700, 6], [1950, 5], [2400, 2], [3000, 0], [3600, 1], [4000, 5], [4500, 8], [4800, 6], [5200, 1.5]],
  bank: [[0, 0], [980, 0], [1050, 0.05], [1500, 0.05], [1570, 0], [1720, 0], [1760, 0.04], [1800, 0], [1830, -0.04], [1880, 0], [2070, 0], [2140, 0.05], [2520, 0.05], [2590, 0], [3700, 0], [3760, 0.05], [3980, 0.05], [4030, 0], [4540, 0], [4590, -0.03], [4640, 0], [4690, 0.03], [4760, 0.03], [4820, 0.05], [5140, 0.05], [5200, 0]],
  halfWidth: [[0, 6.5], [5371, 6.5]],
  startS: 300,
  spawnS: 5250,
  quickS: 4440, quickV: 52,
  sectors: [1900, 3800],
  gravel: [],
  paved: [],
};

const SURF = {
  ASPHALT: 0, CURB: 1, GRASS: 2, GRAVEL: 3, PAVED: 4, LINE: 5,
};
export { SURF };
const SURF_PARAM = [
  { mu: 1.0, drag: 0 },
  { mu: 0.92, drag: 0.004 },
  { mu: 0.45, drag: 0.1 },
  { mu: 0.5, drag: 0.32 },
  { mu: 0.9, drag: 0.004 },
  { mu: 0.9, drag: 0 },
];
// R2 game uses 'real' on every course. 'arcade' remains an explicit legacy test setting.
const OFF = { arcade: { grass: [0.8, 0.012], gravel: [0.74, 0.045] }, real: { grass: [0.45, 0.1], gravel: [0.5, 0.32] } };
export function setOffTrack(mode) {
  const o = OFF[mode] || OFF.real;
  SURF_PARAM[2].mu = o.grass[0]; SURF_PARAM[2].drag = o.grass[1];
  SURF_PARAM[3].mu = o.gravel[0]; SURF_PARAM[3].drag = o.gravel[1];
}

// periodic Catmull-Rom over [s, v] keypoints
function periodicCurve(keys, L) {
  const n = keys.length;
  return (s) => {
    s = s - L * floor(s / L);
    let i = 0;
    while (i < n - 1 && keys[i + 1][0] <= s) i++;
    const k1 = keys[i], k2 = i + 1 < n ? keys[i + 1] : [keys[0][0] + L, keys[0][1]];
    const k0 = i > 0 ? keys[i - 1] : [keys[n - 1][0] - L, keys[n - 1][1]];
    const k3 = i + 2 < n ? keys[i + 2] : [keys[(i + 2) % n][0] + L, keys[(i + 2) % n][1]];
    const t = (s - k1[0]) / (k2[0] - k1[0]);
    const m1 = (k2[1] - k0[1]) / (k2[0] - k0[0]) * (k2[0] - k1[0]);
    const m2 = (k3[1] - k1[1]) / (k3[0] - k1[0]) * (k2[0] - k1[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * k2[1] + (t3 - t2) * m2;
  };
}

// On compact, single-level tracks opposite straights can be closer together
// than their generated runoffs. Keep a gap between their walls, not just
// between the road edges. Overpasses and hidden return roads must not opt in.
function separateRunoffs(track, gap) {
  const { N, ds, x, z, lx, lz, hw, wallL, wallR, cell, grid } = track;
  for (let i = 0; i < N; i++) {
    const cx = floor(x[i] / cell), cz = floor(z[i] / cell);
    const radius = 2 * max(wallL[i], wallR[i]) + gap, reach = Math.ceil(radius / cell);
    for (let a = cx - reach; a <= cx + reach; a++) for (let b = cz - reach; b <= cz + reach; b++) {
      const list = grid.get(a + ',' + b);
      if (!list) continue;
      for (const j of list) {
        const steps = abs(i - j);
        if (min(steps, N - steps) * ds < 40) continue; // exclude the same local bend
        const dx = x[j] - x[i], dz = z[j] - z[i], rr = dx * dx + dz * dz;
        if (rr > radius * radius) continue;
        const lateral = dx * lx[i] + dz * lz[i];
        const wall = lateral > 0 ? wallL : wallR;
        // For the wall point p = center[i] + d * outward, require
        // |p - center[j]| >= d + gap. Squaring cancels the d² terms.
        const cap = (rr - gap * gap) / (2 * (abs(lateral) + gap));
        wall[i] = min(wall[i], max(hw[i] + 3.5, cap));
      }
    }
  }
  // Taper both sides of a narrowing without averaging a cap back out.
  // Two laps propagate the limit across the seam in either direction.
  for (const wall of [wallL, wallR]) for (const dir of [1, -1]) {
    for (let k = 0; k < 2 * N; k++) {
      const i = (dir * k + 2 * N) % N, prev = (i - dir + N) % N;
      wall[i] = min(wall[i], wall[prev] + ds / 3);
    }
  }
}

export class Track {
  constructor(layout = LAYOUT) {
    this.layout = layout;
    this.ds = 1.0;
    this._build();
  }

  _build() {
    const lay = this.layout;
    let N, L, ds, ksm, X, Y, H, ex = 0, ey = 0;
    if (lay.path) {
      // real-world centreline: closed polyline [x0, z0, x1, z1, ...] (x east, z south), resampled to ~1 m
      const P = lay.path, n = P.length / 2, cum = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; cum[i + 1] = cum[i] + Math.hypot(P[j * 2] - P[i * 2], P[j * 2 + 1] - P[i * 2 + 1]); }
      L = cum[n]; N = floor(L); ds = L / N;
      this.N = N; this.ds = ds; this.length = L;
      X = new Float64Array(N + 1); Y = new Float64Array(N + 1); H = new Float64Array(N + 1);
      let k = 0;
      for (let i = 0; i <= N; i++) {
        const s = (i % N) * ds; while (k < n - 1 && cum[k + 1] < s) k++;
        const t = (s - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]), j = (k + 1) % n;
        X[i] = P[k * 2] + (P[j * 2] - P[k * 2]) * t; Y[i] = -(P[k * 2 + 1] + (P[j * 2 + 1] - P[k * 2 + 1]) * t);
      }
      const hd = (i) => { const a = (i - 1 + N) % N, b = (i + 1) % N; return Math.atan2(Y[b] - Y[a], X[b] - X[a]); };
      let prev = hd(0); H[0] = prev;
      for (let i = 1; i <= N; i++) { const h = hd(i % N); let d = h - prev; d -= 2 * PI * Math.round(d / (2 * PI)); H[i] = H[i - 1] + d; prev = h; }
      const kap = new Float64Array(N);
      // curvature from wrapped heading differences, then a light box smoothing (~10 m)
      for (let i = 0; i < N; i++) { let d = hd((i + 1) % N) - hd((i - 1 + N) % N); d -= 2 * PI * Math.round(d / (2 * PI)); kap[i] = d / (2 * ds); }
      ksm = kap;
      const W = floor(4 / ds);
      for (let pass = 0; pass < 3; pass++) {
        const out = new Float64Array(N); let sum = 0;
        for (let j = -W; j <= W; j++) sum += ksm[(j + N) % N];
        for (let i = 0; i < N; i++) { out[i] = sum / (2 * W + 1); sum += ksm[(i + W + 1) % N] - ksm[(i - W + N) % N]; }
        ksm = out;
      }
      this.closureErr = 0;
    } else {
      // curvature profile
      L = 0;
      for (const s of lay.segments) L += s[0] === 'S' ? s[1] : s[1] * abs(s[2] * DEG);
      N = floor(L / this.ds);
      this.N = N;
      this.ds = L / N;
      this.length = L;
      ds = this.ds;
      const kap = new Float64Array(N);
      let acc = 0;
      // exact overlap integration (no quantisation of short arcs)
      for (const s of lay.segments) {
        const len = s[0] === 'S' ? s[1] : s[1] * abs(s[2] * DEG);
        const k = s[0] === 'S' ? 0 : (s[2] > 0 ? 1 : -1) / s[1];
        const end = acc + len;
        if (k !== 0) {
          for (let i = floor(acc / ds); i < N && i * ds < end; i++) {
            const ov = min(end, (i + 1) * ds) - max(acc, i * ds);
            if (ov > 0) kap[i] += k * ov / ds;
          }
        }
        acc = end;
      }
      // smoothing (box filter x3 ~ gaussian), window ~ 14 m
      ksm = kap;
      const W = floor(8 / ds);
      for (let pass = 0; pass < 3; pass++) {
        const out = new Float64Array(N);
        let sum = 0;
        for (let j = -W; j <= W; j++) sum += ksm[(j + N) % N];
        for (let i = 0; i < N; i++) {
          out[i] = sum / (2 * W + 1);
          sum += ksm[(i + W + 1) % N] - ksm[(i - W + N) % N];
        }
        ksm = out;
      }
      // integrate heading and position (math XY, then world x=X, z=-Y)
      X = new Float64Array(N + 1); Y = new Float64Array(N + 1); H = new Float64Array(N + 1);
      let totK = 0;
      for (let i = 0; i < N; i++) totK += ksm[i] * ds;
      const kcorr = (-2 * PI - totK) / L; // enforce exactly -360°
      for (let i = 0; i < N; i++) ksm[i] += kcorr;
      for (let i = 0; i < N; i++) {
        const hm = H[i] + ksm[i] * ds * 0.5;
        X[i + 1] = X[i] + cos(hm) * ds;
        Y[i + 1] = Y[i] + sin(hm) * ds;
        H[i + 1] = H[i] + ksm[i] * ds;
      }
      ex = X[N]; ey = Y[N];
      this.closureErr = sqrt(ex * ex + ey * ey);
    }
    const elev = periodicCurve(lay.elevation, L);
    const bank = periodicCurve(lay.bank, L);
    const hw = periodicCurve(lay.halfWidth, L);
    // arrays
    this.x = new Float64Array(N); this.z = new Float64Array(N); this.y = new Float64Array(N);
    this.tx = new Float64Array(N); this.tz = new Float64Array(N);
    this.lx = new Float64Array(N); this.lz = new Float64Array(N);
    this.k = ksm; this.bank = new Float64Array(N); this.hw = new Float64Array(N);
    this.curbL = new Float32Array(N); this.curbR = new Float32Array(N);
    this.runL = new Uint8Array(N); this.runR = new Uint8Array(N);
    this.wallL = new Float32Array(N); this.wallR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const f = i / N;
      const xx = X[i] - ex * f, yy = Y[i] - ey * f;
      this.x[i] = xx; this.z[i] = -yy;
      const h = H[i] + ksm[i] * 0; // heading
      const tx = cos(h), tz = -sin(h);
      this.tx[i] = tx; this.tz[i] = tz;
      this.lx[i] = tz; this.lz[i] = -tx;
      const s = i * ds;
      this.y[i] = elev(s);
      this.bank[i] = bank(s);
      this.hw[i] = hw(s);
    }
    // curbs: where |curvature| high; inside apex + outside exit, with lead-in/out
    const kAbs = (i) => abs(ksm[(i + N) % N]);
    const curbW = 1.1;
    for (let i = 0; i < N; i++) {
      const k = ksm[i];
      let m = 0;
      for (let j = -12; j <= 12; j++) m = max(m, kAbs(i + j));
      if (m > 1 / 160) {
        // inside of turn
        const kk = ksm[i];
        let insideL = 0, insideR = 0;
        // find dominant sign nearby
        let ssum = 0;
        for (let j = -12; j <= 12; j++) ssum += ksm[(i + j + N) % N];
        if (ssum > 0) insideL = 1; else insideR = 1;
        if (insideL) this.curbL[i] = curbW; else this.curbR[i] = curbW;
        // outside curb on exit/entry zones (where curvature decreasing)
        if (kAbs(i) < m * 0.8) { if (insideL) this.curbR[i] = curbW; else this.curbL[i] = curbW; }
      }
    }
    if (lay.curbs === false) { this.curbL.fill(0); this.curbR.fill(0); }
    // runoff
    const inRange = (s, a, b) => s >= a && s <= b;
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      let rl = lay.run === 'paved' ? SURF.PAVED : SURF.GRASS, rr = rl;
      for (const [a, b, side] of lay.gravel) if (inRange(s, a, b)) { if (side === 'L' || side === 'B') rl = SURF.GRAVEL; if (side === 'R' || side === 'B') rr = SURF.GRAVEL; }
      for (const [a, b, side] of lay.paved) if (inRange(s, a, b)) { if (side === 'L' || side === 'B') rl = SURF.PAVED; if (side === 'R' || side === 'B') rr = SURF.PAVED; }
      this.runL[i] = rl; this.runR[i] = rr;
      // wall distance: wider on outside of corners & after long straights
      let kmax = 0, ksum = 0;
      for (let j = -40; j <= 15; j++) { const kk = ksm[(i + j + N) % N]; ksum += kk; kmax = max(kmax, abs(kk)); }
      const corner = smoothstep(1 / 400, 1 / 60, kmax);
      const base = 4.5 + 2 * (1 - corner);
      const outside = 6 + 14 * corner;
      if (ksum > 0) { this.wallR[i] = this.hw[i] + outside; this.wallL[i] = this.hw[i] + base; }
      else { this.wallL[i] = this.hw[i] + outside; this.wallR[i] = this.hw[i] + base; }
      if (rl === SURF.GRAVEL) this.wallL[i] = max(this.wallL[i], this.hw[i] + 18);
      if (rr === SURF.GRAVEL) this.wallR[i] = max(this.wallR[i], this.hw[i] + 18);
    }
    // street / expressway: the wall sits right at the shoulder
    if (lay.walls === 'tight') for (let i = 0; i < N; i++) { this.wallL[i] = this.hw[i] + (lay.wallGap || 0.6); this.wallR[i] = this.wallL[i]; }
    // smooth wall distance
    else for (const arr of [this.wallL, this.wallR]) {
      for (let p = 0; p < 4; p++) {
        const c = Float32Array.from(arr);
        for (let i = 0; i < N; i++) {
          let s = 0;
          for (let j = -15; j <= 15; j++) s += c[(i + j + N) % N];
          arr[i] = max(s / 31, this.hw[i] + 3.5);
        }
      }
    }
    // sprint (point-to-point pass): the loop closes through a hidden connector after the finish run-off
    this.sprint = lay.sprint || null;
    this.hiddenI = new Uint8Array(N);
    if (this.sprint) for (const [a, b] of this.sprint.hidden) for (let i = Math.max(0, floor(a / ds)); i < min(N, Math.ceil(b / ds)); i++) this.hiddenI[i] = 1;
    // spatial grid for global lookup
    this.cell = 40;
    this.grid = new Map();
    for (let i = 0; i < N; i++) {
      const key = floor(this.x[i] / this.cell) + ',' + floor(this.z[i] / this.cell);
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    }
    if (lay.infieldGap) separateRunoffs(this, lay.infieldGap);
    // deterministic micro-bumps (value noise table)
    const r = rng(1234);
    this.noise = new Float32Array(N);
    for (let i = 0; i < N; i++) this.noise[i] = r() * 2 - 1;
  }

  // minimum-curvature racing line: lateral offsets d(s) within the track edges
  racingLine(margin = 1.1) {
    if (this._rl) return this._rl;
    const N = this.N;
    const d = new Float64Array(N);
    const px = new Float64Array(N), pz = new Float64Array(N);
    for (let it = 0; it < 1500; it++) {
      const sp = it < 500 ? 40 : it < 1000 ? 20 : 8; // multi-scale: global shape first
      for (let i = 0; i < N; i++) { px[i] = this.x[i] + this.lx[i] * d[i]; pz[i] = this.z[i] + this.lz[i] * d[i]; }
      for (let i = 0; i < N; i++) {
        // pull each point toward the midpoint of neighbours -> reduces curvature
        // bi-Laplacian target (zero 4th difference) -> minimum curvature, not shortest path
        const a = (i - sp + N) % N, b = (i + sp) % N, a2 = (i - 2 * sp + N) % N, b2 = (i + 2 * sp) % N;
        const mx = (4 * (px[a] + px[b]) - px[a2] - px[b2]) / 6, mz = (4 * (pz[a] + pz[b]) - pz[a2] - pz[b2]) / 6;
        const dd = (mx - this.x[i]) * this.lx[i] + (mz - this.z[i]) * this.lz[i];
        const lim = this.hw[i] - margin;
        d[i] = clamp(d[i] + (dd - d[i]) * 0.5, -lim, lim);
      }
    }
    // light smoothing
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) { let s = 0; for (let j = -3; j <= 3; j++) s += d[(i + j + N) % N]; out[i] = s / 7; }
    this._rl = out;
    return out;
  }

  // find nearest centerline segment index near hint (or global)
  _locate(x, z, hint) {
    const N = this.N;
    let best = -1, bestD = 1e30;
    if (hint && hint.i >= 0) {
      for (let j = -6; j <= 6; j++) {
        const i = (hint.i + j + N) % N;
        const dx = x - this.x[i], dz = z - this.z[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      // if hint far off (teleport), fall back
      if (bestD > 60 * 60) best = -1;
      else {
        // walk until local minimum
        let moved = true;
        while (moved) {
          moved = false;
          for (const j of [-1, 1]) {
            const i = (best + j + N) % N;
            const dx = x - this.x[i], dz = z - this.z[i];
            const d = dx * dx + dz * dz;
            if (d < bestD) { bestD = d; best = i; moved = true; }
          }
        }
      }
    }
    if (best < 0) {
      const cx = floor(x / this.cell), cz = floor(z / this.cell);
      for (let r = 1; r < 30 && best < 0; r++) {
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
          const list = this.grid.get((cx + a) + ',' + (cz + b));
          if (!list) continue;
          for (const i of list) {
            const dx = x - this.x[i], dz = z - this.z[i];
            const d = dx * dx + dz * dz;
            // prefer vertically consistent candidates is not needed (no overlaps)
            if (d < bestD) { bestD = d; best = i; }
          }
        }
        if (best >= 0) break;
      }
      if (best < 0) best = 0;
    }
    if (hint) hint.i = best;
    return best;
  }

  // project to (s, d) with linear interpolation between samples
  project(x, z, hint, out) {
    const N = this.N;
    const i0 = this._locate(x, z, hint);
    // choose segment i0->i0+1 or i0-1->i0
    let i = i0;
    const dx = x - this.x[i], dz = z - this.z[i];
    if (dx * this.tx[i] + dz * this.tz[i] < 0) i = (i - 1 + N) % N;
    const j = (i + 1) % N;
    const sx = this.x[j] - this.x[i], sz = this.z[j] - this.z[i];
    const seg2 = sx * sx + sz * sz;
    let t = ((x - this.x[i]) * sx + (z - this.z[i]) * sz) / seg2;
    t = clamp(t, 0, 1);
    const lx = this.lx[i] + (this.lx[j] - this.lx[i]) * t, lz = this.lz[i] + (this.lz[j] - this.lz[i]) * t;
    const ll = sqrt(lx * lx + lz * lz);
    const cx = this.x[i] + sx * t, cz = this.z[i] + sz * t;
    out.i = i; out.t = t;
    out.s = (i + t) * this.ds;
    out.d = ((x - cx) * lx + (z - cz) * lz) / ll;
    return out;
  }

  _lerp(arr, i, t) { const j = (i + 1) % this.N; return arr[i] + (arr[j] - arr[i]) * t; }

  // height & surface at (s,d) given projected index
  _heightAt(i, t, d, s, info) {
    const y0 = this._lerp(this.y, i, t);
    const bank = this._lerp(this.bank, i, t);
    const hw = this._lerp(this.hw, i, t);
    let y = y0 + d * bank;
    const ad = abs(d);
    const side = d >= 0 ? 0 : 1;
    const curbW = side === 0 ? this._lerp(this.curbL, i, t) : this._lerp(this.curbR, i, t);
    let type = SURF.ASPHALT;
    // road micro bumps
    const nf = s / 7;
    const ni = floor(nf), nt = nf - ni;
    const N = this.N;
    const n0 = this.noise[(ni * 7) % N], n1 = this.noise[((ni + 1) * 7) % N];
    const sm = nt * nt * (3 - 2 * nt);
    y += (n0 + (n1 - n0) * sm) * 0.0018; // smooth circuit tarmac: ~2 mm undulation
    if (ad > hw - 0.15 && ad <= hw) type = SURF.LINE;
    if (ad > hw) {
      const e = ad - hw;
      if (curbW > 0.05 && e < curbW) {
        type = SURF.CURB;
        // raised curb profile with rumble ridges
        const prof = smoothstep(0, 0.25, e) * (1 - smoothstep(curbW - 0.2, curbW, e));
        const rip = s * 2.6 - floor(s * 2.6);
        y += prof * (0.022 + 0.012 * (rip < 0.5 ? rip * 2 : 2 - rip * 2));
      } else {
        type = side === 0 ? this.runL[i] : this.runR[i];
        const off = e - curbW;
        if (type === SURF.GRAVEL) y -= 0.05 * smoothstep(0, 1.5, off);
        if (type === SURF.GRASS) {
          y -= 0.03 * smoothstep(0, 1, off);
          // gentle rolling undulation (was a 12 mm saw-tooth: read as a washboard)
          y += 0.005 * Math.sin(s * 1.9 + d * 2.3) + 0.003 * Math.sin(s * 0.7 - d * 1.1);
        }
      }
    }
    if (info) { info.type = type; info.hw = hw; }
    return y;
  }

  isHidden(s) { if (!this.sprint) return false; s -= this.length * floor(s / this.length); return this.hiddenI[min(this.N - 1, floor(s / this.ds))] === 1; }
  // driven length (start line to finish for a sprint, one lap otherwise)
  get raceLength() { return this.sprint ? this.sprint.finishS - this.layout.startS : this.length; }

  // Surface query interface for Car
  query(x, z, hint, out) {
    const p = this.project(x, z, hint, this._p || (this._p = {}));
    const info = this._info || (this._info = {});
    const y = this._heightAt(p.i, p.t, p.d, p.s, info);
    // finite-difference normal (in track-local, then to world)
    const e = 0.08;
    const yd = this._heightAt(p.i, p.t, p.d + e, p.s, null);
    const ys = this._heightAt(p.i, p.t, p.d, p.s + e, null) + (this._lerp(this.y, p.i, p.t + e / this.ds) - this._lerp(this.y, p.i, p.t));
    const gd = (yd - y) / e, gs = (ys - y) / e;
    const i = p.i;
    const tx = this.tx[i], tz = this.tz[i], lx = this.lx[i], lz = this.lz[i];
    // gradient in world xz = gs * t + gd * l
    const gx = gs * tx + gd * lx, gz = gs * tz + gd * lz;
    let nx = -gx, ny = 1, nz = -gz;
    const nl = sqrt(nx * nx + ny * ny + nz * nz);
    out.y = y; out.nx = nx / nl; out.ny = ny / nl; out.nz = nz / nl;
    const sp = SURF_PARAM[info.type];
    out.mu = sp.mu; out.drag = sp.drag; out.type = info.type;
    out.d = p.d; out.s = p.s; out.hw = info.hw;
    return out;
  }

  wallAt(x, z, hint) {
    this._wh = this._wh || { i: -1 }; this._wh.i = hint.i;
    const p = this.project(x, z, this._wh, this._pw || (this._pw = {}));
    const wl = this._lerp(this.wallL, p.i, p.t), wr = this._lerp(this.wallR, p.i, p.t);
    const out = this._wo || (this._wo = {});
    if (p.d > wl) { out.pen = p.d - wl; out.nx = -this.lx[p.i]; out.nz = -this.lz[p.i]; return out; }
    if (p.d < -wr) { out.pen = -wr - p.d; out.nx = this.lx[p.i]; out.nz = this.lz[p.i]; return out; }
    return null;
  }

  // pose on track at s, lateral d: returns {x,y,z,yaw}
  poseAt(s, d = 0) {
    s = s - this.length * floor(s / this.length);
    const f = s / this.ds; const i = floor(f) % this.N; const t = f - floor(f);
    const x = this._lerp(this.x, i, t) + this.lx[i] * d;
    const z = this._lerp(this.z, i, t) + this.lz[i] * d;
    const y = this._heightAt(i, t, d, s, null);
    const tx = this.tx[i], tz = this.tz[i];
    // car yaw: forward +Z local maps to (sin yaw, 0, cos yaw)
    const yaw = atan2(tx, tz);
    return { x, y, z, yaw, i };
  }
}
