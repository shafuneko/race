// A surveyed footprint -> upright rectangular volumes that a carpenter could have built.
import { ringArea } from '../../sim/town/map.js';

// The heading of the walls: edge directions modulo a quarter turn, weighted by length.
export function wallAxis(p) {
  let c = 0, s = 0; for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) { const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], l = Math.hypot(dx, dz); if (l < .3) continue; const a = 4 * Math.atan2(dz, dx); c += l * Math.cos(a); s += l * Math.sin(a); }
  return Math.atan2(s, c) / 4;
}

// Returns { frame, rects, skew }. Rectangles are [u0, u1, v0, v1] in the frame, largest first, and do not overlap.
export function masses(p, most = 5) {
  const a = wallAxis(p), c = Math.cos(a), s = Math.sin(a); let ox = 0, oz = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { ox += p[2 * i] / n; oz += p[2 * i + 1] / n; }
  const frame = { ox, oz, c, s }, u = [], v = []; for (let i = 0; i < n; i++) { const x = p[2 * i] - ox, z = p[2 * i + 1] - oz; u.push(x * c + z * s); v.push(z * c - x * s); }
  // Square up edges that are nearly straight; note how much had to move.
  let skew = 0, total = 0; const U = [...u], V = [...v];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, du = u[j] - u[i], dv = v[j] - v[i], l = Math.hypot(du, dv); total += l; const off = Math.min(Math.abs(du), Math.abs(dv)); if (l > .4 && off / l > .16) skew += l; }
  const merge = (list) => { const o = [...list].sort((x, y) => x - y), g = []; for (const x of o) { const k = g[g.length - 1]; if (k && x - k.x < .42) { k.sum += x; k.n++; k.x = k.sum / k.n; } else g.push({ x, sum: x, n: 1 }); } return g.map((k) => k.x); };
  const gu = merge(U), gv = merge(V); if (gu.length < 2 || gv.length < 2) return { frame, rects: [], skew: 1 };
  const nu = gu.length - 1, nv = gv.length - 1, open = new Uint8Array(nu * nv), hit = (x, y) => { let k = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((v[i] > y) !== (v[j] > y) && x < (u[j] - u[i]) * (y - v[i]) / (v[j] - v[i]) + u[i]) k = !k; return k; };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { let k = 0; for (const f of [.2, .5, .8]) for (const g of [.2, .5, .8]) if (hit(gu[i] + (gu[i + 1] - gu[i]) * f, gv[j] + (gv[j + 1] - gv[j]) * g)) k++; open[j * nu + i] = k > 4 ? 1 : 0; }
  const rects = []; let covered = 0;
  while (rects.length < most) {
    let best = null, size = 1.6; for (let j0 = 0; j0 < nv; j0++) for (let i0 = 0; i0 < nu; i0++) { if (!open[j0 * nu + i0]) continue; let wide = nu; for (let j1 = j0; j1 < nv; j1++) { let i1 = i0; while (i1 < wide && open[j1 * nu + i1]) i1++; wide = i1; if (wide <= i0) break; const w = gu[wide] - gu[i0], h = gv[j1 + 1] - gv[j0], q = w * h; if (q > size && Math.min(w, h) > .8) { size = q; best = [i0, wide, j0, j1 + 1]; } } }
    if (!best) break; for (let j = best[2]; j < best[3]; j++) for (let i = best[0]; i < best[1]; i++) open[j * nu + i] = 0; rects.push([gu[best[0]], gu[best[1]], gv[best[2]], gv[best[3]]]); covered += size;
  }
  const area = Math.abs(ringArea(p)); return { frame, rects, skew: Math.max(skew / total, Math.abs(1 - covered / area)) };
}

// Parts of each wall that stand free: [[from, to, bottom]] along the side, `bottom` = height of the lower volume in front.
// Sides run left to right as seen from outside: 0 at u0, 1 at v1, 2 at u1, 3 at v0.
export function freeWalls(rects, heights, k, side) {
  const [u0, u1, v0, v1] = rects[k], flat = side % 2 === 1, a0 = flat ? u0 : v0, a1 = flat ? u1 : v1, at = [u0, v1, u1, v0][side], out = side === 1 || side === 2 ? 1 : -1; let parts = [[a0, a1, 0]];
  rects.forEach((r, i) => {
    if (i === k) return; const b0 = flat ? r[0] : r[2], b1 = flat ? r[1] : r[3], lo = flat ? r[2] : r[0], hi = flat ? r[3] : r[1]; if (at + out * .05 < lo || at + out * .05 > hi) return;
    const next = []; for (const [p, q, y] of parts) { const s = Math.max(p, b0), t = Math.min(q, b1); if (t - s < .05) { next.push([p, q, y]); continue; } if (s - p > .05) next.push([p, s, y]); if (heights[i] < heights[k] - .3) next.push([s, t, Math.max(y, heights[i])]); if (q - t > .05) next.push([t, q, y]); } parts = next;
  });
  // Measured from the left end as seen from outside.
  const turn = side === 2 || side === 3; return parts.map(([p, q, y]) => turn ? [a1 - q, a1 - p, y] : [p - a0, q - a0, y]);
}
