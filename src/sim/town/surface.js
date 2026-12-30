// What the wheels stand on and what the body can hit.
import { inside } from './map.js';

// kind: name, friction, rolling drag, height above the street [m], sound type (0 paved, 2 soft, 3 loose)
export const KINDS = [
  ['yard', .66, .03, .10, 3], ['road', 1, 0, 0, 0], ['pave', .97, 0, .15, 0], ['path', .95, 0, .10, 0], ['ballast', .62, .12, -.08, 3], ['grass', .55, .06, .10, 2],
  ['gravel', .64, .03, .10, 3], ['concrete', .95, 0, .10, 0], ['asphalt', .98, 0, .10, 0], ['kerbLow', .97, 0, .03, 0], ['kerbMid', .97, 0, .09, 0], ['deck', .9, 0, 0, 0],
];
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k[0], i]));
const MU = Float32Array.from(KINDS, (k) => k[1]), DRAG = Float32Array.from(KINDS, (k) => k[2]), LIFT = Float32Array.from(KINDS, (k) => k[3]), SOUND = Uint8Array.from(KINDS, (k) => k[4]);
const CELL = .25, HASH = 2;

export class TownSurface {
  constructor(T) {
    this.town = T; this.ground = T.ground;
    const R = T.view, n = this.n = Math.round(2 * R / CELL); this.from = -R; this.kind = new Uint8Array(n * n);
    this.#paint(T); this.rails = T.crossings.map((c) => ({ x: c.x, z: c.z, r: (c.s[1] - c.s[0]) / 2 + 4, lines: c.tracks.map((t) => T.tracks[t.track]) }));
    this.walls = []; this.posts = []; this.#solids(T); this.seal();
    this._o = { nx: 0, nz: 0, pen: 0 }; this._g = { y: 0, gx: 0, gz: 0 };
  }

  // ---- ground height: uniform cubic B-spline over the 4 m grid, so slopes are continuous ----
  terrain(x, z, out = this._g) {
    const { n, step, from, h } = this.ground, u = (x - from) / step, v = (z - from) / step;
    const i = Math.max(1, Math.min(n - 3, Math.floor(u))), j = Math.max(1, Math.min(n - 3, Math.floor(v))), a = Math.max(0, Math.min(1, u - i)), b = Math.max(0, Math.min(1, v - j));
    const a2 = a * a, a3 = a2 * a, b2 = b * b, b3 = b2 * b;
    const x0 = (1 - 3 * a + 3 * a2 - a3) / 6, x1 = (4 - 6 * a2 + 3 * a3) / 6, x2 = (1 + 3 * a + 3 * a2 - 3 * a3) / 6, x3 = a3 / 6, z0 = (1 - 3 * b + 3 * b2 - b3) / 6, z1 = (4 - 6 * b2 + 3 * b3) / 6, z2 = (1 + 3 * b + 3 * b2 - 3 * b3) / 6, z3 = b3 / 6;
    const dx0 = -(1 - 2 * a + a2) / 2, dx1 = (3 * a2 - 4 * a) / 2, dx2 = (1 + 2 * a - 3 * a2) / 2, dx3 = a2 / 2, dz0 = -(1 - 2 * b + b2) / 2, dz1 = (3 * b2 - 4 * b) / 2, dz2 = (1 + 2 * b - 3 * b2) / 2, dz3 = b2 / 2;
    const k = (j - 1) * n + i - 1, l = k + n, m = l + n, o = m + n;
    const r0 = h[k] * x0 + h[k + 1] * x1 + h[k + 2] * x2 + h[k + 3] * x3, r1 = h[l] * x0 + h[l + 1] * x1 + h[l + 2] * x2 + h[l + 3] * x3, r2 = h[m] * x0 + h[m + 1] * x1 + h[m + 2] * x2 + h[m + 3] * x3, r3 = h[o] * x0 + h[o + 1] * x1 + h[o + 2] * x2 + h[o + 3] * x3;
    const s0 = h[k] * dx0 + h[k + 1] * dx1 + h[k + 2] * dx2 + h[k + 3] * dx3, s1 = h[l] * dx0 + h[l + 1] * dx1 + h[l + 2] * dx2 + h[l + 3] * dx3, s2 = h[m] * dx0 + h[m + 1] * dx1 + h[m + 2] * dx2 + h[m + 3] * dx3, s3 = h[o] * dx0 + h[o + 1] * dx1 + h[o + 2] * dx2 + h[o + 3] * dx3;
    out.y = r0 * z0 + r1 * z1 + r2 * z2 + r3 * z3; out.gx = (s0 * z0 + s1 * z1 + s2 * z2 + s3 * z3) / step; out.gz = (r0 * dz0 + r1 * dz1 + r2 * dz2 + r3 * dz3) / step; return out;
  }
  at(x, z) { const n = this.n, i = Math.floor((x - this.from) / CELL), j = Math.floor((z - this.from) / CELL); return i < 0 || j < 0 || i >= n || j >= n ? 0 : this.kind[j * n + i]; }
  // Height of kerbs and yards over the street, ramped over one cell.
  lift(x, z) {
    const n = this.n, u = (x - this.from) / CELL - .5, v = (z - this.from) / CELL - .5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return LIFT[0];
    const k = j * n + i, K = this.kind, a = LIFT[K[k]], b = LIFT[K[k + 1]], c = LIFT[K[k + n]], d = LIFT[K[k + n + 1]]; if (a === b && b === c && c === d) return a;
    const p = u - i, q = v - j; return (a + (b - a) * p) * (1 - q) + (c + (d - c) * p) * q;
  }
  height(x, z) { return this.terrain(x, z).y + this.lift(x, z); }

  query(x, z, hint, out) {
    const g = this.terrain(x, z), k = this.at(x, z), e = .13; let y = g.y, gx = g.gx, gz = g.gz;
    const a = this.lift(x - e, z - e), b = this.lift(x + e, z - e), c = this.lift(x - e, z + e), d = this.lift(x + e, z + e);
    y += (a + b + c + d) / 4; gx += (b + d - a - c) / (4 * e); gz += (c + d - a - b) / (4 * e);
    // Tyres roll over a kerb edge rather than meeting it square.
    const s = Math.hypot(gx, gz); if (s > .42) { gx *= .42 / s; gz *= .42 / s; }
    let bump = 0;
    if (SOUND[k] === 0) bump = .0011 * Math.sin(x * 3.1 + z * 1.7) + .0009 * Math.sin(x * -1.9 + z * 4.3) + .0006 * Math.sin(x * 9.7 - z * 7.1); else bump = .004 * Math.sin(x * 5.3 + z * 3.9) + .003 * Math.sin(z * 8.1 - x * 6.7);
    for (const r of this.rails) if ((x - r.x) ** 2 + (z - r.z) ** 2 < r.r * r.r) for (const l of r.lines) { const q = l.locate(x, z, LOC), f = Math.abs(Math.abs(q.off) - .5335 - .05); if (f < .07) bump -= .011 * (1 - f / .07); }
    y += bump; const l = 1 / Math.hypot(gx, 1, gz);
    out.y = y; out.nx = -gx * l; out.ny = l; out.nz = -gz * l; out.mu = MU[k]; out.drag = DRAG[k]; out.type = SOUND[k] === 0 && (k === KIND.pave || k === KIND.kerbLow || k === KIND.kerbMid) ? 1 : SOUND[k]; out.d = 0; out.s = 0; out.bump = bump; out.kind = k; return out;
  }

  // ---- areas ----
  fill(rings, value, only = -1) {
    const n = this.n, from = this.from, K = this.kind; let z0 = Infinity, z1 = -Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i += 2) { if (r[i] < z0) z0 = r[i]; if (r[i] > z1) z1 = r[i]; }
    const j0 = Math.max(0, Math.ceil((z0 - from) / CELL - .5)), j1 = Math.min(n - 1, Math.floor((z1 - from) / CELL - .5)); if (j1 < j0) return;
    const rows = Array.from({ length: j1 - j0 + 1 }, () => []);
    for (const r of rings) for (let i = 0, m = r.length, k = m - 2; i < m; k = i, i += 2) {
      let ax = r[k], az = r[k + 1], bx = r[i], bz = r[i + 1]; if (az === bz) continue; if (az > bz) [ax, az, bx, bz] = [bx, bz, ax, az];
      const a = Math.max(j0, Math.ceil((az - from) / CELL - .5)), b = Math.min(j1, Math.ceil((bz - from) / CELL - .5) - 1), t = (bx - ax) / (bz - az);
      for (let j = a; j <= b; j++) rows[j - j0].push(ax + ((j + .5) * CELL + from - az) * t);
    }
    rows.forEach((row, y) => {
      row.sort((p, q) => p - q); const base = (y + j0) * n;
      for (let i = 0; i + 1 < row.length; i += 2) { const a = Math.max(0, Math.ceil((row[i] - from) / CELL - .5)), b = Math.min(n - 1, Math.ceil((row[i + 1] - from) / CELL - .5) - 1); if (only < 0) { if (b >= a) K.fill(value, base + a, base + b + 1); } else for (let k = a; k <= b; k++) if (K[base + k] === only) K[base + k] = value; }
    });
  }
  #paint(T) {
    const zone = { wood: 'grass', water: 'grass', grave: 'gravel', field: 'grass', park: 'grass', asphalt: 'asphalt', weeds: 'grass', bare: 'gravel' }, floor = ['gravel', 'concrete', 'asphalt'];
    for (const z of T.zones) for (const s of z.shapes) this.fill(s, KIND[zone[z.kind]]);
    for (const p of T.plots) { this.fill([p.p], KIND[floor[p.floor]]); for (const q of p.paved) this.fill([q], KIND.concrete); }
    for (const s of T.railLand) this.fill(s, KIND.ballast); for (const s of T.paths) this.fill(s, KIND.path); for (const s of T.drive) this.fill(s, KIND.road); for (const s of T.pave) this.fill(s, KIND.pave);
    for (const c of T.crossings) { const e = c.edge, a = e.line.offset(e.left + .4, c.s[0], c.s[1], 1), b = e.line.offset(-e.right - .4, c.s[0], c.s[1], 1), ring = [...a]; for (let i = b.length - 2; i >= 0; i -= 2) ring.push(b[i], b[i + 1]); this.fill([ring], KIND.deck, KIND.road); }
    // Dropped kerbs: 3 cm at the face, rising back to the pavement over a metre.
    for (const l of T.lowered) { const fx = Math.sin(l.yaw), fz = Math.cos(l.yaw), h = l.half + .15; const box = (w) => [[l.x + fx * h + fz * w, l.z + fz * h - fx * w, l.x + fx * h - fz * w, l.z + fz * h + fx * w, l.x - fx * h - fz * w, l.z - fz * h + fx * w, l.x - fx * h + fz * w, l.z - fz * h - fx * w]]; this.fill(box(1.15), KIND.kerbMid, KIND.pave); this.fill(box(.6), KIND.kerbLow, KIND.kerbMid); }
  }

  // ---- obstacles ----
  // A wall is a segment; `solid` walls only push outward along n, thin ones push to whichever side the point is on.
  addWall(ax, az, bx, bz, half, solid = false, tag = '') { const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz); if (l > .02) this.walls.push({ ax, az, tx: dx / l, tz: dz / l, l, nx: dz / l, nz: -dx / l, half, solid, tag }); }
  addRing(r, half, tag) { let a = 0; const n = r.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { if (a > 0) this.addWall(r[j], r[j + 1], r[i], r[i + 1], half, true, tag); else this.addWall(r[i], r[i + 1], r[j], r[j + 1], half, true, tag); this.addPost(r[i], r[i + 1], .02, tag); } }
  addLine(line, half, tag) { const p = line.p; for (let i = 0; i < line.n - 1; i++) this.addWall(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3], half, false, tag); for (let i = 0; i < line.n; i++) this.addPost(p[2 * i], p[2 * i + 1], half, tag); }
  addPost(x, z, r, tag = '') { const p = { x, z, r, tag }; this.posts.push(p); return p; }
  #solids(T) {
    for (const b of T.buildings) if (!b.open && !b.bridge) this.addRing(b.p, 0, 'building');
    for (const f of T.fences) this.addLine(f.line, f.kind === 'hedge' ? .22 : .06, f.kind); for (const f of T.sides) this.addLine(f.line, .05, 'side');
    for (const g of T.guard) this.addLine(g, .04, 'guard'); for (const h of T.hedges) this.addLine(h, .24, 'hedge'); for (const f of T.railFence) this.addLine(f, .03, 'rail');
    for (const p of T.platforms) this.addRing(p, 0, 'platform'); for (const s of T.footbridge.stairs) this.addRing(s, .05, 'stairs');
    for (const p of T.poles) this.addPost(p.x, p.z, .17, 'pole'); for (const p of T.lamps) this.addPost(p.x, p.z, .09, 'lamp'); for (const p of T.signs) this.addPost(p.x, p.z, .035, 'sign'); for (const p of T.avenue) this.addPost(p.x, p.z, .13, 'tree');
    for (const p of T.trees) this.addPost(p.x, p.z, .09, 'tree'); for (const p of T.wood) this.addPost(p.x, p.z, p.deep ? .2 : .14, 'tree'); for (const p of T.heads) this.addPost(p.x, p.z, .13, 'signal'); for (const p of T.walkers) this.addPost(p.x, p.z, .06, 'signal'); for (const p of T.busStops) this.addPost(p.x, p.z, .16, 'bus');
  }
  // Index walls and posts by 2 m cells. Call again after adding any.
  seal() {
    const N = this.hn = Math.ceil(2 * this.town.view / HASH), put = (items, cells) => {
      const count = new Uint32Array(N * N + 1), hit = []; items.forEach((it, i) => cells(it, (c) => { hit.push(c, i); count[c + 1]++; }));
      for (let i = 0; i < N * N; i++) count[i + 1] += count[i]; const at = count.slice(), list = new Uint32Array(hit.length / 2); for (let i = 0; i < hit.length; i += 2) list[at[hit[i]]++] = hit[i + 1]; return { start: count, list };
    }, clamp = (v) => Math.max(0, Math.min(N - 1, v)), from = this.from;
    this.wallIndex = put(this.walls, (w, add) => {
      const pad = w.solid ? .6 : w.half, bx = w.ax + w.tx * w.l, bz = w.az + w.tz * w.l, i0 = clamp(Math.floor((Math.min(w.ax, bx) - pad - from) / HASH)), i1 = clamp(Math.floor((Math.max(w.ax, bx) + pad - from) / HASH)), j0 = clamp(Math.floor((Math.min(w.az, bz) - pad - from) / HASH)), j1 = clamp(Math.floor((Math.max(w.az, bz) + pad - from) / HASH));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const cx = (i + .5) * HASH + from - w.ax, cz = (j + .5) * HASH + from - w.az, off = Math.abs(cx * w.nx + cz * w.nz); if (off < HASH * .75 + pad) add(j * N + i); }
    });
    this.postIndex = put(this.posts, (p, add) => add(clamp(Math.floor((p.z - from) / HASH)) * N + clamp(Math.floor((p.x - from) / HASH))));
  }
  wallAt(x, z) {
    const N = this.hn, i = Math.floor((x - this.from) / HASH), j = Math.floor((z - this.from) / HASH); if (i < 0 || j < 0 || i >= N || j >= N) return null;
    const { start, list } = this.wallIndex, c = j * N + i; let best = null, pen = Infinity, nx = 0, nz = 0;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const w = this.walls[list[k]]; if (w.off) continue; const dx = x - w.ax, dz = z - w.az, u = dx * w.tx + dz * w.tz; if (u < 0 || u > w.l) continue; const d = dx * w.nx + dz * w.nz;
      if (w.solid) { if (d > w.half || d < -.6) continue; const p = w.half - d; if (p < pen) { pen = p; nx = w.nx; nz = w.nz; best = w; } } else { const p = w.half - Math.abs(d); if (p > 0 && p < pen) { pen = p; const s = d < 0 ? -1 : 1; nx = w.nx * s; nz = w.nz * s; best = w; } }
    }
    if (!best) return null; const o = this._o; o.nx = nx; o.nz = nz; o.pen = pen; o.wall = best; return o;
  }
  postsNear(x, z, r, out = []) {
    out.length = 0; const N = this.hn, f = (v) => Math.max(0, Math.min(N - 1, Math.floor((v - this.from) / HASH))), { start, list } = this.postIndex;
    for (let j = f(z - r); j <= f(z + r); j++) for (let i = f(x - r); i <= f(x + r); i++) for (let c = j * N + i, k = start[c]; k < start[c + 1]; k++) out.push(this.posts[list[k]]); return out;
  }
  // Free width on either side of a point, looking across the direction (tx, tz): out.hi to the left, out.lo (negative) to the right.
  gap(x, z, tx, tz, reach, out) {
    const N = this.hn, f = (v) => Math.max(0, Math.min(N - 1, Math.floor((v - this.from) / HASH))), lx = tz, lz = -tx, r = Math.max(1, reach); let hi = reach, lo = -reach; const { start, list } = this.wallIndex;
    for (let j = f(z - Math.abs(lz) * r); j <= f(z + Math.abs(lz) * r); j++) for (let i = f(x - Math.abs(lx) * r); i <= f(x + Math.abs(lx) * r); i++) for (let c = j * N + i, k = start[c]; k < start[c + 1]; k++) { const w = this.walls[list[k]], q = w.nx * lx + w.nz * lz; if (w.off || Math.abs(q) < .05) continue; const v = ((w.ax - x) * w.nx + (w.az - z) * w.nz) / q, u = (x + lx * v - w.ax) * w.tx + (z + lz * v - w.az) * w.tz, h = w.half / Math.abs(q); if (u < 0 || u > w.l) continue; if (v > 0) hi = Math.min(hi, v - h); else lo = Math.max(lo, v + h); }
    for (const p of this.postsNear(x, z, reach + .3, GAP)) { if (p.off) continue; const dx = p.x - x, dz = p.z - z; if (Math.abs(dx * tx + dz * tz) > .5 + p.r) continue; const v = dx * lx + dz * lz; if (v > 0) hi = Math.min(hi, v - p.r); else lo = Math.max(lo, v + p.r); }
    out.hi = hi; out.lo = lo; return out;
  }
  // First wall crossed by a ray on the plan. Returns the distance, or `max`.
  ray(x, z, dx, dz, max) {
    const N = this.hn, from = this.from, { start, list } = this.wallIndex; let best = max;
    for (let t = 0; t <= max + HASH; t += HASH * .5) {
      if (t > best + HASH) break; const i = Math.floor((x + dx * t - from) / HASH), j = Math.floor((z + dz * t - from) / HASH); if (i < 0 || j < 0 || i >= N || j >= N) break;
      for (let c = j * N + i, k = start[c]; k < start[c + 1]; k++) { const w = this.walls[list[k]]; if (!w.solid) continue; const q = dx * w.nx + dz * w.nz; if (q > -1e-6) continue; const s = ((w.ax - x) * w.nx + (w.az - z) * w.nz) / q; if (s < 0 || s >= best) continue; const u = (x + dx * s - w.ax) * w.tx + (z + dz * s - w.az) * w.tz; if (u >= 0 && u <= w.l) best = s; }
    }
    return best;
  }
}
const LOC = {}, GAP = [];
export { inside };
