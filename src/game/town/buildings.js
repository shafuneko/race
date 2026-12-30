// Houses, flats, shops and sheds raised from their surveyed outlines.
// The outline, height, storeys and use are real; everything you can recognise a house by is made up.
import { Face, blend, shade } from './kit.js';
import { freeWalls, masses } from './masses.js';
import { ringArea, seeded } from '../../sim/town/map.js';
import { SASH, aerial, airUnit, awning, balcony, bars, door, downpipe, duct, glass, guard, hood, meter, rollDoor, step, washing, window_ } from './parts.js';
import { shopfront } from './shops.js';

const FLOOR = 2.75, BASE = .45, M = .91;
const PALE = [0xefece5, 0xe8e2d7, 0xd9d2c4, 0xc7c1b5, 0xaeaaa1, 0x938d84, 0xa08c76, 0x836f5b, 0xcdbb9f, 0xb9a991, 0x6f6f6e, 0xdedacf, 0xe9e7e2, 0xd3cfc6], DEEP = [0x5c5249, 0x484441, 0x6d5747, 0x3f4752, 0x585d52, 0x79726c, 0x866b51, 0x36383c, 0x8a5a48, 0x4f5a63];
const MORTAR = [0xe9e0cc, 0xe0d5bd, 0xe6ddcf, 0xd6cbb7, 0xcdc6b8, 0xe5e1d7, 0xcabfa8, 0xd9caae, 0xded6c8, 0xc7c3b9, 0xe2d3c4], AGED = [0xc6b99f, 0xb5a78c, 0xaa9d87, 0xbfb8a8, 0xa3957c, 0xcdc3ad], WOOD = [0x6a5240, 0x59463a, 0x7b6350, 0x4d4038], TIN = [0x7c8b8a, 0x5f7984, 0x8a6150, 0x54705d, 0x9a9a92, 0xa9a28f];
const SLATE = [0x4b4c50, 0x5a5450, 0x6a5145, 0x505a53, 0x3e4146, 0x66615b], KAWARA = [0x63666a, 0x54575b, 0x44474c, 0x74503f, 0x44586b, 0x6d6a5c, 0x5f4339], METAL = [0x3d4146, 0x555c63, 0x664a3f, 0x7f868b, 0x4b4843];
const TILE = [0xa58365, 0x91705a, 0xb59779, 0xcfbfa6, 0xdacdb8, 0xe6e1d8, 0x7d6a5d, 0xb7aea2, 0x9b8f86, 0xc3a287], PAINT = [0xe9e3d6, 0xdfd4c0, 0xe5ded2, 0xd4cabb, 0xc9c5bd, 0xeceae4, 0xd8c7b0, 0xc2b5a4];

const at = (f, u, v) => [f.ox + f.c * u - f.s * v, f.oz + f.s * u + f.c * v];
const corners = ([u0, u1, v0, v1]) => [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];

export function kindOf(b, area) {
  if (b.bridge) return 'none'; if (b.open) return 'canopy'; if (b.annex) return area < 10 ? 'hut' : area < 46 && b.floors < 2 ? 'garage' : 'shed';
  if (b.use === 8 || b.use === 9 || b.use === 12) return b.fire > 1 && b.floors > 1 ? 'office' : 'shed'; if (b.use === 11) return 'shed'; if (b.use === 7 && b.floors < 2 && !b.fire && area > 30) return 'hall';
  if (b.use === 1) return b.floors > 2 ? (area < 105 && b.floors === 3 ? 'house' : 'block') : 'flats'; if (b.use === 3) return b.floors > 2 ? 'block' : 'house'; if (b.use === 2 || b.use === 4) return b.floors > 3 && area > 150 ? 'block' : b.floors > 3 || (b.fire > 1 && b.floors > 1) ? 'office' : 'house';
  if ([5, 6, 7, 10, 13].includes(b.use)) return 'office'; return area > 260 && b.floors > 2 ? 'office' : 'house';
}

export class Buildings {
  constructor(T, S) {
    this.S = S; this.list = T.buildings; const shops = new Map(); for (const s of T.shops) (shops.get(s.building) || shops.set(s.building, []).get(s.building)).push(s.kind);
    for (const b of this.list) {
      b.area = Math.abs(ringArea(b.p)); b.shops = shops.get(b.i) || []; b.kind = kindOf(b, b.area); let x = 0, z = 0, y = -1e9, low = 1e9; const n = b.p.length / 2; for (let i = 0; i < n; i++) { const h = S.terrain(b.p[2 * i], b.p[2 * i + 1]).y; x += b.p[2 * i] / n; z += b.p[2 * i + 1] / n; y = Math.max(y, h); low = Math.min(low, h); }
      b.x = x; b.z = z; b.y = y + .1; b.sunk = Math.min(3, y - low + .35);
    }
  }
  raise(kit, b, near, sheet) {
    if (b.kind === 'none') return; kit.ground = b.y; const c = { kit, b, near, sheet, rnd: seeded(b.i * 7919 + 17), S: this.S, y: b.y }; c.seed = c.rnd() * 31; b.plan ||= masses(b.p); RAISE[b.kind](c);
  }
}

// ---- shared ----
// Free walls of every volume, with what stands in front of each.
function wallRuns(c, vols) {
  const rects = vols.map((v) => v.rect), tops = vols.map((v) => v.E), out = [];
  vols.forEach((vol, i) => {
    const P = corners(vol.rect).map(([u, v]) => at(vol.frame, u, v)); vol.faces = P.map((p, k) => new Face(c.kit, p, P[(k + 1) % 4], c.y));
    vol.faces.forEach((f, side) => { for (const [a, b, y] of freeWalls(rects, tops, i, side)) { if (b - a < .12) continue; const q = f.at((a + b) / 2, 0, 0); out.push({ vol, f, side, a, b, y, w: b - a, ...facing(c.b, q[0], q[2], f.nx, f.nz) }); } });
  });
  return out;
}
function facing(b, x, z, nx, nz) {
  const p = b.p, n = p.length; let best = 1.2, street = 26, clear = 12;
  for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], l = Math.hypot(dx, dz) || 1; if ((-dz * nx + dx * nz) / l < .8) continue; const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (l * l))), d = Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t); if (d < best) { best = d; street = b.street[i / 2]; clear = b.clear[i / 2]; } }
  return { street, clear, south: nz, east: nx };
}
// Walls straight from the outline.
function outline(c) { const p = c.b.p, out = []; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, f = new Face(c.kit, [p[i], p[i + 1]], [p[j], p[j + 1]], c.y); if (f.w > .05) out.push({ f, a: 0, b: f.w, y: 0, w: f.w, street: c.b.street[i / 2], clear: c.b.clear[i / 2], south: f.nz, east: f.nx }); } return out; }

const put = (c, finish, dirt = .7) => c.kit.use(finish[0], finish[1], dirt, c.seed);
function plinth(c, r, colour = 0xd8d5cd) { c.kit.use('cement', colour, 1, c.seed); r.f.rect(r.a, r.b, -c.b.sunk, BASE - .02, .012); }
function skin(c, r, y0, y1, finish, dirt) { if (y1 - y0 < .02) return; put(c, finish, dirt); r.f.rect(r.a, r.b, y0, y1, 0); }

// ---- roofs ----
// type 'gable' | 'hip' | 'shed' | 'flat'. `join` = side (0..3) that runs into a higher or equal volume.
function roof(c, vol, o) {
  const { kit, near } = c, F = vol.faces, E = vol.E, w = F.map((f) => f.w), t = .11, e = o.eave, g = o.gable, join = vol.join ?? -1, grain = (f, p, uv) => { put(c, o.tile, .5); kit.quad(...p, uv); if (near) { put(c, ['smooth', o.soffit], .5); const q = p.map(([x, y, z]) => [x, y - t, z]); kit.quad(q[1], q[0], q[3], q[2]); } };
  const fascia = (f, u0, u1, y, d) => { put(c, ['smooth', o.trim], .5); f.rect(u0, u1, y - t - .05, y, d); };
  const gutter = (f, u0, u1, y, d) => { if (!near) return; kit.use('smooth', o.pipe, .5, c.seed); f.box(u0, u1, y - .19, y - .08, d, d + .105); };
  const ridge = (p, q, r = .13) => { if (!near) return; kit.use(o.tile[0] === 'kawara' ? 'smooth' : 'seam', shade(o.tile[1], .92), .4, c.seed); kit.beam(p, q, r * 1.7, o.tile[0] === 'kawara' ? .24 : .09); };
  if (o.type === 'flat') { flatRoof(c, corners(vol.rect).map(([u, v]) => at(vol.frame, u, v)).flat(), E, o.parapet ?? .35, o.trim, vol.join >= 0); return; }
  const s = o.slope;
  if (o.type === 'shed') {
    const hi = vol.high, f = F[(hi + 2) % 4], D = w[(hi + 1) % 4], back = join === hi ? 0 : e * .6, gl = join === (hi + 3) % 4 ? 0 : g, gr = join === (hi + 1) % 4 ? 0 : g; void gl; void gr;
    // `f` is the low side: its left neighbour is hi+1, its right one hi+3.
    const L = join === (hi + 1) % 4 ? 0 : g, R = join === (hi + 3) % 4 ? 0 : g, W = f.w, yl = E - s * e + t, yh = E + s * (D + back) + t, len = Math.hypot(D + e + back, yh - yl);
    grain(f, [f.at(-L, yl, e), f.at(W + R, yl, e), f.at(W + R, yh, -D - back), f.at(-L, yh, -D - back)], [-L, 0, W + R, 0, W + R, len, -L, len]); fascia(f, -L, W + R, yl, e); gutter(f, -L, W + R, yl, e);
    if (join !== hi) { const b = F[hi]; put(c, o.wall, .5); b.rect(0, W, E, E + s * D, 0); fascia(b, -R, W + L, yh, back); }
    for (const [k, over] of [[(hi + 1) % 4, L], [(hi + 3) % 4, R]]) { if (join === k) continue; const q = F[k], up = k === (hi + 1) % 4, y0 = up ? E + s * D : E, y1 = up ? E : E + s * D, a = up ? -back : -e, b = up ? D + e : D + back, ya = up ? yh : yl, yb = up ? yl : yh; put(c, o.wall, .5); if (up) kit.tri(q.at(0, E, 0), q.at(D, E, 0), q.at(0, y0, 0), [0, E, D, E, 0, y0]); else kit.tri(q.at(0, E, 0), q.at(D, E, 0), q.at(D, y1, 0), [0, E, D, E, D, y1]); put(c, ['smooth', o.trim], .5); kit.quad(q.at(a, ya - t - .05, over), q.at(b, yb - t - .05, over), q.at(b, yb, over), q.at(a, ya, over)); }
    return;
  }
  const long = vol.along ?? (w[0] >= w[1] ? 0 : 1), half = w[long + 1] / 2, yl = E - s * e + t, yr = E + s * half + t, W = w[long], len = Math.hypot(half + e, yr - yl), reach = Math.min(3.4, half + 2.2);
  if (o.type === 'hip' && join < 0 && W >= 2 * half - .01) {
    const rise = (k) => k === long || k === long + 2;
    for (let k = 0; k < 4; k++) { const f = F[k], X = f.w; grain(f, rise(k) ? [f.at(-e, yl, e), f.at(X + e, yl, e), f.at(X - half, yr, -half), f.at(half, yr, -half)] : [f.at(-e, yl, e), f.at(X + e, yl, e), f.at(half, yr, -half), f.at(half, yr, -half)], [-e, 0, X + e, 0, rise(k) ? X - half : half, len, half, len]); fascia(f, -e, X + e, yl, e); gutter(f, -e, X + e, yl, e); }
    const f = F[long]; ridge(f.at(half - .1, yr + .02, -half), f.at(W - half + .1, yr + .02, -half)); if (near) for (let k = 0; k < 4; k++) { const q = F[k], h = (rise(k) ? half : half); hipCap(c, o, q.at(-e, yl, e), q.at(h, yr, -half)); } return;
  }
  for (const k of [long, long + 2]) {
    const f = F[k], jl = join === (k + 3) % 4, jr = join === (k + 1) % 4, L = jl ? reach : g, R = jr ? reach : g; if (join === k) continue;
    grain(f, [f.at(-L, yl, e), f.at(W + R, yl, e), f.at(W + R, yr, -half), f.at(-L, yr, -half)], [-L, 0, W + R, 0, W + R, len, -L, len]); fascia(f, jl ? 0 : -L, jr ? W : W + R, yl, e); gutter(f, jl ? 0 : -L, jr ? W : W + R, yl, e);
  }
  { const f = F[long], jl = join === (long + 3) % 4, jr = join === (long + 1) % 4; ridge(f.at(jl ? -reach : -g - .02, yr + .02, -half), f.at(jr ? W + reach : W + g + .02, yr + .02, -half)); }
  for (const k of [long + 1, (long + 3) % 4]) {
    if (join === k) continue; const q = F[k], X = 2 * half; put(c, o.wall, .5); kit.tri(q.at(0, E, 0), q.at(X, E, 0), q.at(half, E + s * half, 0), [0, E, X, E, half, E + s * half]);
    put(c, ['smooth', o.trim], .5); const h = .19; kit.quad(q.at(-e, yl - h, g), q.at(half, yr - h, g), q.at(half, yr, g), q.at(-e, yl, g)); kit.quad(q.at(half, yr - h, g), q.at(X + e, yl - h, g), q.at(X + e, yl, g), q.at(half, yr, g));
    if (near && half > 1.4) { kit.use('louver', shade(o.trim, .8), .6, c.seed); q.rect(half - .2, half + .2, E + s * half * .45, E + s * half * .45 + .3, .02); }
  }
}
function hipCap(c, o, p, q) { const { kit } = c; kit.use(o.tile[0] === 'kawara' ? 'smooth' : 'seam', shade(o.tile[1], .92), .4, c.seed); const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dz), sx = dz / l * .11, sz = -dx / l * .11, h = o.tile[0] === 'kawara' ? .17 : .06; void dy; const A = [p[0] + sx, p[1], p[2] + sz], B = [p[0] - sx, p[1], p[2] - sz], C = [q[0] - sx, q[1], q[2] - sz], D = [q[0] + sx, q[1], q[2] + sz], up = (v) => [v[0], v[1] + h, v[2]]; kit.quad(A, D, up(D), up(A)); kit.quad(C, B, up(B), up(C)); kit.quad(up(A), up(D), up(C), up(B)); kit.quad(B, A, up(A), up(B)); }

function flatRoof(c, ring, E, parapet, trim, joined = false) {
  const { kit, near } = c; kit.use('sheet', 0x9fa3a0, .6, c.seed); kit.flat(ring, c.y + E - (near ? .02 : 0)); if (joined && !near) return; const n = ring.length;
  for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, f = new Face(kit, [ring[i], ring[i + 1]], [ring[j], ring[j + 1]], c.y); if (f.w < .1) continue; put(c, c.top, .8); f.rect(0, f.w, E - .01, E + parapet, 0); if (near) { kit.quad(f.at(f.w, E - .02, -.14), f.at(0, E - .02, -.14), f.at(0, E + parapet, -.14), f.at(f.w, E + parapet, -.14)); kit.use('smooth', trim, .5, c.seed); f.box(-.02, f.w + .02, E + parapet, E + parapet + .05, -.18, .035); } else { kit.use('smooth', trim, .5, c.seed); kit.quad(f.at(0, E + parapet, 0), f.at(f.w, E + parapet, 0), f.at(f.w, E + parapet, -.18), f.at(0, E + parapet, -.18)); } }
}

// ---- detached houses, and small shops with a home above ----
function houseStyle(c) {
  const { b, rnd } = c, r = rnd(), pick = (l) => l[Math.floor(rnd() * l.length)]; let era = r < .42 ? 'A' : r < .8 ? 'B' : 'C'; if (b.floors > 2 || b.fire) era = 'A'; else if (b.floors < 2) era = r < .12 ? 'A' : r < .45 ? 'B' : 'C'; const o = { era };
  if (era === 'A') {
    const l = pick(['lap', 'lap', 'brick', 'stone', 'spandrel', 'panel', 'stucco', 'stucco', 'stone']), deep = rnd() < .2; o.wall = [l, pick(deep ? DEEP : PALE)]; o.lower = rnd() < .5 ? o.wall : [pick(['brick', 'stone', 'lap', 'spandrel', 'stone']), rnd() < .6 ? pick(DEEP) : pick(PALE)]; o.sash = pick([SASH.white, SASH.white, SASH.silver, SASH.bronze, SASH.black, SASH.cream]); o.trim = pick([0xf0eee8, 0x4a4541, 0x2f3032, 0xe2ddd1, 0x5d4a3c]); o.tile = rnd() < .72 ? ['slate', pick(SLATE)] : ['seam', pick(METAL)]; const q = rnd(); o.type = q < .44 ? 'gable' : q < .68 ? 'shed' : q < .88 ? 'hip' : 'flat'; if (b.fire > 1) o.type = 'flat'; o.eave = .38 + rnd() * .15; o.gable = .25 + rnd() * .1; o.dirt = .35; o.shutter = rnd() < .75 ? 'roll' : null; o.guard = pick(['solid', 'solid', 'solid', 'bars', 'glass']); o.soffit = 0xe9e7e1; o.slope = .28 + rnd() * .16; o.slim = rnd() < .6;
  } else if (era === 'B') {
    o.wall = [pick(['stucco', 'stucco', 'stucco', 'plaster', 'lap']), pick(MORTAR)]; o.lower = rnd() < .8 ? o.wall : [pick(['tile45', 'brick', 'stone']), pick([0xa7886c, 0x9b7a63, 0xc2ae92, 0xb29c85])]; o.sash = pick([SASH.bronze, SASH.bronze, SASH.silver, SASH.silver, SASH.white]); o.trim = pick([0xe9e4d8, 0x5b4a3d, 0x4a3f38, 0xd9d2c2, 0x7a6a5a]); o.tile = rnd() < .45 ? ['kawara', pick(KAWARA)] : ['slate', pick(SLATE)]; o.type = rnd() < .5 ? 'hip' : 'gable'; o.eave = .5 + rnd() * .15; o.gable = .4 + rnd() * .1; o.dirt = 1; o.shutter = rnd() < .8 ? 'boards' : 'roll'; o.guard = pick(['bars', 'bars', 'solid', 'solid']); o.soffit = 0xe6e2d8; o.slope = .4 + rnd() * .1; o.hood = rnd() < .5; o.bay = rnd() < .4;
  } else {
    const k = rnd(); o.wall = k < .5 ? ['plaster', pick(AGED)] : k < .68 ? ['stucco', pick(AGED)] : k < .85 ? ['boards', pick(WOOD)] : ['corrugated', pick(TIN)]; o.lower = rnd() < .65 ? o.wall : rnd() < .5 ? ['boards', pick(WOOD)] : ['corrugated', pick(TIN)]; o.sash = pick([SASH.silver, SASH.silver, SASH.bronze]); o.trim = pick([0x6b5a4a, 0x5a4b3f, 0x857462, 0xb9b2a2]); o.tile = rnd() < .75 ? ['kawara', pick(KAWARA)] : ['seam', pick(TIN)]; o.type = rnd() < .75 ? 'gable' : 'hip'; o.eave = .55 + rnd() * .15; o.gable = .45; o.dirt = 1.7; o.shutter = 'boards'; o.guard = 'bars'; o.soffit = 0xa8967e; o.slope = .42 + rnd() * .08; o.hood = true; o.old = true;
  }
  o.pipe = era === 'A' ? (o.trim > 0x888888 ? 0xe4e1d9 : 0x4d4742) : pick([0xcfc8b8, 0x6b5a4c, 0x8c7b69]); o.metal = o.sash; o.solar = era !== 'C' && rnd() < .16; o.washing = rnd() < .36; return o;
}

function volumes(c, o) {
  const { b, rnd } = c, { frame, rects } = b.plan, floors = Math.max(1, b.floors), E = Math.min(BASE + FLOOR * floors + (o.type === 'shed' ? -.1 : .1), Math.max(2.7, b.h - .5));
  const size = (r) => (r[1] - r[0]) * (r[3] - r[2]), main = rects[0], vols = rects.map((rect, i) => ({ rect, frame, E, main: i === 0, floors })), touch = (r) => { let best = -1, len = .4; const [u0, u1, v0, v1] = r, [a0, a1, b0, b1] = main; const o = [[Math.abs(u0 - a1), Math.min(v1, b1) - Math.max(v0, b0)], [Math.abs(v1 - b0), Math.min(u1, a1) - Math.max(u0, a0)], [Math.abs(u1 - a0), Math.min(v1, b1) - Math.max(v0, b0)], [Math.abs(v0 - b1), Math.min(u1, a1) - Math.max(u0, a0)]]; o.forEach(([gap, l], k) => { if (gap < .1 && l > len) { len = l; best = k; } }); return best; };
  for (let i = 1; i < vols.length; i++) { const v = vols[i]; v.join = touch(v.rect); if (floors > 1 && size(v.rect) < size(main) * .55 && rnd() < .62) { v.floors = floors - 1; v.E = E - FLOOR; } if (v.join >= 0) v.along = v.join % 2 === 0 ? 1 : 0; }
  return vols;
}

function house(c) {
  const { b, rnd, near, kit } = c, o = houseStyle(c); c.o = o; c.top = o.wall; const small = b.plan.skew > .16 || !b.plan.rects.length; if (small) o.type = 'flat';
  const vols = small ? null : volumes(c, o), rise = b.h - (vols ? vols[0].E : 0), main = vols && vols[0], span = main ? Math.min(main.rect[1] - main.rect[0], main.rect[3] - main.rect[2]) : 0;
  if (o.type !== 'flat') { const s = rise / (o.type === 'shed' ? span : span / 2 + .2); o.slope = Math.max(o.type === 'shed' ? .08 : o.tile[0] === 'kawara' ? .36 : .24, Math.min(o.type === 'shed' ? .32 : .58, s > .1 && s < .9 ? s * .6 + o.slope * .4 : o.slope)); if (o.type !== 'shed' && rise < .55 && o.era === 'A') o.type = 'flat'; }
  const runs = vols ? wallRuns(c, vols) : outline(c).map((r) => ({ ...r, vol: { E: Math.max(2.8, b.h - .4), floors: b.floors, main: true } }));
  const front = [...runs].filter((r) => r.y < .5 && r.w > 1.5).sort((p, q) => (p.street - q.street) || q.w - p.w)[0], shop = front && (b.use === 2 || b.use === 3 || b.use === 4 || b.shops.length) && front.street < 4.2 && front.w > 2.6 ? front : null;
  // The door faces the street, or the widest gap beside the house.
  const entry = shop ? null : [...runs].filter((r) => r.y < .5 && r.w > 1.35 && r.clear > 1).sort((p, q) => (Math.min(p.street, 14) - Math.min(q.street, 14)) * .6 + (q.w > 2 ? 0 : 1) - (p.w > 2 ? 0 : 1) || q.clear - p.clear)[0];
  const sunny = b.floors > 1 ? [...runs].filter((r) => r.vol.floors > 1 && r.y < .5 && r.w > 2.3 && r.clear > 1.25 && r !== shop).sort((p, q) => q.south * 2 + Math.min(q.w, 6) * .1 - p.south * 2 - Math.min(p.w, 6) * .1)[0] : null, twoTone = o.lower !== o.wall && b.floors > 1;
  for (const r of runs) {
    const E = r.vol.E, split = BASE + FLOOR - .12; if (r.y < .3) { plinth(c, r); skin(c, r, BASE - .02, twoTone ? Math.min(E, split) : E, twoTone ? o.lower : o.wall, o.dirt); if (twoTone) skin(c, r, split, E, o.wall, o.dirt); if (near && twoTone && E > split) { kit.use('smooth', o.trim, .4, c.seed); r.f.box(r.a, r.b, split - .07, split + .07, 0, .03); } } else skin(c, r, r.y - .1, E, o.wall, o.dirt);
    fenestrate(c, r, { entry: r === entry, shop: r === shop, sunny: r === sunny });
    if (near && o.type !== 'flat' && r.y < .3 && r.w > 2 && rnd() < .55) downpipe(r.f, rnd() < .5 ? r.a + .1 : r.b - .1, .05, E - .3, o.pipe, o.eave);
  }
  if (!vols) { flatRoof(c, b.p, Math.max(2.8, b.h - .4), .4, o.trim); return; }
  for (const v of vols) { const lean = !v.main && v.E < main.E - .5 && v.join >= 0, depth = v.join % 2 ? v.rect[3] - v.rect[2] : v.rect[1] - v.rect[0]; if (lean) { v.high = v.join; roof(c, v, { ...o, type: 'shed', slope: Math.min(.3, .95 / depth), eave: Math.min(o.eave, .4) }); } else if (o.type === 'shed') { if (v.main) { const w = v.faces; v.high = w[0].w > w[1].w ? (w[0].nz < w[2].nz ? 0 : 2) : (w[1].nz < w[3].nz ? 1 : 3); if (rnd() < .3) v.high = (v.high + 2) % 4; roof(c, v, o); } else roof(c, v, { ...o, type: v.join >= 0 ? 'gable' : 'flat', slope: .24 }); } else roof(c, v, o); }
  if (near) crown(c, o, main); if (shop && b.floors < 3) falseFront(c, shop, o);
}

// Panels and aerials.
function crown(c, o, v) {
  const { kit, rnd } = c, w = v.faces.map((f) => f.w), a = rnd(); if (o.type === 'flat') return; const long = w[0] >= w[1] ? 0 : 1, half = w[long + 1] / 2, s = o.slope;
  if (o.solar && o.type !== 'hip') { const shed = o.type === 'shed', f = shed ? v.faces[(v.high + 2) % 4] : v.faces[v.faces[long].nz > v.faces[long + 2].nz ? long : long + 2]; if (f.nz > .1 || shed) { const deep = shed ? w[(v.high + 1) % 4] : half, nx = Math.floor((f.w - .6) / 1.66), ny = Math.min(4, Math.floor((deep - .5) / 1.02)), P = (u, d, h = .2) => f.at(u, v.E + s * d + .11 + h, -d); const u0 = (f.w - nx * 1.66) / 2; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a0 = u0 + i * 1.66, d0 = .3 + j * 1.0, m = (e, h) => [P(a0 + e, d0 + e, h), P(a0 + 1.64 - e, d0 + e, h), P(a0 + 1.64 - e, d0 + .98 - e, h), P(a0 + e, d0 + .98 - e, h)]; kit.use('smooth', 0xb8bbbd, .1, 0); kit.quad(...m(0, .1)); kit.use('smooth', 0x0c1424, .12, 0, 6); kit.quad(...m(.025, .108), [0, 0, 1, 0, 1, 1, 0, 1]); } } }
  else if (a < (o.era === 'A' ? .2 : .6)) { const f = v.faces[long], u = f.w * (.25 + .5 * rnd()), p = f.at(u, v.E + s * half + .1, -half); aerial(kit, p[0], p[1], p[2], 2.2 + rnd() * .5); }
}

// Doors, windows, balconies and fittings along one free wall. The 910 mm module sets the rhythm.
function fenestrate(c, r, role) {
  const { b, rnd, near, o, kit } = c, f = r.f, n = Math.floor((r.w + .06) / M), pad = r.a + (r.w - n * M) / 2, E = r.vol.E, seed = () => c.seed + rnd() * 9; if (role.shop) { shopfront(c, r, { top: Math.min(BASE + FLOOR + .1, E - .1), kind: b.shops[0] || null, flat: b.floors > 1 }); }
  if (n < 1) return; const old = o.old, warm = r.south > .5, cold = r.south < -.5, tight = r.clear < .75; let doorAt = -1, doorW = 0;
  if (role.entry) {
    const wide = o.era !== 'A' && rnd() < (old ? .8 : .3), need = wide ? 2 : 1.4, i = rnd() < .5 ? 0 : Math.max(0, n - Math.ceil(need)), u = pad + i * M + (n * M < need * M ? 0 : .08); doorAt = i; doorW = Math.ceil(need); const v = .28, w = door(f, u, v, { type: wide ? 'sliding' : 'swing', sash: o.sash, seed: rnd() * 5, light: r.w > 1.9 && rnd() < .5, metal: b.kind === 'flats', colour: undefined }, near);
    step(f, u - .3, u + w + .3, v, 1.05, near); hood(f, u - .32, u + w + .32, v + 2.28, o.era === 'A' ? .95 : .8, o.era === 'A' ? shade(o.trim, 1) : 0x8b8177, near, rnd() < .25); if (near) { kit.use('smooth', 0xf4ead2, 1.1, 0, 2); f.box(u + w + .16, u + w + .28, v + 1.75, v + 1.95, 0, .1); }
  }
  const floors = r.vol.floors; let balk = null;
  if (role.sunny) { const span = Math.min(n, 3 + Math.floor(rnd() * 3)), i = Math.max(0, Math.min(n - span, Math.floor(rnd() * (n - span + 1)))), depth = Math.min(1.1, r.clear - .3); balk = { i, span }; balcony(f, pad + i * M - .06, pad + (i + span) * M + .06, BASE + FLOOR - .02, depth, { type: o.guard, wall: [...(rnd() < .6 ? o.wall : o.lower), o.dirt, c.seed], metal: o.sash, seed: c.seed, washing: o.washing, panel: 0xdfe6e6 }, near); }
  let air = 0;
  for (let s = 0; s < floors; s++) {
    const L = BASE + s * FLOOR; if (L < r.y - .4 || L + 2.2 > E + .05 || (role.shop && s === 0)) continue; const over = r.y > .5 && L < r.y + .9 ? r.y + .95 - L : 0; let i = warm ? Math.floor(rnd() * 2) : Math.floor(rnd() * 3);
    while (i < n) {
      if (s === 0 && doorAt >= 0 && i < doorAt + doorW && i + 2 > doorAt) { i = doorAt + doorW; continue; }
      const k = rnd(), inBalk = balk && s === 1 && i >= balk.i && i + 2 <= balk.i + balk.span, u = pad + i * M; let step_ = 3;
      if (inBalk || (warm && !tight && s === 0 && i + 2 <= n && k < .82 && r.street > 1.6)) { const w = i + 3 <= n && k < .22 ? 2.56 : 1.65; window_(f, u + .085, L + .04 + (inBalk ? .05 : 0), w, 2, { sash: o.sash, seed: seed(), rail: old, panes: w > 2 ? 4 : 2, roll: o.shutter === 'roll', boards: o.shutter === 'boards' && i + 3 <= n ? 1 : 0, boardColour: old ? 0x8f8069 : o.sash, sill: false, closed: rnd() < .1 ? 1 : 0, hood: o.hood && s === 0 }, near); if (near && s === 0 && !inBalk) { kit.use('cement', 0xe5e1d8, .6, 0); f.box(u + .3, u + 1.4, 0, .28, .15, .55, false); } step_ = w > 2 ? 4 : 3 + (rnd() < .3 ? 1 : 0); }
      else if (cold || tight || k > .72) { const w = k < .5 ? .6 : .78, h = k % .1 < .05 ? .5 : .9; if (!(tight && rnd() < .45)) window_(f, u + .1, L + (over || 1.95 - h), w, h, { sash: o.sash, seed: seed(), frosted: rnd() < .75, grille: s === 0 && rnd() < .6, hood: o.hood && s === 0 && rnd() < .3 }, near); step_ = 2 + Math.floor(rnd() * 3); }
      else if (o.slim && k < .3) { for (let q = 0; q < 3 && (i + q * .55 + .5) < n; q++) window_(f, u + .1 + q * .5, L + (over || .9), .33, 1.12, { sash: o.sash, seed: seed(), frosted: rnd() < .4 }, near); step_ = 3; }
      else if (i + 2 <= n) { const h = o.era === 'A' ? 1.1 : 1.02; if (o.bay && s === 0 && k < .45 && r.clear > 1.6) { bay(c, f, u + .085, L + .85, 1.65, 1.15, seed()); } else window_(f, u + .085, L + (over || .86), 1.65, over ? Math.min(h, E - L - over - .35) : h, { sash: o.sash, seed: seed(), roll: o.shutter === 'roll' && s === 0, boards: o.shutter === 'boards' && i + 3 <= n && r.clear > 1 ? 1 : 0, boardColour: old ? 0x8f8069 : o.sash, hood: o.hood && rnd() < .6, closed: rnd() < .07 ? 1 : 0 }, near); step_ = 3 + (rnd() < .4 ? 1 : 0); }
      else step_ = 1;
      const wantAir = rnd() < .5; if (near && wantAir && r.clear > .75 && r.street > 2.6 && air < 3 && s < 2) { const x = Math.min(pad + n * M - .82, u + 1.86); if (x > r.a + .05 && !(doorAt >= 0 && Math.abs(x - pad - doorAt * M) < 1.6)) { airUnit(f, x, 0, .12, c.seed + air); duct(f, x + .3, .55, L + 2.15, o.era === 'A' ? 0xe5e2da : 0xd2c8b4, 0); air++; } }
      i += step_;
    }
  }
  if (near && !role.shop && r.clear > .7 && rnd() < .3 && r.y < .3) meter(f, r.b - .42, 1.35, 0);
}
function bay(c, f, u, v, w, h, seed) { const { kit, o, near } = c, d = .42; kit.use('smooth', o.sash, .4, c.seed); f.box(u - .04, u + w + .04, v - .12, v, 0, d + .03); f.box(u - .06, u + w + .06, v + h, v + h + .08, 0, d + .08); const L = f.turn(u, 0, 1), R = f.turn(u + w, d, -1); for (const q of [L, R]) { glass(q, .04, d - .04, v, v + h, -.005, seed); if (near) { kit.use('smooth', o.sash, .4, c.seed); q.box(0, .04, v, v + h, -.02, .01, false); q.box(d - .04, d, v, v + h, -.02, .01, false); } } const F = f.turn(u, d, 1); void F; glass(f, u + .04, u + w - .04, v, v + h, d - .01, seed); if (near) { kit.use('smooth', o.sash, .4, c.seed); for (const x of [u + .02, u + w / 2, u + w - .02]) f.box(x - .025, x + .025, v, v + h, d - .02, d + .015, false); } }

// The flat board that hides the roof of an old shop.
function falseFront(c, r, o) { const { kit, near, rnd, b } = c, top = r.vol.E + .75 + rnd() * .5, y0 = r.vol.E - .35, wall = rnd() < .5 ? ['spandrel', blend(o.wall[1], 0x9a9a96, .4)] : ['stucco', o.wall[1]]; void b; put(c, wall, 1.4); r.f.box(r.a - .05, r.b + .05, y0, top, -.05, .14); r.f.kit.quad(r.f.at(r.b + .05, y0, -.05), r.f.at(r.a - .05, y0, -.05), r.f.at(r.a - .05, top, -.05), r.f.at(r.b + .05, top, -.05)); kit.use('smooth', shade(o.trim, .9), .8, 0); if (near) r.f.box(r.a - .08, r.b + .08, top, top + .06, -.08, .18); }

// ---- two-storey wooden flats: doors off a deck on one side, rooms and balconies on the other ----
function flats(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], fresh = rnd() < .45, o = c.o = { era: fresh ? 'A' : 'B', wall: fresh ? [pick(['lap', 'lap', 'stucco', 'brick']), pick(PALE)] : [pick(['stucco', 'plaster', 'lap']), pick(MORTAR)], sash: pick([SASH.white, SASH.silver, SASH.bronze]), trim: pick([0xe6e1d6, 0x4c4641, 0x6b5a4b]), tile: rnd() < .7 ? ['slate', pick(SLATE)] : ['seam', pick(METAL)], type: rnd() < .7 ? 'gable' : 'hip', eave: .45, gable: .35, slope: .26 + rnd() * .1, dirt: fresh ? .4 : 1.1, soffit: 0xe2ded4, shutter: null, guard: pick(['bars', 'bars', 'solid']), pipe: 0xc9c2b4 }; o.lower = o.wall; o.metal = o.sash; c.top = o.wall;
  if (b.plan.skew > .16 || !b.plan.rects.length) { office(c); return; } const vols = volumes(c, o); for (const v of vols) { v.E = vols[0].E; v.floors = vols[0].floors; } const runs = wallRuns(c, vols), wide = runs.filter((r) => r.w > 5), sun = [...wide].sort((p, q) => q.south * (q.clear > 1.6 ? 1 : .2) + q.w * .03 - p.south * (p.clear > 1.6 ? 1 : .2) - p.w * .03)[0], deck = sun && [...wide].filter((r) => r.f.nx * sun.f.nx + r.f.nz * sun.f.nz < -.8 && r.clear > 1).sort((p, q) => q.w - p.w)[0], steel = pick([0x8a8f90, 0x6d5a4c, 0x5a6166, 0xb9b4a8]);
  for (const r of runs) {
    plinth(c, r); skin(c, r, BASE - .02, r.vol.E, o.wall, o.dirt); const f = r.f; if (r === sun || (r === deck && deck)) {
      const n = Math.max(1, Math.round(r.w / 5.6)), w = r.w / n;
      for (let s = 0; s < r.vol.floors; s++) for (let i = 0; i < n; i++) {
        const u = r.a + i * w, L = BASE + s * FLOOR;
        if (r === sun) { window_(f, u + w / 2 - 1.7, L + .05, 1.65, 1.95, { sash: o.sash, seed: c.seed + rnd() * 9, roll: s === 0 && fresh, sill: false }, near); if (w > 4.4) window_(f, u + w / 2 + .55, L + .05 + (s ? 0 : .85), 1.25, s ? 1.95 : 1.05, { sash: o.sash, seed: c.seed + rnd() * 9, panes: 2 }, near); const day = rnd(); if (s && r.clear > 1.3) balcony(f, u + .25, u + w - .25, L - .02, Math.min(1, r.clear - .3), { type: o.guard, wall: [...o.wall, o.dirt, c.seed], metal: o.sash, seed: c.seed + i + s, washing: day < .4 }, near); if (near) airUnit(f, u + w - .55 - .8, s ? L : 0, .14, i); }
        else { door(f, u + .5, L - (s ? .1 : .2), { type: 'swing', metal: true, sash: 0x9a9c9b, seed: 1, colour: steelDoor(o, i) }, near); window_(f, u + 1.85, L + .95, 1.1, .85, { sash: o.sash, seed: c.seed + rnd() * 9, frosted: true, grille: true }, near); if (near) meter(f, u + .22, L + 1.2, 0); }
      }
      if (r === deck && r.vol.floors > 1) { const d = Math.min(1.25, r.clear - .15), y = BASE + FLOOR - .12; kit.use('cement', 0xdcd8cf, .8, 0); f.box(r.a, r.b, y - .16, y, 0, d); guard(f, r.a, r.b, y, d, 'bars', 0, steel, near, 0); if (near) { kit.use('steel', steel, .6, 0); const m = Math.max(2, Math.round(r.w / 3.6)); for (let i = 0; i <= m; i++) { const u = r.a + .08 + (r.w - .16) * i / m; kit.rod(f.at(u, -.1, d - .06), f.at(u, y - .16, d - .06), .045, .045, 8, false); } } stair(c, f, rnd() < .5 ? r.a : r.b, y, d, steel); }
    } else fenestrate(c, r, {});
    if (near && r.w > 4) downpipe(f, r.b - .12, .05, r.vol.E - .3, o.pipe, o.eave);
  }
  for (const v of vols) roof(c, v, o); if (near) crown(c, { ...o, solar: false }, vols[0]);
}
const steelDoor = (o, i) => [0x8b9296, 0xb7a998, 0x5f6d78, 0xcac3b6, 0x7a5f52][(Math.round(o.slope * 100) + (i < 0 ? 1 : 0)) % 5];
// An outside flight of steel treads along the deck edge.
function stair(c, f, u, y, d, colour) {
  const { kit, near } = c, dir = u > f.w / 2 ? 1 : -1, n = 14, run = 3.1, a = (i) => u + dir * run * (1 - i / n), d0 = d - .95; kit.use('steel', colour, .8, 0);
  if (!near) { kit.quad(f.at(a(0), 0, d), f.at(a(n), y, d), f.at(a(n), y + .2, d), f.at(a(0), .2, d)); return; }
  for (let i = 1; i <= n; i++) { const p = Math.min(a(i - 1), a(i)), q = Math.max(a(i - 1), a(i)), v = y * i / n; f.box(p, q, v - .04, v, d0, d); }
  for (const e of [d0, d]) { const L = [f.at(a(0), -.05, e), f.at(a(n), y - .1, e)]; kit.beam([L[0][0], L[0][1] + .05, L[0][2]], [L[1][0], L[1][1], L[1][2]], .05, .22); kit.rod(f.at(a(0), .95, e), f.at(a(n), y + .95, e), .022, .022, 6, false); for (let i = 0; i <= 5; i++) { const x = a(n * i / 5), v = y * i / 5; kit.rod(f.at(x, v, e), f.at(x, v + .95, e), .018, .018, 5, false); } }
}

// ---- concrete blocks of flats: open decks behind, balconies to the sun ----
function block(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], n = Math.max(3, b.floors), H = Math.max(b.h, n * 2.7 + .6), F = (H - .75) / n, tiled = rnd() < .62, wall = c.top = tiled ? ['tile45', pick(TILE)] : ['stucco', pick(PAINT)], trim = tiled ? pick([0xe5e0d5, 0xcfc7b8, 0xb9afa2]) : pick([0xf0ede6, 0xd9d0c0, 0xa89c8d]), sash = pick([SASH.silver, SASH.silver, SASH.bronze, SASH.white]), type = pick(['solid', 'solid', 'glass', 'bars']), dirt = .5 + rnd() * .9, E = H - .55; c.o = { era: 'A', sash, wall, lower: wall, trim, dirt, shutter: null, guard: type };
  const runs = outline(c), sun = [...runs].filter((r) => r.w > 5 && r.clear > 1.8).sort((p, q) => (q.south + .15) * Math.min(q.w, 30) - (p.south + .15) * Math.min(p.w, 30))[0], like = (r, q, k) => q && (r.f.nx * q.f.nx + r.f.nz * q.f.nz) * k > .9, street = [...runs].filter((r) => r.w > 2.6).sort((p, q) => p.street - q.street || q.w - p.w)[0], shops = b.shops.length > 0 || b.use === 3 || b.use === 2;
  for (const r of runs) {
    const f = r.f, face = r.w > 4.2 && like(r, sun, 1) ? 'sun' : r.w > 4.2 && like(r, sun, -1) && r.clear > .9 ? 'deck' : 'side', shopped = shops && r.street < 5 && r.w > 3, door_ = r === street && !shopped; kit.use('cement', 0xd6d2c9, 1, c.seed); f.rect(0, r.w, -b.sunk, .02, .004);
    const y0 = shopped ? F + .1 : 0; if (shopped) { shopfront(c, r, { top: F + .1, kind: b.shops[0] || null, flat: true }); }
    if (face === 'side') { skin(c, r, y0, E, wall, dirt); const m = Math.floor(r.w / 3); for (let s = shopped ? 1 : 0; s < n; s++) for (let i = 0; i < m; i++) { const u = (i + .5) * r.w / m, k = (Math.floor(c.seed * 7) + i * 3) % 4; if (door_ && s === 0 && i === Math.floor(m / 2)) continue; if (r.clear < .7 || k === 0) continue; window_(f, u - (k === 1 ? .35 : .6), s * F + (k === 1 ? 1.2 : 1), k === 1 ? .7 : 1.2, k === 1 ? .8 : 1.15, { sash, seed: c.seed + rnd() * 9, frosted: k === 1 }, near); } }
    else gallery(c, r, { face, n, F, E, y0, wall, trim, sash, type: face === 'deck' ? (type === 'glass' ? 'bars' : 'solid') : type, dirt, from: shopped ? 1 : 0, door: door_ });
    if (door_) lobby(c, r, F, trim);
  }
  flatRoof(c, b.p, E, H - E, shade(trim, .92)); roofTop(c, E, wall, trim);
}
function gallery(c, r, o) {
  const { kit, near, rnd } = c, f = r.f, D = o.face === 'sun' ? 1.25 : 1.35, w = r.w, m = Math.max(1, Math.round(w / 6.4)), W = w / m;
  // The recessed wall, its cheeks and the slab edges.
  put(c, o.wall, o.dirt); f.rect(0, w, o.y0, o.E, -D); kit.quad(f.at(0, o.y0, 0), f.at(0, o.y0, -D), f.at(0, o.E, -D), f.at(0, o.E, 0), [0, o.y0, D, o.y0, D, o.E, 0, o.E]); kit.quad(f.at(w, o.y0, -D), f.at(w, o.y0, 0), f.at(w, o.E, 0), f.at(w, o.E, -D), [0, o.y0, D, o.y0, D, o.E, 0, o.E]);
  for (let s = o.from; s <= o.n; s++) { const y = s * o.F; if (s > o.from || s === 0) { put(c, ['stucco', s === o.n ? o.trim : shade(o.trim, .97)], o.dirt); if (s) f.box(0, w, Math.min(y - .2, o.E - .3), Math.min(y, o.E), -D, .03); } }
  if (o.y0 > 0) { put(c, ['stucco', o.trim], o.dirt); f.box(0, w, o.y0 - .22, o.y0 + .02, -D, .03); }
  for (let s = o.from; s < o.n; s++) {
    const y = s * o.F + .02, ground = s === 0; if (!(ground && o.door)) guard(f, 0, w, y, .02, o.type, 0xe6ecec, o.type === 'solid' ? shade(o.trim, .85) : 0xa9adae, near, c.seed, ['stucco', o.trim, o.dirt, c.seed]);
    for (let i = 0; i < m; i++) {
      const u = i * W, g = shiftFace(f, -D), day = rnd(), cur = c.seed + rnd() * 9; if (ground && o.door && i === Math.floor(m / 2)) continue;
      if (o.face === 'sun') { window_(g, u + W / 2 - 2.7, y + .06, 2.5, 2.02, { sash: o.sash, seed: cur, panes: 2, sill: false }, near); if (W > 5) window_(g, u + W / 2 + .5, y + .06, 1.7, 2.02, { sash: o.sash, seed: cur + 3, panes: 2, sill: false }, near); if (near) { airUnit(g, u + W / 2 - .1 - .8 + 1.05, y, .1, i + s); if (day < .42) washing(f, u + .5, u + Math.min(W - .4, 3.6), y, -.45, cur); if (i) { kit.use('smooth', 0xe4e2da, .8, 0); f.box(u - .02, u + .02, y, y + 1.9, -D, -.13); } } else if (i) { kit.use('smooth', 0xe4e2da, .8, 0); f.box(u - .03, u + .03, y, y + 1.9, -D, -.1); } }
      else { door(g, u + .55, y, { type: 'swing', metal: true, sash: 0x8f9292, seed: 1, colour: [0x5e6a72, 0x7d6a5b, 0x8d9498, 0x4f5a4f][Math.floor(c.seed) % 4] }, near); window_(g, u + 1.95, y + .95, 1.2, 1, { sash: o.sash, seed: cur, frosted: true, grille: true }, near); if (W > 5.4) window_(g, u + 3.7, y + .95, 1.2, 1, { sash: o.sash, seed: cur + 2, frosted: true, grille: true }, near); if (near) meter(g, u + .22, y + 1.1, 0); }
    }
  }
}
// The same face moved in or out.
function shiftFace(f, d) { const g = Object.create(Object.getPrototypeOf(f)); Object.assign(g, f); g.ox = f.ox + f.nx * d; g.oz = f.oz + f.nz * d; return g; }
function lobby(c, r, F, trim) { const { kit, near } = c, f = r.f, u = r.w / 2, w = 1.05; put(c, ['tile50', shade(trim, .8)], .3); f.box(u - w - .5, u + w + .5, 0, Math.min(F, 2.75), 0, .06); f.box(u - w - .7, u + w + .7, 2.62, 2.84, 0, 1.3); kit.use('smooth', 0xffffff, .2, c.seed, 4); kit.pane = 210; f.rect(u - w, u + w, .05, 2.35, .07, [0, 0, 2 * w, 0, 2 * w, 2.3, 0, 2.3]); kit.pane = 0; if (near) { kit.use('smooth', 0x9ea2a3, .2, 0); for (const x of [u - w, u - .02, u + w - .04]) f.box(x, x + .05, .05, 2.35, .07, .11, false); f.box(u - w, u + w, 2.3, 2.38, .07, .11); } }
function roofTop(c, E, wall, trim) {
  const { b, kit, rnd, near } = c, a = b.plan.frame, r = b.plan.rects[0]; if (!r || b.area < 90) return; const cu = (r[0] + r[1]) / 2 + (rnd() - .5) * (r[1] - r[0]) * .5, cv = (r[2] + r[3]) / 2, w = 3 + rnd() * 1.6, d = Math.min(3.2, (r[3] - r[2]) * .4), h = 2.4 + rnd() * .6, box = (u0, u1, v0, v1, y0, y1, finish) => { put(c, finish, .8); const P = corners([u0, u1, v0, v1]).map(([u, v]) => at(a, u, v)); P.forEach((p, k) => { const f = new Face(kit, p, P[(k + 1) % 4], c.y); f.rect(0, f.w, y0, y1, 0); }); kit.use('sheet', 0xa5a8a5, .6, 0); kit.flat(P.flat(), c.y + y1); };
  box(cu - w / 2, cu + w / 2, cv - d / 2, cv + d / 2, E, E + h, wall); if (near && rnd() < .6) { const u = cu + w / 2 + 1.6; if (u + 1 < r[1]) { box(u - .95, u + .95, cv - .95, cv + .95, E + .7, E + 2.3, ['panel', 0xdad9cf]); kit.use('steel', 0x8d9292, 1, 0); for (const [x, z] of [[-.85, -.85], [.85, -.85], [.85, .85], [-.85, .85]]) { const p = at(a, u + x, cv + z); kit.rod([p[0], c.y + E, p[1]], [p[0], c.y + E + .7, p[1]], .05, .05, 6, false); } } } void trim;
  if (near) { const p = at(a, cu, cv); aerial(kit, p[0], c.y + E + h, p[1], 2.4); }
}

// ---- offices, clinics, schools and other flat-roofed buildings ----
function office(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], n = Math.max(1, b.floors), H = Math.max(b.h, n * 2.9 + .4), F = Math.min(3.8, (H - .5) / n), l = pick(['tile45', 'tile45', 'panel', 'stucco', 'stucco', 'spandrel', 'concrete']), wall = c.top = [l, l === 'tile45' ? pick(TILE) : l === 'concrete' ? 0xffffff : pick(l === 'stucco' ? PAINT : PALE)], sash = pick([SASH.silver, SASH.silver, SASH.bronze, SASH.black]), dirt = .5 + rnd() * .8, E = H - .45, ribbon = rnd() < .4 && b.area > 90; c.o ||= { era: 'A', sash, wall, lower: wall, trim: 0xb9b6ae, dirt, shutter: null }; const trim = shade(wall[1], .8), runs = outline(c), front = [...runs].filter((r) => r.w > 2.4).sort((p, q) => p.street - q.street || q.w - p.w)[0], trade = b.shops.length || [2, 3, 5].includes(b.use);
  for (const r of runs) {
    kit.use('cement', 0xd6d2c9, 1, c.seed); r.f.rect(0, r.w, -b.sunk, .02, .004); const shop = trade && r.street < 5 && r.w > 2.4; if (shop) shopfront(c, r, { top: Math.min(F, 3.3), kind: b.shops[0] || null, flat: n > 1 }); skin(c, r, shop ? Math.min(F, 3.3) : 0, E, wall, dirt); const blind = r.clear < .6;
    for (let s = shop ? 1 : 0; s < n; s++) {
      const L = s * F, y = L + .95, h = Math.min(1.7, F - 1.35); if (blind && rnd() < .7) continue; const busy = r.street < 9 || r.south > .5;
      if (r === front && s === 0 && !shop) { const u = r.w / 2; hood(r.f, u - 1.4, u + 1.4, 2.5, 1.1, trim, near); kit.use('smooth', 0xffffff, .2, c.seed, 4); kit.pane = 180; r.f.rect(u - .9, u + .9, .05, 2.35, .03, [0, 0, 1.8, 0, 1.8, 2.3, 0, 2.3]); kit.pane = 0; if (near) { kit.use('smooth', sash, .2, 0); for (const x of [u - .9, u - .02, u + .86]) r.f.box(x, x + .04, .05, 2.4, .03, .08, false); r.f.box(u - .9, u + .9, 2.34, 2.42, .03, .08); } for (const [p, q] of [[.5, u - 1.6], [u + 1.6, r.w - .5]]) if (q - p > 1.1) row(c, r.f, p, q, y, h, sash, near); continue; }
      if (ribbon && busy && r.w > 3) { const m = Math.max(2, Math.round((r.w - .8) / 1.25)), w = (r.w - .8) / m; for (let i = 0; i < m; i++) window_(r.f, .4 + i * w, y, w, h, { sash, seed: c.seed + rnd() * 9, panes: 1, sill: false }, near); } else row(c, r.f, .5, r.w - .5, y, busy ? h : h * .75, sash, near, busy ? 2.9 : 4.4);
    }
    if (near && r.w > 5) downpipe(r.f, .14, .05, E, shade(wall[1], .85));
  }
  if (n < 2 && b.area < 160 && !b.fire && b.plan.rects.length && b.plan.skew < .16) { c.top = wall; } flatRoof(c, b.p, E, H - E, trim); if (n > 2) roofTop(c, E, wall, trim); else if (near && b.area > 60) for (let i = 0; i < 2 + b.area / 90; i++) { const q = b.plan.rects[0]; if (!q) break; const p = at(b.plan.frame, q[0] + 1 + rnd() * (q[1] - q[0] - 2), q[2] + 1 + rnd() * (q[3] - q[2] - 2)); kit.use('smooth', 0xcfcdc5, 1, i); kit.box(p[0], c.y + E, p[1], .95, .95, .4, Math.atan2(b.plan.frame.c, -b.plan.frame.s)); }
}
function row(c, f, a, b, y, h, sash, near, pitch = 2.9) { const m = Math.max(1, Math.floor((b - a) / pitch)), W = (b - a) / m; if (b - a < .9) return; for (let i = 0; i < m; i++) { const w = Math.min(1.75, W - .5); if (w > .5) window_(f, a + W * (i + .5) - w / 2, y, w, h, { sash, seed: c.seed + c.rnd() * 9 }, near); } }

// ---- sheds, garages, stores, open roofs ----
function shed(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], o = c.o = { era: 'C', wall: rnd() < .75 ? ['corrugated', pick([...TIN, 0xb9b8ae, 0xc6c1b2])] : ['spandrel', pick(PALE)], sash: SASH.silver, trim: pick([0x7c8285, 0x8e8a80, 0x5f6468]), tile: ['seam', pick([...METAL, 0x8e9490, 0x7a5a4a])], type: 'gable', slope: .16 + rnd() * .1, eave: .25, gable: .2, soffit: 0x9a9b98, dirt: 1.8, pipe: 0x9a9d9c, shutter: null }; c.top = o.wall; if (b.plan.skew > .16 || !b.plan.rects.length) o.type = 'flat';
  const vols = o.type === 'flat' ? null : volumes(c, { ...o, type: 'shed' }), E = Math.max(2.4, b.h - (vols ? .7 : .3)); if (vols) for (const v of vols) { v.E = E; v.floors = 1; } const runs = vols ? wallRuns(c, vols) : outline(c), front = [...runs].filter((r) => r.w > 2.6).sort((p, q) => p.street - q.street || q.clear - p.clear)[0];
  for (const r of runs) { plinth(c, r, 0xc2bfb6); skin(c, r, BASE - .02, E, o.wall, o.dirt); if (r === front) { const w = Math.min(r.w - .7, 5.2), m = r.w > 9 ? 2 : 1; for (let i = 0; i < m; i++) { const u = r.w * (i + .5) / m; rollDoor(r.f, r.a + u - w / 2, r.a + u + w / 2, .02, Math.min(3.4, E - .55), pick([0xa9aeae, 0x8e9a9c, 0xc2bfb2]), near, 0, c.seed); } } else if (r.w > 3 && r.clear > .6) row(c, r.f, r.a + .5, r.b - .5, Math.max(1.1, E - 1.7), .8, SASH.silver, near, 3.6); }
  if (vols) for (const v of vols) roof(c, v, { ...o, type: v.main || v.join >= 0 ? 'gable' : 'flat' }); else flatRoof(c, b.p, E, .3, o.trim);
}
function garage(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], E = Math.max(2.2, Math.min(3.1, b.h - .15)), o = c.o = { era: 'C', wall: [pick(['corrugated', 'spandrel', 'stucco', 'ribblock']), pick([...PALE, ...TIN])], trim: 0x8a8d8d, sash: SASH.silver, dirt: 1.5 }; c.top = o.wall; const runs = outline(c), front = [...runs].filter((r) => r.w > 2.1).sort((p, q) => p.street - q.street || q.clear - p.clear)[0];
  for (const r of runs) { kit.use('cement', 0xc9c6bd, 1, c.seed); r.f.rect(0, r.w, -b.sunk, .12, .01); skin(c, r, .1, E, o.wall, o.dirt); if (r === front) { const m = r.w > 5.6 ? 2 : 1, w = Math.min(r.w / m - .35, 5); for (let i = 0; i < m; i++) { const u = r.w * (i + .5) / m; rollDoor(r.f, u - w / 2, u + w / 2, .02, E - .3, pick([0xb5b8b5, 0x9aa3a3, 0xd1ccbd, 0x6e5f55]), near, 0, c.seed); } } else if (r.w > 3 && rnd() < .5) row(c, r.f, .6, r.w - .6, 1.3, .6, SASH.silver, near, 4); }
  flatRoof(c, b.p, E, .1, o.trim);
}
function hut(c) {
  const { b, rnd, near, kit } = c, pick = (l) => l[Math.floor(rnd() * l.length)], E = Math.max(1.9, Math.min(2.6, b.h - .1)), wall = c.top = [pick(['spandrel', 'corrugated', 'spandrel']), pick([0x8f9a94, 0xb3ada0, 0x7c6b5b, 0x6f7f74, 0xc4c0b4])]; c.o = { trim: 0x85888a }; const runs = outline(c), front = [...runs].sort((p, q) => q.w * (q.clear > .8 ? 1 : .3) - p.w * (p.clear > .8 ? 1 : .3))[0];
  for (const r of runs) { skin(c, r, -.2, E, wall, 1.3); if (r === front && r.w > 1) { kit.use('smooth', shade(wall[1], .86), 1.2, 0); r.f.box(r.w * .12, r.w * .5, .1, E - .16, 0, .03); r.f.box(r.w * .5, r.w * .88, .1, E - .16, 0, .05); if (near) { kit.use('smooth', 0x44484a, .3, 0); r.f.box(r.w * .5 + .06, r.w * .5 + .1, E * .45, E * .55, .05, .08); } } } flatRoof(c, b.p, E, .06, 0x85888a);
}
function canopy(c) {
  const { b, near, kit } = c, H = Math.max(2.3, b.h), n = b.p.length; kit.use('seam', 0xa9adaa, .8, c.seed); kit.flat(b.p, c.y + H); kit.use('sheet', 0x8e9290, .5, 0); kit.flat(b.p, c.y + H - .14, false); for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, f = new Face(kit, [b.p[i], b.p[i + 1]], [b.p[j], b.p[j + 1]], c.y); kit.use('steel', 0x9a9e9d, .8, 0); f.rect(0, f.w, H - .16, H, 0); const m = Math.max(1, Math.round(f.w / 5)); for (let k = 0; k < m; k++) { const p = f.at(f.w * k / m, 0, -.15); kit.rod([p[0], c.y - .2, p[2]], [p[0], c.y + H - .1, p[2]], .055, .055, near ? 8 : 4, false); } }
}
// Halls of the shrine and temple: dark timber, white plaster, a deep roof.
function hall(c) {
  const { b, rnd, near, kit } = c, copper = rnd() < .5, o = c.o = { era: 'C', wall: ['plaster', 0xe9e3d3], sash: 0x4a3a2e, trim: 0x5b4636, tile: copper ? ['seam', 0x5f8676] : ['kawara', 0x565a5e], type: 'hip', slope: .55, eave: 1.15, gable: 1, soffit: 0x7a6048, dirt: .9, pipe: 0x4f4236, shutter: null }; c.top = o.wall; if (b.plan.skew > .16 || !b.plan.rects.length) return shed(c); const vols = volumes(c, o); vols.forEach((v) => { v.E = Math.min(v.E, Math.max(2.7, b.h * .52)); }); const runs = wallRuns(c, vols);
  for (const r of runs) { kit.use('stone', 0xb8b3a8, 1, 0); r.f.rect(r.a, r.b, -b.sunk, BASE, .05); skin(c, r, BASE, r.vol.E, o.wall, o.dirt); const m = Math.max(1, Math.round(r.w / 1.82)); kit.use('grain', 0x54402f, .8, 0); for (let i = 0; i <= m; i++) { const u = r.a + r.w * i / m; r.f.box(u - .08, u + .08, BASE, r.vol.E, 0, .07, false); } r.f.box(r.a, r.b, r.vol.E - .3, r.vol.E - .08, 0, .08); r.f.box(r.a, r.b, BASE, BASE + .16, 0, .08); if (r.clear > 1.5) for (let i = 0; i < m; i++) if ((i + Math.floor(c.seed)) % 3) { const u = r.a + r.w * i / m; kit.use('grain', 0x6a503b, .6, 0); r.f.rect(u + .1, u + r.w / m - .1, BASE + .2, r.vol.E - .35, .03); bars(r.f, u + .1, u + r.w / m - .1, BASE + .95, r.vol.E - .4, .045, 0x3f3025, .12, .45); } }
  for (const v of vols) roof(c, v, { ...o, type: v.main ? 'hip' : 'gable' }); void near;
}

const RAISE = { house, flats, block, office, shed, garage, hut, canopy, hall };
