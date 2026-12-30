// What stands around the houses: block walls, fences, gate pillars, carports, parking lines.
import { Face, shade } from './kit.js';
import { seeded } from '../../sim/town/map.js';
import { bars, mesh } from './parts.js';
import { hedge } from './plants.js';

const COAT = [0xe5dcc9, 0xd8ccb6, 0xcfcabd, 0xe9e4da, 0xb9ab97, 0xc9b79f, 0xa79c8d], METAL = [0x4a4038, 0xa9adae, 0x2f3133, 0xe2e1da, 0x6d5a49], BLOCKS = [0xffffff, 0xf2ece0, 0xdad6cd, 0xc9c2b4];

// A wall of thickness t from h0 to h1 above the yard, following the ground along a line.
export function wallRun(kit, V, line, h0, h1, t, near, cap = 0) {
  const p = line.p, n = line.n, y = (x, z) => V.terrain(x, z).y + .1; let along = 0; const c = kit.layer, paint = kit.c;
  for (let i = 0; i + 1 < n; i++) {
    const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3], l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l, m = Math.max(1, Math.ceil(l / (near ? 3 : 7))), e = i > 0 ? t / 2 : 0, f = i + 2 < n ? t / 2 : 0;
    for (let k = 0; k < m; k++) {
      const s0 = k ? l * k / m : -e, s1 = k + 1 < m ? l * (k + 1) / m : l + f, X = (s, o) => [ax + tx * s + tz * o, az + tz * s - tx * o], P = (s, o, h, g) => { const q = X(s, o); return [q[0], g + h, q[1]]; }, g0 = y(...X(s0, 0)), g1 = y(...X(s1, 0)), o = t / 2, u0 = along + s0, u1 = along + s1, low = h0 > .01 ? h0 : -.25;
      const uv = [u0, low, u1, low, u1, h1, u0, h1]; kit.ground = Math.min(g0, g1); kit.quad(P(s0, -o, low, g0), P(s1, -o, low, g1), P(s1, -o, h1, g1), P(s0, -o, h1, g0), uv); kit.quad(P(s1, o, low, g1), P(s0, o, low, g0), P(s0, o, h1, g0), P(s1, o, h1, g1), [-u1, low, -u0, low, -u0, h1, -u1, h1]); kit.quad(P(s0, -o, h1, g0), P(s1, -o, h1, g1), P(s1, o, h1, g1), P(s0, o, h1, g0), [u0, 0, u1, 0, u1, t, u0, t]);
      if (cap && near) { const w = o + .02, q = kit.c; void q; const ca = [P(s0, -w, h1, g0), P(s1, -w, h1, g1), P(s1, w, h1, g1), P(s0, w, h1, g0)].map((v) => v), up = ca.map((v) => [v[0], v[1] + cap, v[2]]); kit.quad(up[0], up[1], up[2], up[3]); kit.quad(ca[0], ca[1], up[1], up[0]); kit.quad(ca[2], ca[3], up[3], up[2]); }
      if (k === 0 && i === 0) kit.quad(P(s0, o, low, g0), P(s0, -o, low, g0), P(s0, -o, h1, g0), P(s0, o, h1, g0)); if (k === m - 1 && i + 2 === n) kit.quad(P(s1, -o, low, g1), P(s1, o, low, g1), P(s1, o, h1, g1), P(s1, -o, h1, g1));
    }
    along += l;
  }
  kit.layer = c; kit.c = paint;
}

// Posts, rails and a light infill on top of a low wall.
export function railRun(kit, V, line, h0, h1, colour, near, type, seed) {
  const p = line.p, y = (x, z) => V.terrain(x, z).y + .1;
  for (let i = 0; i + 1 < line.n; i++) {
    const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3], l = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(l / 2)); let last = null;
    for (let k = 0; k <= m; k++) {
      const x = ax + (bx - ax) * k / m, z = az + (bz - az) * k / m, g = y(x, z); if (near) { kit.ground = g; kit.use('smooth', colour, .5, seed); kit.rod([x, g + h0 - .03, z], [x, g + h1 + .02, z], .02, .02, 5, false); }
      if (last) { const f = new Face(kit, [last[0], last[1]], [x, z], last[2]), d = g - last[2], w = f.w, K = kit.wire || kit; K.ground = g; K.use('smooth', colour, type === 'mesh' ? .09 : .2, seed, type === 'mesh' ? 5 : 3); K.pane = type === 'mesh' ? 55 : 100; const a = f.at(0, h0 + .04, 0), b = f.at(w, h0 + .04 + d, 0), c = f.at(w, h1 + d, 0), e = f.at(0, h1, 0); K.quad(a, b, c, e, [0, 0, w, 0, w, h1 - h0, 0, h1 - h0]); K.pane = 0; if (near) { kit.use('smooth', colour, .5, seed); for (const h of type === 'mesh' ? [h1] : [h0 + .05, h1]) kit.beam([last[0], last[2] + h, last[1]], [x, g + h, z], .03, .035, false); } }
      last = [x, z, g];
    }
  }
}

export function fence(kit, V, f, near) {
  const rnd = seeded(f.seed * 131 + 7), pick = (l) => l[Math.floor(rnd() * l.length)], metal = pick(METAL);
  if (f.kind === 'hedge') { hedge(kit, V, f.line, 1.15 + rnd() * .5, near, f.seed); if (rnd() < .6) { kit.use('block', pick(BLOCKS), 1, f.seed); wallRun(kit, V, f.line, 0, .2 + .2 * Math.floor(rnd() * 2), .12, near); } return; }
  if (f.kind === 'mesh') { kit.use('cement', 0xe2dfd6, 1, f.seed); wallRun(kit, V, f.line, 0, .12, .12, near); railRun(kit, V, f.line, .12, 1.15 + rnd() * .5, pick([0x5e7a5a, 0xe4e4df, 0x6e6258, 0xa9adae]), near, 'mesh', f.seed); return; }
  const plain = rnd() < .56, finish = plain ? ['block', pick(BLOCKS)] : [pick(['stucco', 'stucco', 'plaster', 'tile45', 'ribblock']), pick(COAT)];
  if (f.kind === 'low') { const h = .2 * (2 + Math.floor(rnd() * 2)) + .02; kit.use(finish[0], finish[1], 1.6, f.seed); wallRun(kit, V, f.line, 0, h, .12, near, plain ? 0 : .04); railRun(kit, V, f.line, h, h + .62 + rnd() * .2, metal, near, rnd() < .3 ? 'mesh' : 'bars', f.seed); return; }
  const h = .2 * (5 + Math.floor(rnd() * 3)); kit.use(finish[0], finish[1], 2, f.seed); wallRun(kit, V, f.line, 0, h, .13, near, .05); void shade;
}
// Between neighbours: a couple of courses of block and a plain fence.
export function side(kit, V, f, near) { const rnd = seeded(f.seed * 17 + 3), h = .2 * (1 + Math.floor(rnd() * 3)); kit.use('block', BLOCKS[Math.floor(rnd() * 4)], 1.6, f.seed); wallRun(kit, V, f.line, 0, h, .1, near); if (rnd() < .72) railRun(kit, V, f.line, h, h + .65 + rnd() * .3, METAL[Math.floor(rnd() * METAL.length)], near, rnd() < .55 ? 'mesh' : 'bars', f.seed); }

// A pillar beside the path to the door: name plate, letter slot, intercom.
export function gate(kit, V, g, near) {
  const rnd = seeded(g.seed * 97 + 12), y = V.terrain(g.x, g.z).y + .1, f = Face.toward(kit, g.x, y, g.z, g.yaw), { modern, w, u } = g, h = modern ? 1.45 : 1.55; kit.ground = y; kit.use(modern ? ['stucco', 'tile45', 'stone', 'plaster'][Math.floor(rnd() * 4)] : 'ribblock', COAT[Math.floor(rnd() * COAT.length)], 1, g.seed);
  f.box(u - w / 2, u + w / 2, -.2, h, -.3, -.12); kit.quad(f.at(u + w / 2, -.2, -.3), f.at(u - w / 2, -.2, -.3), f.at(u - w / 2, h, -.3), f.at(u + w / 2, h, -.3)); if (!near) return;
  kit.use('smooth', 0x2c2d2f, .2, 0); f.box(u - .1, u + .1, h - .27, h - .15, -.12, -.105); kit.use('smooth', 0xd9dadb, .2, 0); f.rect(u - .075, u + .075, h - .245, h - .175, -.103); kit.use('smooth', 0x34373a, .2, 0); f.box(u - .045, u + .045, h - .45, h - .33, -.12, -.09); if (modern) { kit.use('smooth', [0xa9adae, 0x6b3f2e, 0x3a4a3c][Math.floor(rnd() * 3)], .2, 0); f.box(u - .17, u + .17, .72, .86, -.12, -.07); }
}

// Aluminium carport: posts on one side and a shallow curved roof of smoked panels.
export function carport(kit, V, c, near) {
  const y = V.terrain(c.x, c.z).y + .1, f = Face.toward(kit, c.x, y, c.z, c.yaw), rnd = seeded(Math.round(c.x * 31 + c.z * 17) + 5), metal = METAL[Math.floor(rnd() * 4)], w = c.w || 2.5, L = 4.9, s = c.k % 2 ? 1 : -1, u0 = s * w / 2, H = 2.35, n = near ? 6 : 3; kit.ground = y; kit.use('smooth', metal, .5, 0);
  const at = (t, d, k = 0) => { const a = t * 1.05; return f.at(u0 - s * w * Math.sin(a) / Math.sin(1.05), H - .3 + .5 * Math.sin(Math.min(1, t * 1.7) * 1.5708) - .1 * t * t + k, d); };
  for (const d of [-L * .32, L * .32]) { const p = f.at(u0, -.1, d), q = f.at(u0, H - .3, d); kit.rod(p, q, .055, .055, near ? 8 : 4, false); for (let i = 0; i < n; i++) { const a = at(i / n, d, -.05), b = at((i + 1) / n, d, -.05); kit.beam(a, b, .06, .08, false); } }
  for (let i = 0; i < n; i++) { const a = [at(i / n, -L / 2), at(i / n, L / 2), at((i + 1) / n, L / 2), at((i + 1) / n, -L / 2)]; kit.use('smooth', 0x8fa3a8, .16, 0, 6); if (s > 0) { kit.quad(a[0], a[3], a[2], a[1]); kit.quad(a[1], a[2], a[3], a[0]); } else { kit.quad(a[1], a[2], a[3], a[0]); kit.quad(a[0], a[3], a[2], a[1]); } }
  if (near) { kit.use('smooth', metal, .5, 0); for (const d of [-L / 2, L / 2]) for (let i = 0; i < n; i++) kit.beam(at(i / n, d), at((i + 1) / n, d), .05, .07, false); for (const t of [0, 1]) kit.beam(at(t, -L / 2), at(t, L / 2), .06, .1, false); }
}
// Painted bays: a line on each side, joined at the kerb end.
export function bay(kit, V, b, near) {
  const tx = Math.sin(b.along), tz = Math.cos(b.along), nx = Math.sin(b.inward), nz = Math.cos(b.inward), P = (a, d) => { const x = b.x + tx * a + nx * d, z = b.z + tz * a + nz * d; return [x, V.terrain(x, z).y + .112, z]; }, up = tx * nz - tz * nx < 0; kit.ground = P(0, 0)[1] - .3; kit.use('smooth', 0xdedfdb, .9, b.x);
  const bar = (a0, a1, d0, d1) => { const q = [P(a0, d0), P(a1, d0), P(a1, d1), P(a0, d1)]; if (up) kit.quad(q[0], q[1], q[2], q[3]); else kit.quad(q[3], q[2], q[1], q[0]); }; for (const a of [0, 2.5]) for (let i = 0; i < 2; i++) bar(a - .05, a + .05, 2.45 * i, 2.45 * (i + 1)); if (near) bar(.05, 2.45, 4.85, 4.95);
  if (near) { kit.use('cement', 0xd6d3ca, 1, 0); for (const a of [.55, 1.45]) { const c = P(a + .25, 4.05); kit.box(c[0], c[1] - .02, c[2], .55, .13, .13, b.inward); } }
}
export { bars, mesh };
