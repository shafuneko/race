// Real-city ground for free driving (PLATEAU buildings + GSI terrain, baked into 1 km chunks).
// Implements the same surface interface the car uses on a circuit: query() for height/normal/grip and wallAt()
// for solid obstacles (building footprints and the edge of the baked area). Chunks are added/removed as the car
// moves; everything here is plain data so it runs in node tests too.

export const CHUNK = 1000;
const HG = 126, HS = 8;           // height grid per chunk: 126 x 126 samples, 8 m apart (edges shared)
const CELL = 16;                  // collision hash cell (m)
const ckey = (cx, cz) => (cx + 512) * 1024 + (cz + 512);
const hkey = (ix, iz) => (ix + 8192) * 16384 + (iz + 8192);

// --- assemble one chunk from its served parts ---
//   m: RGBA pixels of m_X_Z.png (R road, G water, B park; NR x NR, 2 m), h: RGBA pixels of h_X_Z.png (GSI-style
//   24-bit height in cm, 126 x 126, 8 m), b: buildings JSON (dm ints; loop vertices delta-coded)
export function decodeChunk({ cx, cz, m, NR, h: hp, b }) {
  const n = NR * NR, mask = new Uint8Array(n), water = new Uint8Array(n), park = new Uint8Array(n);
  for (let k = 0; k < n; k++) { mask[k] = m[k * 4]; water[k] = m[k * 4 + 1]; park[k] = m[k * 4 + 2]; }
  const h = new Float32Array(HG * HG);
  for (let k = 0; k < HG * HG; k++) { let v = hp[k * 4] * 65536 + hp[k * 4 + 1] * 256 + hp[k * 4 + 2]; if (v >= 8388608) v -= 16777216; h[k] = v * 0.01; }
  const ox = cx * CHUNK, oz = cz * CHUNK, blds = [];
  let li = 0, vi = 0, ti = 0;
  for (let i = 0; i < b.base.length; i++) {
    const loops = [];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let l = 0; l < b.nl[i]; l++) {
      const cnt = b.lv[li++], L = new Float32Array(cnt * 2);
      let ax = 0, az = 0;
      for (let k = 0; k < cnt; k++) {
        const dx = b.v[(vi + k) * 2], dz = b.v[(vi + k) * 2 + 1];
        ax = k ? ax + dx : dx; az = k ? az + dz : dz;
        const x = ox + ax * 0.1, z = oz + az * 0.1;
        L[k * 2] = x; L[k * 2 + 1] = z;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      vi += cnt; loops.push(L);
    }
    const tri = Uint16Array.from(b.t.slice(ti, ti + b.nt[i] * 3)); ti += b.nt[i] * 3;
    blds.push({ loops, tri, base: b.base[i] * 0.1, top: b.top[i] * 0.1, x0, x1, z0, z1 });
  }
  return { cx, cz, ox, oz, NR, h, mask, water, park, blds };
}

export class CityGround {
  constructor(index) {
    this.index = index;                       // { ch, chunks: [[cx, cz, nb, bytes]], map }
    this.exists = new Set(index.chunks.map(([cx, cz]) => ckey(cx, cz)));
    this.chunks = new Map();                  // key -> decoded chunk
    this.hash = new Map();                    // collision cell -> buildings
    this._lastY = 0;
    // circuit-compatible stubs (world / camera / HUD expect a track)
    this.layout = { id: 'city', name: 'TOKYO', jp: '東京都心', spawnS: 0, quickS: 0, quickV: 0, startS: 0, sectors: [] };
    this.N = 1; this.ds = 1; this.length = 100; this.hw = [1e9];
    this.spawn = { x: 0, z: 0, yaw: 0 };
  }
  hasData(cx, cz) { return this.exists.has(ckey(cx, cz)); }
  loaded(cx, cz) { return this.chunks.has(ckey(cx, cz)); }
  add(c) {
    const k = ckey(c.cx, c.cz);
    if (this.chunks.has(k)) return;
    this.chunks.set(k, c);
    for (const b of c.blds) {
      if (b.top - b.base < 0.8) continue;
      for (let ix = Math.floor(b.x0 / CELL); ix <= Math.floor(b.x1 / CELL); ix++)
        for (let iz = Math.floor(b.z0 / CELL); iz <= Math.floor(b.z1 / CELL); iz++) {
          const hk = hkey(ix, iz); let a = this.hash.get(hk); if (!a) this.hash.set(hk, a = []); a.push(b);
        }
    }
  }
  remove(cx, cz) {
    const k = ckey(cx, cz), c = this.chunks.get(k);
    if (!c) return;
    this.chunks.delete(k);
    const dead = new Set(c.blds);
    for (const b of c.blds) for (let ix = Math.floor(b.x0 / CELL); ix <= Math.floor(b.x1 / CELL); ix++)
      for (let iz = Math.floor(b.z0 / CELL); iz <= Math.floor(b.z1 / CELL); iz++) {
        const hk = hkey(ix, iz), a = this.hash.get(hk); if (!a) continue;
        const r = a.filter((q) => !dead.has(q)); if (r.length) this.hash.set(hk, r); else this.hash.delete(hk);
      }
  }
  // terrain height + gradient (bilinear on the 8 m grid)
  height(x, z, g) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), c = this.chunks.get(ckey(cx, cz));
    if (!c) { if (g) { g[0] = 0; g[1] = 0; } return this._lastY; }
    let fx = (x - c.ox) / HS, fz = (z - c.oz) / HS;
    let i = Math.floor(fx), j = Math.floor(fz); if (i > HG - 2) i = HG - 2; if (j > HG - 2) j = HG - 2;
    const a = fx - i, b = fz - j, H = c.h, k = j * HG + i;
    const h00 = H[k], h10 = H[k + 1], h01 = H[k + HG], h11 = H[k + HG + 1];
    if (g) { g[0] = ((h10 - h00) * (1 - b) + (h11 - h01) * b) / HS; g[1] = ((h01 - h00) * (1 - a) + (h11 - h10) * a) / HS; }
    return (this._lastY = h00 * (1 - a) * (1 - b) + h10 * a * (1 - b) + h01 * (1 - a) * b + h11 * a * b);
  }
  // signed distance (m, + inside) to the edge of a mask layer, bilinear on the 2 m texels (128 + d*40 encoding)
  _sd(arr, x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), c = this.chunks.get(ckey(cx, cz));
    if (!c) return -3.2;
    const A = c[arr], NR = c.NR, R = CHUNK / NR;
    let fx = (x - c.ox) / R - 0.5, fz = (z - c.oz) / R - 0.5;
    if (fx < 0) fx = 0; if (fz < 0) fz = 0; if (fx > NR - 1.001) fx = NR - 1.001; if (fz > NR - 1.001) fz = NR - 1.001;
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, k = j * NR + i;
    const v = A[k] * (1 - a) * (1 - b) + A[k + 1] * a * (1 - b) + A[k + NR] * (1 - a) * b + A[k + NR + 1] * a * b;
    return (v - 128) / 40;
  }
  // 0..1 "how much road / water" (0.5 at the edge, 1 from half a metre inside)
  road(x, z) { const d = this._sd('mask', x, z); return d < -0.5 ? 0 : d > 0.5 ? 1 : d + 0.5; }
  water(x, z) { const d = this._sd('water', x, z); return d < -0.5 ? 0 : d > 0.5 ? 1 : d + 0.5; }
  query(x, z, hint, out) {
    const g = this._g || (this._g = [0, 0]);
    const y = this.height(x, z, g);
    const nx = -g[0], nz = -g[1], nl = Math.sqrt(nx * nx + 1 + nz * nz);
    out.y = y; out.nx = nx / nl; out.ny = 1 / nl; out.nz = nz / nl;
    out.mu = 1.0; out.drag = 0; out.type = 0;
    out.d = 0; out.s = 0; out.hw = 1e9;
    return out;
  }
  // inside a building footprint (or past the edge of the data) -> push-out depth and outward normal
  wallAt(x, z) {
    const out = this._wo || (this._wo = {});
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    if (!this.exists.has(ckey(cx, cz))) {
      const lx = x - cx * CHUNK, lz = z - cz * CHUNK;
      let best = 1e9;
      if (this.hasData(cx - 1, cz) && lx < best) { best = lx; out.nx = -1; out.nz = 0; }
      if (this.hasData(cx + 1, cz) && CHUNK - lx < best) { best = CHUNK - lx; out.nx = 1; out.nz = 0; }
      if (this.hasData(cx, cz - 1) && lz < best) { best = lz; out.nx = 0; out.nz = -1; }
      if (this.hasData(cx, cz + 1) && CHUNK - lz < best) { best = CHUNK - lz; out.nx = 0; out.nz = 1; }
      if (best > 50) return null;
      out.pen = best + 0.01; return out;
    }
    // sea, rivers and moats: a quay wall along the water's edge
    const dw = this._sd('water', x, z);
    if (dw > 0) {
      const e = 1, gx = this._sd('water', x + e, z) - this._sd('water', x - e, z), gz = this._sd('water', x, z + e) - this._sd('water', x, z - e), gl = Math.hypot(gx, gz);
      if (gl > 1e-3) { out.nx = -gx / gl; out.nz = -gz / gl; out.pen = Math.min(dw + 0.01, 0.6); return out; }
    }
    const b = this._bldAt(x, z, null);
    if (!b) return null;
    // push out through the nearest edge that leads outside - not through a party wall into the next building
    // (dense blocks are rows of footprints sharing edges; pushing into a neighbour would ping-pong)
    let best = 1e18, bx = 0, bz = 0, any = 1e18, ax = 0, az = 0;
    for (const L of b.loops) {
      const n = L.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = L[i * 2], zi = L[i * 2 + 1], xj = L[j * 2], zj = L[j * 2 + 1];
        const ex = xi - xj, ez = zi - zj, el = ex * ex + ez * ez;
        let t = el > 1e-9 ? ((x - xj) * ex + (z - zj) * ez) / el : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = xj + ex * t, qz = zj + ez * t, d = (qx - x) * (qx - x) + (qz - z) * (qz - z);
        if (d < any) { any = d; ax = qx; az = qz; }
        if (d >= best || d < 1e-10) continue;
        const dl = Math.sqrt(d), px = qx + (qx - x) / dl * 0.4, pz = qz + (qz - z) / dl * 0.4;
        if (this._bldAt(px, pz, b)) continue;
        best = d; bx = qx; bz = qz;
      }
    }
    if (best > 1e17) { best = any; bx = ax; bz = az; }
    const d = Math.sqrt(best);
    if (d < 1e-4) return null;
    out.pen = Math.min(d, 0.6); out.nx = (bx - x) / d; out.nz = (bz - z) / d;
    return out;
  }
  // the building whose footprint contains (x, z) (skipping one), or null
  _bldAt(x, z, skip) {
    const a = this.hash.get(hkey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return null;
    for (const b of a) {
      if (b === skip || x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      let inside = false;
      for (const L of b.loops) {
        const n = L.length / 2;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = L[i * 2], zi = L[i * 2 + 1], xj = L[j * 2], zj = L[j * 2 + 1];
          if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
        }
      }
      if (inside) return b;
    }
    return null;
  }
  // circuit stubs
  project(x, z, hint, out) { out.s = 0; out.d = 0; out.i = 0; out.t = 0; return out; }
  poseAt() { const s = this.spawn; return { x: s.x, y: this.height(s.x, s.z), z: s.z, yaw: s.yaw, i: 0 }; }
  racingLine() { return [0]; }
  // a road point near (x, z), preferring wider roads (a main street over a back lane), facing along the road
  findRoad(x, z, r = 120) {
    const cand = [];
    for (let rr = 0; rr <= r && cand.length < 60; rr += 4) {
      const m = Math.max(1, Math.round(rr * 1.6));
      for (let k = 0; k < m; k++) {
        const a = k / m * Math.PI * 2, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        if (this.road(px, pz) > 0.7 && this.water(px, pz) < 0.1 && !this.wallAt(px, pz)) cand.push([px, pz, rr]);
      }
    }
    let best = null, bs = 1e18;
    for (const [px, pz, rr] of cand) {
      const f = this._roadFrame(px, pz);
      const sc = rr - 7 * Math.min(f.w, 18) - 0.15 * Math.min(f.run, 150);
      if (sc < bs) { bs = sc; best = f; }
    }
    if (!best) return null;
    // keep left (Japan): ~a quarter of the width left of the centre of the cross-section
    const lx = Math.cos(best.yaw), lz = -Math.sin(best.yaw), off = Math.min(2.2, best.w / 4);
    return { x: best.cx + lx * off, z: best.cz + lz * off, yaw: best.yaw };
  }
  _roadFrame(px, pz) {
    let yaw = 0, run = -1;
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
      let l = 0; while (l < 150 && this.road(px + sx * l, pz + sz * l) > 0.5) l += 2;
      if (l > run) { run = l; yaw = a; }
    }
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    let wl = 0, wr = 0; while (wl < 20 && this.road(px + lx * wl, pz + lz * wl) > 0.5) wl += 0.5; while (wr < 20 && this.road(px - lx * wr, pz - lz * wr) > 0.5) wr += 0.5;
    const mid = (wl - wr) / 2;
    return { cx: px + lx * mid, cz: pz + lz * mid, yaw, w: wl + wr, run };
  }
}
