// The town file (pipeline/town/build.py) unpacked into metres.
// Frame: x east, y up, z south. A heading `yaw` points along (sin yaw, cos yaw) in (x, z),
// and the left of a direction t is (t.z, -t.x), as for a car.

export function unpack(a) {
  const out = new Float64Array(a.length); let x = 0, z = 0;
  for (let i = 0; i < a.length; i += 2) { x += a[i]; z += a[i + 1]; out[i] = x / 100; out[i + 1] = z / 100; }
  return out;
}

// A polyline addressed by distance.
export class Line {
  constructor(pts) {
    const p = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) if (Math.hypot(pts[i] - p[p.length - 2], pts[i + 1] - p[p.length - 1]) > .01) p.push(pts[i], pts[i + 1]);
    if (p.length < 4) p.push(p[0] + .01, p[1]);
    this.p = Float64Array.from(p); this.n = p.length / 2; this.s = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) this.s[i] = this.s[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
    this.length = this.s[this.n - 1];
  }
  index(s) { const S = this.s; let a = 0, b = this.n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; } return a; }
  // Point and unit direction. Extends in a straight line past either end.
  at(s, out = {}) {
    const i = this.index(s), p = this.p, d = this.s[i + 1] - this.s[i], u = (s - this.s[i]) / d;
    const ax = p[2 * i], az = p[2 * i + 1], tx = (p[2 * i + 2] - ax) / d, tz = (p[2 * i + 3] - az) / d;
    out.x = ax + tx * u * d; out.z = az + tz * u * d; out.tx = tx; out.tz = tz; return out;
  }
  // Direction averaged over a short span, so that corners turn gradually.
  smooth(s, out = {}, span = 1.5) {
    this.at(s, out); const L = this.length, a = this.at(Math.max(0, s - span), A), b = this.at(Math.min(L, s + span), B);
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz); if (l > 1e-6) { out.tx = tx / l; out.tz = tz / l; } return out;
  }
  // Nearest point: distance along, signed offset (left positive) and distance.
  locate(x, z, out = {}) {
    const p = this.p; let best = Infinity;
    for (let i = 0; i < this.n - 1; i++) {
      const ax = p[2 * i], az = p[2 * i + 1], dx = p[2 * i + 2] - ax, dz = p[2 * i + 3] - az, l2 = dx * dx + dz * dz;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), ex = x - ax - dx * u, ez = z - az - dz * u, d = ex * ex + ez * ez;
      if (d < best) { best = d; const l = Math.sqrt(l2); out.s = this.s[i] + u * l; out.off = (ex * dz - ez * dx) / l; out.tx = dx / l; out.tz = dz / l; }
    }
    out.d = Math.sqrt(best); return out;
  }
  offset(d, s0 = 0, s1 = this.length, step = 2) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), out = [], q = {};
    for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, v = typeof d === 'function' ? d(s) : d; this.smooth(s, q); out.push(q.x + q.tz * v, q.z - q.tx * v); }
    return out;
  }
}
const A = {}, B = {};

const bytes = (text) => { const s = atob(text), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
const shapes = (list) => list.map((rings) => rings.map(unpack));
const m = (v) => v / 100;

export function readTown(raw) {
  const T = { id: raw.id, half: raw.half, view: raw.view, datum: raw.datum, credit: raw.credit, raw };
  const g = raw.ground, u = bytes(g.cm), v = new DataView(u.buffer), n = g.n, h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = v.getInt16(i * 2, true) / 100;
  T.ground = { n, step: m(g.step), from: m(g.from), h };
  T.drive = shapes(raw.drive); T.road = shapes(raw.road); T.pave = shapes(raw.pave); T.railLand = shapes(raw.railLand); T.paths = shapes(raw.paths);
  T.zones = raw.zones.map(([kind, list]) => ({ kind, shapes: shapes(list) }));
  T.kerbs = raw.kerbs.map((p) => new Line(unpack(p)));
  T.lowered = raw.lowered.map(([x, z, yaw, half]) => ({ x: m(x), z: m(z), yaw: yaw / 1000, half: m(half) }));
  T.nodes = raw.nodes.map(([x, z, signal, name, through], i) => ({ i, x: m(x), z: m(z), signal: !!signal, name, through, ends: [] }));
  T.edges = raw.edges.map((e, i) => {
    const line = new Line(unpack(e.p));
    return { i, a: e.a, b: e.b, line, length: line.length, width: m(e.w), left: m(e.h[0]), right: m(e.h[1]), lanes: e.n.map(m), limit: e.v, rank: e.r, trim: e.t.map(m),
      zebra: e.c.map(([s, light]) => ({ s: m(s), light: !!light })), way: e.way, oneway: !!e.one, square: !!e.sq, kerb: !!e.kerb, pocket: e.pocket ? { end: e.pocket[0], length: m(e.pocket[1]), taper: m(e.pocket[2]) } : null, stop: [null, null], rail: null };
  });
  for (const e of T.edges) { T.nodes[e.a].ends.push([e, 0]); T.nodes[e.b].ends.push([e, 1]); }
  for (const [i, end, d, light, painted] of raw.stops) T.edges[i].stop[end] = { d: m(d), signal: !!light, painted: !!painted };
  T.heads = raw.heads.map(([node, edge, end, x, z, face, arm, side]) => ({ node, edge, end, x: m(x), z: m(z), face: face / 1000, arm: m(arm), side: side / 1000 }));
  T.walkers = raw.walkers.map(([node, edge, end, x, z, face]) => ({ node, edge, end, x: m(x), z: m(z), face: face / 1000 }));
  T.tracks = raw.tracks.map((p) => new Line(unpack(p)));
  T.crossings = raw.crossings.map((c, i) => { const x = { i, edge: T.edges[c.e], s: c.s.map(m), tracks: c.k.map(([k, s]) => ({ track: k, s: m(s) })) }; (x.edge.rail ||= []).push(x); const q = x.edge.line.smooth((x.s[0] + x.s[1]) / 2); x.x = q.x; x.z = q.z; x.tx = q.tx; x.tz = q.tz; return x; });
  T.railFence = raw.railFence.map((p) => new Line(unpack(p))); T.platforms = raw.platforms.map(unpack);
  T.buildings = raw.buildings.map((b, i) => ({ i, p: unpack(b.p), h: m(b.h), floors: b.s, use: b.u, fire: b.f, street: b.d.map((v) => v / 10), clear: b.c.map((v) => v / 10), annex: !!(b.x & 1), bridge: !!(b.x & 2), open: !!(b.x & 4), plot: b.q }));
  T.far = raw.far.map(([p, h]) => ({ p: unpack(p), h: m(h) }));
  T.plots = raw.plots.map(([p, b, floor, gate, paved]) => ({ p: unpack(p), building: b, floor, gate: gate ? { x: m(gate[0]), z: m(gate[1]) } : null, paved: paved.map(unpack) }));
  T.fences = raw.fences.map(([kind, seed, p]) => ({ kind, seed, line: new Line(unpack(p)) }));
  T.sides = raw.sides.map(([seed, p]) => ({ seed, line: new Line(unpack(p)) }));
  T.cars = raw.cars.map(([x, z, yaw, seed, lot]) => ({ x: m(x), z: m(z), yaw: yaw / 1000, seed, lot: !!lot }));
  T.ports = raw.ports.map(([x, z, yaw, w, k]) => ({ x: m(x), z: m(z), yaw: yaw / 1000, w: m(w), k }));
  T.bays = raw.bays.map(([x, z, along, inward]) => ({ x: m(x), z: m(z), along: along / 1000, inward: inward / 1000 }));
  T.trees = raw.trees.map(([x, z, v, r]) => ({ x: m(x), z: m(z), v: m(v), r: m(r) })); T.shrubs = raw.shrubs.map(([x, z, v, r]) => ({ x: m(x), z: m(z), v: m(v), r: m(r) }));
  T.wood = raw.wood.map(([x, z, v, deep]) => ({ x: m(x), z: m(z), v: m(v), deep: !!deep })); T.avenue = raw.avenue.map(([x, z, v]) => ({ x: m(x), z: m(z), v: m(v) }));
  T.hedges = raw.hedges.map((p) => new Line(unpack(p))); T.guard = raw.guard.map((p) => new Line(unpack(p)));
  T.poles = raw.poles.map(([x, z, yaw, hh, f, out], i) => ({ i, x: m(x), z: m(z), yaw: yaw / 1000, h: m(hh), gear: !!(f & 1), lamp: !!(f & 2), out: out / 1000 }));
  T.wires = raw.wires; T.drops = raw.drops.map(([pole, x, z, hh]) => ({ pole, x: m(x), z: m(z), h: m(hh) }));
  T.signs = raw.signs.map(([kind, x, z, yaw, hh]) => ({ kind, x: m(x), z: m(z), yaw: yaw / 1000, h: m(hh) }));
  T.busStops = raw.busStops.map(([x, z, yaw, name]) => ({ x: m(x), z: m(z), yaw: yaw / 1000, name })); T.lamps = raw.lamps.map(([x, z, yaw]) => ({ x: m(x), z: m(z), yaw: yaw / 1000 }));
  T.shops = raw.shops.map(([building, kind, x, z]) => ({ building, kind, x: m(x), z: m(z) })); T.things = raw.things.map(([kind, x, z]) => ({ kind, x: m(x), z: m(z) }));
  T.footbridge = { deck: unpack(raw.footbridge.deck), stairs: raw.footbridge.stairs.map(unpack) }; T.station = { passage: unpack(raw.station.passage), stairs: raw.station.stairs.map(unpack) };
  return T;
}

// Points inside a ring, even-odd rule.
export function inside(ring, x, z) {
  let c = false;
  for (let i = 0, n = ring.length, j = n - 2; i < n; j = i, i += 2) { const zi = ring[i + 1], zj = ring[j + 1]; if ((zi > z) !== (zj > z) && x < (ring[j] - ring[i]) * (z - zi) / (zj - zi) + ring[i]) c = !c; }
  return c;
}

export function ringArea(r) { let a = 0; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; }

// A repeatable generator, so that a seed always describes the same house.
export function seeded(seed) { let a = seed >>> 0 || 1; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
