// People on foot. They keep to the pavement or the edge of the street, go round poles and each other,
// wait at lights and bells, and look before stepping out.
import { Line, seeded } from './map.js';
import { KIND } from './surface.js';
import { streetward } from './extras.js';
import { TRAIN } from './signals.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), NEAR = [], POSTS = [], P = {}, Q = {}, W = {}, GATE = {}, YIELD = {};
const PAVED = new Set([KIND.pave, KIND.kerbLow, KIND.kerbMid]);
// Who is about: share, height, pace, and how carefully they look.
export const FOLK = [['man', .27, 1.71, 1.36], ['woman', .27, 1.58, 1.26], ['suit', .13, 1.72, 1.45], ['oldman', .1, 1.62, .92], ['oldwoman', .1, 1.49, .86], ['boy', .07, 1.32, 1.35], ['girl', .06, 1.3, 1.3]];

// ---- the net of ways on foot ----
export class Footways {
  constructor(T, S, X = null) {
    this.T = T; this.S = S; this.X = X; this.points = []; this.links = []; this.zebras = new Map(); const at = new Map(), key = (e, end, side) => e.i * 4 + end * 2 + (side > 0 ? 1 : 0), q = {};
    for (const e of T.edges) {
      if (e.square || e.length < 3) continue; const L = e.length, a = Math.min(Math.max(.6, e.trim[0]), L * .45), b = L - Math.min(Math.max(.6, e.trim[1]), L * .45), marks = e.zebra.map((z, j) => ({ s: clamp(z.s, a + .1, b - .1), j, light: z.light })).sort((p, q) => p.s - q.s);
      for (const side of [1, -1]) {
        const stops = [{ s: a, end: 0 }, ...marks, { s: b, end: 1 }]; let last = -1; for (const m of stops) { const o = this.#offset(e, side, m.s); e.line.smooth(m.s, q); const p = this.#point(q.x + q.tz * o, q.z - q.tx * o); if (m.end !== undefined) at.set(key(e, m.end, side), p); else (m.at ||= {})[side] = p; if (last >= 0) this.#link(last, p, { kind: 'walk', edge: e, side, s0: this.points[last].s, s1: m.s }); this.points[p].s = m.s; last = p; }
      }
      for (const m of marks) { const end = m.s < L / 2 ? 0 : 1, l = this.#link(m.at[1], m.at[-1], { kind: 'cross', edge: e, s: m.s, j: m.j, light: m.light, node: end ? e.b : e.a, end }); this.zebras.set(e.i * 16 + m.j, l); l.on = []; l.wait = []; }
      // A street without a crossing near its mouth is crossed there all the same, if it is a small one.
      if (e.width < 7 && e.rank < 3) for (const end of [0, 1]) if (!marks.some((m) => Math.abs(m.s - (end ? b : a)) < 13) && T.nodes[end ? e.b : e.a].ends.length > 1) this.#link(at.get(key(e, end, 1)), at.get(key(e, end, -1)), { kind: 'cross', edge: e, s: end ? b : a, j: -1, light: false, end });
    }
    // Round the corners, from each street to the next.
    for (const n of T.nodes) {
      const arms = n.ends.filter(([e]) => !e.square && e.length >= 3).map(([e, end]) => { e.line.at(end ? Math.max(0, e.length - 5) : Math.min(5, e.length), q); return { e, end, yaw: Math.atan2(q.x - n.x, q.z - n.z) }; }).sort((p, q) => p.yaw - q.yaw); if (!arms.length) continue;
      arms.forEach((p, i) => { const r = arms[(i + 1) % arms.length], x = at.get(key(p.e, p.end, p.end ? -1 : 1)), y = at.get(key(r.e, r.end, r.end ? 1 : -1)); if (x !== undefined && y !== undefined && x !== y) this.#link(x, y, { kind: arms.length === 1 ? 'cross' : 'corner', edge: p.e, s: p.end ? p.e.length : 0, j: -1, light: false, end: p.end }); });
    }
    this.walks = this.links.filter((l) => l.kind === 'walk' && l.length > 5);
  }
  #offset(e, side, s) { const half = side > 0 ? e.left : e.right; if (e.kerb) { e.line.smooth(s, Q); for (const d of [1.25, .9, 1.7]) if (PAVED.has(this.S.at(Q.x + Q.tz * side * (half + d), Q.z - Q.tx * side * (half + d)))) return side * (half + d); } return side * Math.max(.5, half - .27); }
  #point(x, z) { this.points.push({ x, z, links: [], s: 0 }); return this.points.length - 1; }
  #link(a, b, o) { const p = this.points[a], q = this.points[b], l = { i: this.links.length, a, b, on: null, wait: null, line: null, ...o }; l.length = o.kind === 'walk' ? Math.max(.3, Math.abs(o.s1 - o.s0)) : Math.max(.3, Math.hypot(q.x - p.x, q.z - p.z)); this.links.push(l); p.links.push(l); q.links.push(l); return l; }
  // The line people take, bent round poles and corners of walls. Worked out when somebody first walks there.
  line(l) {
    if (l.line) return l.line; const A = this.points[l.a], B = this.points[l.b], S = this.S, pts = [], n = Math.max(1, Math.ceil(l.length / 1)), base = [], shift = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) { const u = i / n; if (l.kind === 'walk') { const s = l.s0 + (l.s1 - l.s0) * u, o = this.#offset(l.edge, l.side, s); l.edge.line.smooth(s, P); base.push(P.x + P.tz * o, P.z - P.tx * o, P.tz * l.side, -P.tx * l.side); } else { const dx = B.x - A.x, dz = B.z - A.z, m = Math.hypot(dx, dz) || 1; base.push(A.x + dx * u, A.z + dz * u, dz / m, -dx / m); } }
    if (l.kind !== 'cross') for (let i = l.kind === 'walk' ? 0 : 1; i < n; i++) for (const d of [0, -.2, .2, -.4, .4, -.65, .65, -.95, -1.3]) if (this.#clear(base[4 * i] + base[4 * i + 2] * d, base[4 * i + 1] + base[4 * i + 3] * d)) { shift[i] = d; break; }
    for (let k = 0; k < 2; k++) for (let i = 1; i < n; i++) shift[i] = Math.abs(shift[i]) > .1 && k === 0 ? shift[i] : (shift[i - 1] + 2 * shift[i] + shift[i + 1]) / 4;
    for (let i = 0; i <= n; i++) pts.push(base[4 * i] + base[4 * i + 2] * shift[i], base[4 * i + 1] + base[4 * i + 3] * shift[i]); l.line = new Line(pts); l.length = l.line.length;
    for (const c of this.T.crossings) if (Math.min(Math.hypot(A.x - c.x, A.z - c.z), Math.hypot(B.x - c.x, B.z - c.z)) < 30) { const r = this.#rails(l, c); if (r) (l.rail ||= []).push(r); }
    return l.line;
  }
  // The stretch of this way on which nobody may stand while a train comes: within an arm's length of the rails, or between the bars.
  #rails(l, c) {
    const bar = (end, x, z) => { let s = null, m = 1e9; for (const a of this.X?.gear[c.i]?.arms || []) { const d = Math.hypot(a.at[0] - x, a.at[1] - z); if (a.end === end && d < m) { m = d; s = c.edge.line.locate(a.at[0], a.at[1], Q).s; } } return s; }; let lo = null, hi = 0;
    for (let s = 0; s <= l.length + .1; s += .2) { l.line.at(Math.min(s, l.length), P); const { x, z } = P; let inside = c.tracks.some((k) => this.T.tracks[k.track].locate(x, z, Q).d < TRAIN.width / 2 + .85); if (!inside && l.kind === 'walk' && l.edge === c.edge) { const at = c.edge.line.locate(x, z, Q).s, a = bar(0, x, z), b = bar(1, x, z); inside = a !== null && b !== null && at > a - .3 && at < b + .3; } if (inside) { lo ??= s; hi = s; } }
    return lo === null ? null : { i: c.i, s0: lo, s1: Math.min(hi, l.length) };
  }
  free(x, z) { return this.#clear(x, z); }
  #clear(x, z) { const S = this.S; for (const [a, b] of [[.26, 0], [-.26, 0], [0, .26], [0, -.26]]) if (S.wallAt(x + a, z + b)) return false; for (const p of S.postsNear(x, z, .8, POSTS)) if (!p.off && Math.hypot(p.x - x, p.z - z) < p.r + .3) return false; return true; }
}

export class Walkers {
  constructor(world, { seed = 23, count = 34 } = {}) { this.w = world; this.ways = new Footways(world.T, world.S, world.X); this.list = []; this.rnd = seeded(seed); this.want = count; this.ids = 0; this.spawnT = 0; this.tick = 0; }

  // ---- coming and going ----
  add(link, s, dir) {
    const r = this.rnd; let u = r(), f = FOLK[0]; for (f of FOLK) if ((u -= f[1]) <= 0) break; const c = { id: ++this.ids, folk: f[0], H: f[2] * (.96 + r() * .08), pace: f[3] * (.88 + r() * .26), look: r(), care: f[0] === 'boy' || f[0] === 'girl' ? .45 + r() * .4 : .75 + r() * .25, link, s, dir, off: 0, want: 0, v: 0, vx: 0, vz: 0, x: 0, z: 0, fx: 0, fz: 1, step: r() * 6, state: 'walk', next: null, waitT: 0, jam: 0, asked: 0, asker: 0, askGap: 0, askSide: 1, ax: 0, az: 0, need: 0, down: 0, dead: false, phase: Math.floor(r() * 10), px: 0, pz: 0 }; c.v = c.pace; this.ways.line(link); this.#pose(c, 1); c.ox = c.px; c.oz = c.pz; c.ofx = c.fx; c.ofz = c.fz; this.list.push(c); this.w.bodies.add(this.body(c, {})); return c;
  }
  // Somebody standing about, at a bus stop or outside a shop.
  stand(x, z, yaw) { const c = this.add(this.ways.walks[0], 0, 1); c.state = 'stand'; c.v = 0; c.px = c.ox = x; c.pz = c.oz = z; c.fx = c.ofx = Math.sin(yaw); c.fz = c.ofz = Math.cos(yaw); c.link = null; return c; }
  #place(near) {
    const e = this.w.eye, L = this.ways.walks; for (let k = 0; k < 14; k++) { const l = L[Math.floor(this.rnd() * L.length)], p = this.ways.points[l.a], d = Math.hypot(p.x - e.x, p.z - e.z); if (d > 150 || l.length < this.rnd() * 60) continue; this.ways.line(l); const s = 1 + this.rnd() * (l.length - 2); if (l.rail?.some((r) => s > r.s0 - 2 && s < r.s1 + 2)) continue; l.line.at(s, P); const q = Math.hypot(P.x - e.x, P.z - e.z); if (q > 140 || q < (near ? 9 : 26) || Math.max(Math.abs(P.x), Math.abs(P.z)) > this.w.T.view - 8 || !near && !this.w.traffic.hidden(P.x, P.z, 26) || this.w.bodies.near(P.x, P.z, 12, NEAR).some((b) => b.kind !== 'walker' && (Math.hypot(b.vx, b.vz) > .5 || Math.hypot(b.x - P.x, b.z - P.z) < b.hl + 1))) continue; return this.add(l, s, this.rnd() < .5 ? 1 : -1); } return null;
  }
  settle() { for (let i = 0; i < 260 && this.list.length < this.want; i++) this.#place(true); const S = this.w.S; for (const b of this.w.T.busStops) { const yaw = streetward(S, b.x, b.z) ?? b.yaw, t = Math.sin(yaw), u = Math.cos(yaw); let n = Math.floor(this.rnd() * 2.7); for (let i = 0; i < 7 && n > 0; i++) { const d = (i % 2 ? -1 : 1) * (.6 + Math.floor(i / 2) * .75), x = b.x + u * d - t * .35, z = b.z - t * d - u * .35; if (S.at(x, z) === KIND.road || S.at(x + t * .3, z + u * .3) === KIND.road || !this.ways.free(x, z)) continue; this.stand(x, z, yaw + (this.rnd() - .5) * .9); n--; } } }
  drop(c) { c.dead = true; this.#leave(c); }
  #leave(c) { const l = c.link, n = c.next; if (l?.on) { const i = l.on.indexOf(c); if (i >= 0) l.on.splice(i, 1); } for (const k of [l, n]) if (k?.wait) { const i = k.wait.indexOf(c); if (i >= 0) k.wait.splice(i, 1); } }
  fall(c, vx, vz) { this.#leave(c); c.state = 'down'; c.down = 1; c.vx = vx * 1.05; c.vz = vz * 1.05; c.fallT = 0; const s = Math.hypot(vx, vz) || 1; c.stay = s < 5 ? 4 + s * 1.6 : Infinity; c.away = [vx / s, vz / s]; }
  // Pushed aside by something slow: the place on the path moves along.
  nudge(c, nx, nz, pen) { c.px += nx * pen; c.pz += nz * pen; c.v = Math.min(c.v || 0, .3); if (!c.link || c.state !== 'walk') return; this.#heading(c, P); c.off = clamp(c.off + (nx * P.tz - nz * P.tx) * pen, -5, 5); c.s += (nx * P.tx + nz * P.tz) * pen * c.dir; }
  body(c, out) { out.x = c.px; out.z = c.pz; out.fx = c.fx; out.fz = c.fz; out.hl = .17; out.hw = .25; out.vx = c.vx; out.vz = c.vz; out.kind = 'walker'; out.who = c; return out; }

  recall(list) { this.list = list; for (const l of this.ways.zebras.values()) l.on.length = l.wait.length = 0; for (const c of list) if (c.state === 'walk') { if (c.link?.on) c.link.on.push(c); if (c.next?.wait && c.waitT > 0) c.next.wait.push(c); } }

  // ---- every 20 ms ----
  step(t, dt) {
    this.tick++; if ((this.spawnT -= dt) <= 0) { this.spawnT = .35; let n = 0; const e = this.w.eye; for (const c of this.list) { if (c.state === 'walk') n++; if (c.state === 'stand') continue; const d = Math.hypot(c.px - e.x, c.pz - e.z); if (d > 175 || d > 120 && this.rnd() < .02 && this.w.traffic.hidden(c.px, c.pz, 60)) this.drop(c); } if (n < this.want) this.#place(false); }
    for (const c of this.list) { if (c.dead) continue; c.ox = c.px; c.oz = c.pz; c.ofx = c.fx; c.ofz = c.fz; if (c.state === 'stand') continue; if (c.state === 'down') { this.#lie(c, dt); continue; } if ((this.tick + c.phase) % 8 === 0) this.#think(c, t, dt * 8); this.#move(c, dt); }
    let n = 0; for (const c of this.list) if (!c.dead) this.list[n++] = c; this.list.length = n;
  }
  #lie(c, dt) { c.fallT += dt; const v = Math.hypot(c.vx, c.vz), a = 4.6 * dt; if (v > a) { c.vx -= c.vx / v * a; c.vz -= c.vz / v * a; } else c.vx = c.vz = 0; const h = this.w.S.wallAt(c.px + c.vx * dt, c.pz + c.vz * dt); if (h) c.vx = c.vz = 0; c.px += c.vx * dt; c.pz += c.vz * dt; if (c.fallT > c.stay) { if (c.link) { c.link.line.locate(c.px, c.pz, P); c.s = P.s; c.off = clamp(P.off * c.dir, -1.5, 1.5); } c.down = 0; c.v = 0; c.state = c.link ? 'walk' : 'stand'; } }

  #ahead(c) { const l = c.link; return c.dir > 0 ? l.length - c.s : c.s; }
  #choose(c) { const at = c.dir > 0 ? c.link.b : c.link.a, p = this.ways.points[at]; let sum = 0; this.#heading(c, W); const list = p.links.filter((l) => l !== c.link && !(l.kind === 'cross' && l.edge.rank >= 3 && l.j < 0)); if (!list.length) return c.link; const k = list.map((l) => { const q = this.ways.points[l.a === at ? l.b : l.a], dx = q.x - p.x, dz = q.z - p.z, m = Math.hypot(dx, dz) || 1, straight = (dx * W.tx + dz * W.tz) / m; const w = (l.kind === 'cross' ? .7 : 1) * (.25 + (1 + straight) ** 2); sum += w; return w; }); let u = this.rnd() * sum; for (let i = 0; i < list.length; i++) if ((u -= k[i]) <= 0) return list[i]; return list[0]; }
  #heading(c, out) { c.link.line.at(clamp(c.s, 0, c.link.length), out); if (c.dir < 0) { out.tx = -out.tx; out.tz = -out.tz; } return out; }

  #think(c, t, dt) {
    const left = this.#ahead(c), l = c.link; let go = c.pace; if (l.kind === 'cross') go *= 1.14; if (!c.next && left < 4) c.next = this.#choose(c);
    if (c.next?.kind === 'cross' && l.kind !== 'cross' && left < 1.1) { const n = c.next; if (this.#mayCross(c, n, t)) { c.waitT = 0; } else { go = 0; c.waitT += dt; if (n.wait && !n.wait.includes(c)) n.wait.push(c); if (c.waitT > 30 && !n.light && this.rnd() < .02) { c.next = null; c.dir = -c.dir; this.#leave(c); } } }
    // Bells: nobody starts over the rails, and whoever is on them hurries.
    let on = false; if (l.rail) for (const r of l.rail) { const d = c.dir > 0 ? r.s0 - c.s : c.s - r.s1, g = this.w.railway.gate(r.i, t, GATE), shut = g.ringing || g.down > .05; if (c.s >= r.s0 && c.s <= r.s1) { on = true; if (g.ringing) go = Math.max(go, c.pace * 1.7); } else if (d > -.1 && d < 1.5 && shut) go = 0; }
    // The next way may begin on the rails already.
    if (!on && c.next && left < 1.3) { this.ways.line(c.next); if (c.next.rail) for (const r of c.next.rail) { const d = c.next.a === (c.dir > 0 ? l.b : l.a) ? r.s0 : c.next.length - r.s1, g = this.w.railway.gate(r.i, t, GATE); if (left + d < 1.3 && (g.ringing || g.down > .05)) go = 0; } }
    if (l.kind === 'cross' && l.light) { this.w.signals.walk(l.node, l.edge.i, l.end, t, W); if (W.state !== 'g') go = c.pace * 1.55; }
    // Make room for others: a step aside, to the left when meeting face to face.
    this.#heading(c, P); let want = 0, slow = 1, far = 1.1; for (const b of this.w.bodies.near(c.px + P.tx * 1.2, c.pz + P.tz * 1.2, 4.8, NEAR)) {
      if (b.who === c) continue; const dx = b.x - c.px, dz = b.z - c.pz, u = dx * P.tx + dz * P.tz, w = dx * P.tz - dz * P.tx, v = b.vx * P.tx + b.vz * P.tz;
      if (b.kind === 'walker') { if (u < -.1 || u > 2.4 || Math.abs(w) > .8 || v > c.pace * .8 && u > .7) continue; const meet = v < -.3; want = meet ? Math.max(want, .36) : w > 0 ? Math.min(want, -.42) : Math.max(want, .42); if (u < .5 && Math.abs(w) < .35 && !meet) slow = Math.min(slow, .35); continue; }
      if (Math.hypot(b.vx, b.vz) > .8) continue;
      // Round a vehicle that stands in the way, by its nearer end.
      const along = Math.abs(b.fx * P.tx + b.fz * P.tz), across = Math.abs(b.fx * P.tz - b.fz * P.tx), long = b.hl * along + b.hw * across, wide = b.hw * along + b.hl * across; if (u + long < -.1 || u - long > 2.8 || Math.abs(w) > wide + .5) continue;
      const l = c.off + w + wide + .42, r = c.off + w - wide - .42, side = (l - c.off) < (c.off - r) - (c.want > c.off ? .5 : 0) ? 1 : -1, first = side > 0 ? l : r, other = side > 0 ? r : l; want = this.#open(c, first) ? first : this.#open(c, other) ? other : c.off; far = 5; if (u + long > 0 && this.#bump(c, b)) { slow = 0; c.jam = (c.jam || 0) + dt; }
    }
    if (l.kind !== 'cross') { const s = this.#yield(c, t); if (s !== null) { if (s.off !== c.off) { want = s.off; far = 5; } if (s.stay) slow = 0; } }
    // Hemmed in: turn round.
    if (slow > 0) c.jam = Math.max(0, (c.jam || 0) - dt); else if (c.jam > 3.5) { c.jam = 0; c.dir = -c.dir; c.off = -c.off; want = -want; c.next = null; if (l.on && !l.on.includes(c)) l.on.push(c); }
    c.want = clamp(want, -far, far); c.round = far > 2; c.go = go * slow; if (l.kind === 'cross' && this.#danger(c)) c.go = 0;
  }
  // A vehicle on the move goes first where there is no pavement: step out of its path, never into it, and wait by the wall if there is no more room.
  #yield(c, t) {
    let out = null, soon = 9;
    // Drivers who mean to come this way have made it plain which side they need.
    if (c.asked > t) { const k = c.ax * P.tz - c.az * P.tx; if (Math.abs(k) > .35) { out = YIELD; out.off = c.off; out.stay = false; soon = 0; for (const u of [1, .6, .3]) { const to = c.off + clamp(c.need * u / k, -1.2, 1.2); if (this.#open(c, to)) { out.off = to; break; } } } }
    for (const b of this.w.bodies.near(c.px, c.pz, 17, NEAR)) {
      if (b.kind === 'walker') continue; const v = Math.hypot(b.vx, b.vz); if (v <= .8) continue; const ex = b.vx / v, ez = b.vz / v, dx = c.px - b.x, dz = c.pz - b.z, fore = dx * ex + dz * ez - b.hl, w = dx * ez - dz * ex, room = b.hw + .8 - Math.abs(w); if (fore < -2 * b.hl - .2 || fore > v * 2.4 + 1.5 || room <= 0 || fore / v > soon) continue;
      soon = fore / v; const with_ = ex * P.tx + ez * P.tz, away = Math.abs(w) > .12 ? Math.sign(w) : c.link.side ? Math.sign(c.link.side * c.dir * with_) || 1 : 1; out = YIELD; out.off = c.off; out.stay = false;
      // Going along with the vehicle or against it: aside. Across its path: wait for it, unless already in the middle of it.
      if (Math.abs(with_) > .4) { for (const k of [1, .65, .35]) { const to = c.off + clamp(room * k / with_, -1.3, 1.3) * away; if (this.#open(c, to)) { out.off = to; break; } } out.stay = room > .3 && fore < v * 1.5 + .8; }
      else { const to = (P.tx * ez - P.tz * ex) * -Math.sign(w || 1); out.stay = to > 0 && Math.abs(w) > b.hw + .1; }
    } return out;
  }
  // Would another step end against this vehicle? Someone already touching it may still walk away from it.
  #bump(c, b) { const gap = (x, z) => { const dx = x - b.x, dz = z - b.z, u = Math.abs(dx * b.fx + dz * b.fz) - b.hl, w = Math.abs(dx * b.fz - dz * b.fx) - b.hw; return Math.max(u, w) < 0 ? Math.max(u, w) : Math.hypot(Math.max(0, u), Math.max(0, w)); }, d = gap(c.px + P.tx * .4, c.pz + P.tz * .4); return d < .3 && d < gap(c.px, c.pz) - .02; }
  // Is there ground to walk on that far to the side?
  #open(c, off) { const x = P.x + P.tz * off, z = P.z - P.tx * off; for (let k = 1; k <= 3; k++) { const a = c.off + (off - c.off) * k / 3, h = this.w.S.wallAt(P.x + P.tz * a, P.z - P.tx * a); if (h) return false; } return !this.w.S.postsNear(x, z, 1, POSTS).some((p) => Math.hypot(p.x - x, p.z - z) < p.r + .3); }
  // Somebody stepping onto a crossing still stops for a car that plainly will not.
  #danger(c) { this.#heading(c, P); for (const b of this.w.bodies.near(c.px, c.pz, 14, NEAR)) { if (b.kind === 'walker') continue; const v = Math.hypot(b.vx, b.vz); if (v < 1.4) continue; const dx = c.px + P.tx * .8 - b.x, dz = c.pz + P.tz * .8 - b.z, u = (dx * b.vx + dz * b.vz) / v - b.hl, w = Math.abs(dx * b.vz - dz * b.vx) / v; if (u > 0 && u < v * v / 7 + .6 && u / v < 1.4 && w < b.hw + .75 && w > b.hw * .4) return true; } return false; }
  #mayCross(c, l, t) {
    if (l.light) { const s = this.w.signals.walk(l.node, l.edge.i, l.end, t, W); return !s || s.state === 'g' && s.left > 2.5; }
    const e = l.edge, need = l.length / (c.pace * 1.14) + (l.j >= 0 ? .4 : 1.6) * c.care; e.line.smooth(l.s, P); for (const b of this.w.bodies.near(P.x, P.z, 62, NEAR)) {
      if (b.kind === 'walker' || b.kind === 'parked' || b.kind === 'wreck') continue; const v = Math.hypot(b.vx, b.vz); if (v < .35) continue; const dx = P.x - b.x, dz = P.z - b.z, u = (dx * b.vx + dz * b.vz) / v - b.hl, w = Math.abs(dx * b.vz - dz * b.vx) / v; if (u < -1 || w > e.width / 2 + 1.5 + u * .12) continue; const q = b.who, slows = q && q.a !== undefined ? q.a < -.6 : b.slows; if (l.j >= 0 && slows && u > v * v / 5) continue; if (u / v < need) return false;
    } return true;
  }

  #move(c, dt) {
    const go = c.go ?? c.pace; c.v += clamp(go - c.v, -4 * dt, 2.2 * dt); c.s += c.v * c.dir * dt; c.off += c.round ? clamp(c.want - c.off, -1.1 * dt, 1.1 * dt) : clamp(c.want - c.off, -.6 * dt, .6 * dt) * Math.min(1, c.v + .2); c.step += c.v * dt;
    if (this.#ahead(c) <= 0) {
      const n = c.next && c.next !== c.link ? c.next : null; if (!n) { c.dir = -c.dir; c.s = clamp(c.s, 0, c.link.length); c.next = null; } else {
        if (n.kind === 'cross' && c.link.kind !== 'cross' && !(c.go > 0)) { c.s = clamp(c.s, 0, c.link.length); c.v = 0; } else { const at = c.dir > 0 ? c.link.b : c.link.a; this.#leave(c); this.ways.line(n); c.link = n; c.dir = n.a === at ? 1 : -1; c.s = c.dir > 0 ? 0 : n.length; c.next = null; c.state = 'walk'; if (n.on) n.on.push(c); }
      }
    }
    this.#pose(c, dt);
  }
  #pose(c, dt) {
    this.#heading(c, P); const x = P.x + P.tz * c.off, z = P.z - P.tx * c.off; if (dt >= 1) { c.px = x; c.pz = z; c.fx = P.tx; c.fz = P.tz; return; }
    // Corners are walked round, not turned on the spot.
    const k = Math.min(1, dt * 5), nx = c.px + (x - c.px) * k * 1.6, nz = c.pz + (z - c.pz) * k * 1.6; c.vx = (nx - c.px) / dt; c.vz = (nz - c.pz) / dt; c.px = nx; c.pz = nz; const v = Math.hypot(c.vx, c.vz); let tx = P.tx, tz = P.tz; if (c.go === 0 && c.next?.kind === 'cross') { const p = this.ways.points[c.dir > 0 ? c.link.b : c.link.a], q = this.ways.points[c.next.a === (c.dir > 0 ? c.link.b : c.link.a) ? c.next.b : c.next.a], m = Math.hypot(q.x - p.x, q.z - p.z) || 1; tx = (q.x - p.x) / m; tz = (q.z - p.z) / m; } else if (v > .3) { tx = c.vx / v; tz = c.vz / v; }
    c.fx += (tx - c.fx) * k; c.fz += (tz - c.fz) * k; const m = Math.hypot(c.fx, c.fz) || 1; c.fx /= m; c.fz /= m;
  }

  // ---- asked by drivers ----
  // Must this driver stop for zebra `j` of `edge`? `lane` is his line's offset from the middle, d the distance left.
  blocks(edge, j, lane, c, d, light) {
    const l = this.ways.zebras.get(edge.i * 16 + j); if (!l) return false; const can = d > c.v * c.v / 7 - .5;
    for (const p of l.on) { const w = l.length, o = w / 2 - p.s, away = (o - lane) * (p.dir > 0 ? -1 : 1); if (away < c.W / 2 + .9 && away > -(w * .5 + 1.5) && can) return true; }
    if (!light && can && d > c.v * c.v / 5 && (c.who % 100) / 100 < (c.calm * .5 + .5) * this.w.mood.yield) for (const p of l.wait) if (p.waitT > .2) return true;
    return false;
  }
}
