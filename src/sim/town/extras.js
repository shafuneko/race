// Street details that follow from the map: where they stand and what the car can hit.
import { inside, seeded } from './map.js';
import { KIND } from './surface.js';
import { SHAPES, parkedKind } from './vehicles.js';

const dir = (yaw) => [Math.sin(yaw), Math.cos(yaw)], ONSTREET = new Set([KIND.road, KIND.pave, KIND.kerbLow, KIND.kerbMid, KIND.deck]);

// Which way the street lies from a point on the edge of a plot.
export function streetward(S, x, z) { let ax = 0, az = 0; for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); for (const r of [.8, 1.6, 2.6]) if (ONSTREET.has(S.at(x + c * r, z + s * r))) { ax += c; az += s; } } return Math.hypot(ax, az) > .5 ? Math.atan2(ax, az) : null; }

// Posts and bars of the level crossings, one side at a time. `a` counts to the left of the road's axis, `b` towards the rails.
function crossingGear(c, S, T) {
  const e = c.edge, line = e.line, q = {}, out = { c, posts: [], arms: [] }, wide = e.left + e.right > 5.6, ROAD = new Set([KIND.road, KIND.deck]), bare = (x, z) => { for (let i = 0; i < 12; i++) if (ROAD.has(S.at(x + Math.cos(i / 12 * 6.2832) * .42, z + Math.sin(i / 12 * 6.2832) * .42))) return false; return !ROAD.has(S.at(x, z)) && S.wallAt(x, z)?.wall.tag !== 'building' && T.tracks.every((t) => t.locate(x, z, {}).d > 2.3); };
  for (const [end, s, way] of [[0, c.s[0] - .9, 1], [1, c.s[1] + .9, -1]]) {
    line.smooth(s, q); const t = [q.tx * way, q.tz * way], l = [t[1], -t[0]], L = way > 0 ? e.left : e.right, R = way > 0 ? e.right : e.left, P = (a, b) => [q.x + l[0] * a + t[0] * b, q.z + l[1] * a + t[1] * b], yaw = Math.atan2(-t[0], -t[1]);
    // Where streets meet right at the rails the road is wider than its lanes: the gear stands beyond its edge.
    const place = (sgn, half) => { let best = [half + 1.15, -.2], cost = 1e9; for (let a = half + .75; a < half + 6.5; a += .2) for (let b = -2.6; b < 2.7; b += .2) { const k = Math.abs(a - half - 1.15) + Math.abs(b + .2) * 1.3; if (k < cost && bare(...P(sgn * a, b)) && bare(...P(sgn * (a - .45), b + .2))) { cost = k; best = [a, b]; } } return best; };
    const set = (sgn, half, main) => { const [a, b] = place(sgn, half); out.posts.push({ at: P(sgn * a, b), yaw, end, main }); out.arms.push({ at: P(sgn * (a - .53), b + .2), to: [-l[0] * sgn, -l[1] * sgn], length: wide ? a - .8 : a - .75 + R, late: !main, yaw, end }); }; set(1, L, true); if (wide) set(-1, R, false);
  }
  return out;
}

// Portals that carry the overhead line over both tracks.
function masts(T, S) {
  const out = [], [A, B] = T.tracks, q = {}, r = {}, R = T.view - 4, near = (x, z) => T.crossings.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < 70);
  for (let s = 20; s < A.length; s += 42) { let d = s; A.smooth(d, q); if (near(q.x, q.z)) { d += 13; A.smooth(d, q); } if (Math.abs(q.x) > R || Math.abs(q.z) > R) continue; B.locate(q.x, q.z, r); const side = r.off * (r.tx * q.tx + r.tz * q.tz) > 0 ? -1 : 1; out.push({ x: q.x, z: q.z, s: d, tx: q.tx, tz: q.tz, side, gap: r.d, y: S.terrain(q.x, q.z).y }); } return out;
}

// Convex mirrors across blind T-junctions, turned towards the side street.
function mirrors(T, S) {
  const out = [], rnd = seeded(41), q = {}; for (const n of T.nodes) {
    if (n.signal || n.ends.length !== 3) continue; const d = n.ends.map(([e, end]) => { e.line.at(end ? e.length - 4 : 4, q); const x = q.x - n.x, z = q.z - n.z, l = Math.hypot(x, z) || 1; return [x / l, z / l]; }); let best = -2, m = 0; for (let i = 0; i < 3; i++) { const a = d[(i + 1) % 3], b = d[(i + 2) % 3], k = -(a[0] * b[0] + a[1] * b[1]); if (k > best) { best = k; m = i; } } const take = rnd();
    if (best < .82 || take > .62) continue; const [e] = n.ends[m], [dx, dz] = d[m]; if (Math.max(...n.ends.map(([x]) => x.width)) > 8.5 || e.width > 6.5) continue;
    // Only where walls hide the cross street.
    const px = n.x + dx * 7, pz = n.z + dz * 7, blind = [1, -1].filter((s) => { const tx = n.x - dz * s * 11 - px, tz = n.z + dx * s * 11 - pz, l = Math.hypot(tx, tz); return S.ray(px, pz, tx / l, tz / l, l) < l - 1; }).length; if (!blind) continue;
    let r = 1.5; while (r < 7 && ONSTREET.has(S.at(n.x - dx * r, n.z - dz * r))) r += .1; r += .14; const x = n.x - dx * r, z = n.z - dz * r; if (r > 6.5 || S.wallAt(x, z)?.wall.tag === 'building' || S.postsNear(x, z, 3).some((p) => Math.hypot(p.x - x, p.z - z) < .5 + p.r)) continue;
    const yaw = Math.atan2(dx, dz); out.push({ x, z, yaws: blind > 1 || rnd() < .5 ? [yaw - .5, yaw + .5] : [yaw + (rnd() < .5 ? .5 : -.5)] });
  } return out;
}

// Vending machines against walls that face the street.
function vending(T, S) {
  const out = [], rnd = seeded(77), shop = new Map(T.shops.map((s) => [s.building, s.kind])), chance = { mart: .9, laundry: .9, izakaya: .3, garage: .8, game: .9, shop: .5, school: .3 };
  const place = (x, z, yaw, count) => { const [fx, fz] = dir(yaw), v = Math.floor(rnd() * 3); let done = 0; for (let i = 0; i < count; i++) { const u = (i - (count - 1) / 2) * 1.04, px = x + fz * u, pz = z - fx * u; if (ONSTREET.has(S.at(px + fx * .3, pz + fz * .3)) || S.postsNear(px, pz, 3).some((p) => Math.hypot(p.x - px, p.z - pz) < .6 + p.r) || T.cars.some((c) => Math.hypot(c.x - px - fx, c.z - pz - fz) < 2.4)) continue; out.push({ x: px, z: pz, yaw, v: v + i }); S.addPost(px - fz * .22, pz + fx * .22, .36, 'vending'); S.addPost(px + fz * .22, pz - fx * .22, .36, 'vending'); done++; } return done; };
  for (const t of T.things) if (t.kind === 'vend') { const yaw = streetward(S, t.x, t.z) ?? 0; place(t.x, t.z, yaw, 2); }
  for (const b of T.buildings) {
    if (b.annex || b.bridge || b.open) continue; const p = chance[shop.get(b.i)] ?? (b.use === 1 ? .16 : b.use === 9 || b.use === 8 ? .3 : b.use === 0 ? .012 : .05), hit = rnd() < p, side = rnd() < .5; if (!hit) continue; const r = b.p, n = r.length; let best = -1, len = 0; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]), k = i / 2; if (b.street[k] < 7 && b.street[k] > .9 && b.clear[k] > 1.4 && l > 4 && l > len) { len = l; best = i; } } if (best < 0) continue;
    const j = (best + 2) % n, ax = r[best], az = r[best + 1], tx = (r[j] - ax) / len, tz = (r[j + 1] - az) / len, yaw = Math.atan2(-tz, tx), count = len > 7 && rnd() < .6 ? 2 : 1, at = side ? .62 + count * .52 : len - .62 - count * .52; place(ax + tx * at - tz * .5, az + tz * at + tx * .5, yaw, count);
  } return out;
}

// Pillars beside the paths of houses.
function gates(T, S) {
  const out = []; T.plots.forEach((p, i) => { if (!p.gate) return; const b = T.buildings[p.building]; if (!b || b.use > 1) return; const yaw = streetward(S, p.gate.x, p.gate.z); if (yaw === null) return; const rnd = seeded(i * 97 + 11), modern = rnd() < .55, w = modern ? .5 + rnd() * .5 : .26, first = rnd() < .5 ? -1 : 1, [fx, fz] = dir(yaw);
    for (const s of [first, -first]) { const u = s * (.75 + w / 2), x = p.gate.x + fz * u - fx * .21, z = p.gate.z - fx * u - fz * .21; if (inside(b.p, x, z) || ONSTREET.has(S.at(x, z)) || T.cars.some((c) => Math.abs(c.x - x) + Math.abs(c.z - z) < 1.9)) continue; out.push({ x: p.gate.x, z: p.gate.z, yaw, seed: i, u, w, modern }); S.addPost(x, z, Math.max(.13, w / 2 - .06), 'gate'); break; }
  }); return out;
}

// Cars standing on private ground and in car parks. Each is a solid box until something moves it.
function parked(T, S) {
  return T.cars.map((c, i) => { const rnd = seeded(c.seed * 3 + 17), kind = parkedKind(rnd()), s = SHAPES[kind], [fx, fz] = dir(c.yaw), l = s.L / 2 - .06, w = s.W / 2 - .03, p = [[l, w], [l, -w], [-l, -w], [-l, w]].flatMap(([a, b]) => [c.x + fx * a + fz * b, c.z + fz * a - fx * b]), from = S.walls.length, first = S.posts.length; S.addRing(p, 0, 'parked'); return { i, x: c.x, z: c.z, yaw: c.yaw, kind, tint: rnd(), walls: S.walls.slice(from), posts: S.posts.slice(first) }; });
}

export function extras(T, S) {
  const X = {}; X.gear = T.crossings.map((c) => crossingGear(c, S, T)); X.masts = masts(T, S);
  for (const g of X.gear) { for (const p of g.posts) { S.addPost(p.at[0], p.at[1], .07, 'crossing'); const [fx, fz] = dir(p.yaw); S.addPost(p.at[0] - fx * .35, p.at[1] - fz * .35, .24, 'crossing'); } for (const a of g.arms) S.addPost(a.at[0], a.at[1], .22, 'crossing'); }
  for (const m of X.masts) { const l = [m.tz * m.side, -m.tx * m.side]; for (const a of [-2.7, m.gap + 2.7]) S.addPost(m.x + l[0] * a, m.z + l[1] * a, .17, 'mast'); }
  X.mirrors = mirrors(T, S); for (const m of X.mirrors) S.addPost(m.x, m.z, .045, 'mirror'); X.gates = gates(T, S); X.vending = vending(T, S);
  X.things = T.things.filter((t) => t.kind !== 'vend').map((t) => { const yaw = streetward(S, t.x, t.z) ?? 0; if (t.kind !== 'cycles') S.addPost(t.x, t.z, { post: .3, phone: .5, clock: .07, taxi: .04, bench: .5 }[t.kind] || .1, t.kind); return { ...t, yaw }; });
  X.parked = parked(T, S); S.seal(); return X;
}
