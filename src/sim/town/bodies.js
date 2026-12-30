// Everything that moves or has been left on the road, seen from above: a box with a heading and a speed.
// Drivers and walkers look each other up here, so that nobody needs to know what kind of thing is in the way.
const CELL = 12;

export class Bodies {
  constructor() { this.map = new Map(); this.all = []; }
  clear() { for (const l of this.map.values()) l.length = 0; this.all.length = 0; }
  // b: x, z, fx, fz (unit heading), hl, hw (half length and width), vx, vz, kind, who
  add(b) { this.all.push(b); const k = Math.floor(b.x / CELL) * 8192 + Math.floor(b.z / CELL); let l = this.map.get(k); if (!l) this.map.set(k, l = []); l.push(b); return b; }
  near(x, z, r, out = []) {
    out.length = 0; const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL), r2 = r * r;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = this.map.get(i * 8192 + j); if (l) for (const b of l) if ((b.x - x) ** 2 + (b.z - z) ** 2 < r2) out.push(b); } return out;
  }
}

// Overlap of two boxes on the ground. Returns the least separation along a common axis, or null.
// The normal points from a to b; (x, z) is the point of contact.
const AX = new Float64Array(8), HIT = { nx: 0, nz: 0, pen: 0, x: 0, z: 0 };
const reach = (b, nx, nz) => b.hl * Math.abs(b.fx * nx + b.fz * nz) + b.hw * Math.abs(b.fz * nx - b.fx * nz);
export function overlap(a, b, pad = 0) {
  const dx = b.x - a.x, dz = b.z - a.z; AX[0] = a.fx; AX[1] = a.fz; AX[2] = a.fz; AX[3] = -a.fx; AX[4] = b.fx; AX[5] = b.fz; AX[6] = b.fz; AX[7] = -b.fx; let best = Infinity, nx = 0, nz = 0, own = 0;
  for (let q = 0; q < 4; q++) { const x = AX[2 * q], z = AX[2 * q + 1], d = dx * x + dz * z, o = reach(a, x, z) + reach(b, x, z) + pad - Math.abs(d); if (o <= 0) return null; if (o < best) { best = o; const s = d >= 0 ? 1 : -1; nx = x * s; nz = z * s; own = q < 2 ? 0 : 1; } }
  // Deepest corner of the other box along the normal.
  const c = own ? a : b, s = own ? 1 : -1; let m = -Infinity, px = 0, pz = 0, k = 0;
  for (const f of [1, -1]) for (const l of [1, -1]) { const x = c.x + c.fx * c.hl * f + c.fz * c.hw * l, z = c.z + c.fz * c.hl * f - c.fx * c.hw * l, v = (x * nx + z * nz) * s; if (v > m + .02) { m = v; px = x; pz = z; k = 1; } else if (v > m - .02) { px += x; pz += z; k++; } }
  HIT.nx = nx; HIT.nz = nz; HIT.pen = best; HIT.x = px / k; HIT.z = pz / k; return HIT;
}
