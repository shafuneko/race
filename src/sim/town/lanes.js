// Lanes and the turns that join them. Every lane is a line in its own direction of travel; every turn knows
// which other turns it crosses and whether it has to give way to them.
import { Line } from './map.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), Q = {}, R = {};
export const STRAIGHT = 0, LEFT = 1, RIGHT = 2;

// Streets wide enough for two cars to pass, and one-way streets a car fits into.
export const carStreet = (e) => !e.square && (e.width >= 5.2 || e.oneway && e.width >= 3.4 || e.lanes.length > 1);

export class Lanes {
  // With the surface S, lanes keep clear of poles and walls, and streets too tight for a car are left alone.
  constructor(T, S = null) {
    this.town = T; this.ground = S; this.lanes = []; this.turns = []; this.at = new Map();
    for (const e of T.edges) for (const dir of [0, 1]) { if (e.oneway && dir) continue; e.lanes.forEach((o, k) => this.#lane(e, dir, k, o)); }
    for (const n of T.nodes) this.#join(n);
    for (const n of T.nodes) this.#conflicts(n);
    // A level crossing right round the corner leaves no room to stop in front of it: the turn waits for it instead.
    for (const t of this.turns) { t.gate = null; if (t.way !== STRAIGHT) for (const r of t.to.rail) if (r.stop - t.enter < -.3) t.gate = { i: r.i, end: t.length + r.s1 - t.enter }; }
    // Through traffic keeps to streets that lead on, or out of the map.
    const out = (n) => Math.max(Math.abs(T.nodes[n].x), Math.abs(T.nodes[n].z)) > T.half - 2; for (const l of this.lanes) l.open = l.car; for (let more = true; more;) { more = false; for (const l of this.lanes) if (l.open && !out(l.to) && !l.next.some((t) => t.car && t.to.open)) { l.open = false; more = true; } }
    // A through route needs an entrance as well as an exit. Do not spawn
    // traffic out of landlocked alleys in the residential district.
    for (let more = true; more;) {
      more = false;
      for (const l of this.lanes) if (l.open && !out(l.from) && !l.prev.some(t => t.car && t.from.open)) {
        l.open = false;
        more = true;
      }
    }
    for (const l of this.lanes) { l.edgeOut = out(l.to); l.edgeIn = out(l.from); l.ride = !l.edge.square; }
    // The same for cyclists, who turn left or go straight on.
    for (let more = true; more;) { more = false; for (const l of this.lanes) if (l.ride && !out(l.to) && !l.next.some((t) => t.way !== RIGHT && t.to.ride)) { l.ride = false; more = true; } }
  }
  of(e, dir, k = 0) { return this.at.get(e.i * 8 + dir * 4 + k); }

  #lane(e, dir, k, o) {
    const L = e.length, s0 = Math.min(e.trim[dir], L * .46), s1 = L - Math.min(e.trim[1 - dir], L * .46), narrow = e.width < 4.6 && !e.oneway, side = dir ? -1 : 1, p = [], n = Math.max(1, Math.ceil((s1 - s0) / 2));
    // Where a right-turn pocket opens in the middle, the lanes on both sides move over towards the kerb.
    const shift = (s) => { const q = e.pocket; if (!q) return 0; const d = (q.end ? 0 : 1) === dir ? L - s : s; return 1.15 * Math.max(0, Math.min(1, (q.length + q.taper - d) / q.taper)); };
    for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, u = dir ? L - s : s; e.line.smooth(u, Q); const off = side * (narrow ? Math.min(o, .25) : o + shift(s)); p.push(Q.x + Q.tz * off, Q.z - Q.tx * off); }
    const free = this.ground && !e.square ? this.#clear(p) : null, line = new Line(p), end = 1 - dir, scale = line.length / Math.max(.01, s1 - s0), on = (u) => ((dir ? L - u : u) - s0) * scale, half = dir ? e.right : e.left, inner = e.lanes.length > 1 ? (k ? 1.4 : 1.45) : o;
    const lane = { i: this.lanes.length, edge: e, dir, k, off: o, line, length: line.length, limit: e.limit / 3.6, rank: e.rank, car: carStreet(e) && (!free || free.least > .8), from: dir ? e.b : e.a, to: dir ? e.a : e.b, next: [], prev: [], turn: false, stop: null, kind: null, outer: k === e.lanes.length - 1,
      // Room on either side of the lane's line, to the kerb or edge line and to the centre.
      room: [Math.max(.6, Math.min(half - o - (e.kerb ? .35 : .1), free ? free.left : 9)), Math.max(.6, inner)], pocket: e.pocket && (e.pocket.end ? 0 : 1) === dir ? { from: line.length - e.pocket.length, shift: 2.8 } : null };
    const st = e.stop[end]; if (st) { lane.stop = Math.max(.5, on(end ? L - st.d : st.d)); lane.kind = st.signal ? 'signal' : 'stop'; lane.painted = st.painted; }
    lane.zebra = e.zebra.map((z, j) => ({ e, j, s: on(z.s), light: z.light })).filter((z) => z.s > -1 && z.s < line.length + 1).sort((a, b) => a.s - b.s);
    lane.rail = (e.rail || []).map((c) => { const a = on(c.s[dir ? 1 : 0]), b = on(c.s[dir ? 0 : 1]); return { i: c.i, s0: a, s1: b, stop: a - 2.4 }; });
    this.lanes.push(lane); this.at.set(e.i * 8 + dir * 4 + k, lane);
  }

  // Shifts the points of a lane sideways, gently, so that a car fits past whatever stands beside it.
  #clear(p) {
    const S = this.ground, raw = new Line(p), n = p.length / 2, step = 1, m = Math.max(2, Math.ceil(raw.length / step) + 1), at = [], need = new Float64Array(m), G = {}; let least = 9, left = 9;
    for (let i = 0; i < m; i++) { raw.smooth(raw.length * i / (m - 1), Q, .9); S.gap(Q.x, Q.z, Q.tx, Q.tz, 3, G); at.push([G.hi, G.lo]); const w = 1.02; need[i] = G.hi - G.lo < 2 * w ? (G.hi + G.lo) / 2 : G.hi < w ? G.hi - w : G.lo > -w ? G.lo + w : 0; }
    // Hold the largest shift for a few metres, then round it off.
    const held = need.map((_, i) => { let v = 0; for (let k = Math.max(0, i - 3); k <= Math.min(m - 1, i + 3); k++) if (Math.abs(need[k]) > Math.abs(v)) v = need[k]; return v; }), soft = held.map((_, i) => { let v = 0, c = 0; for (let k = -4; k <= 4; k++) { const j = Math.max(0, Math.min(m - 1, i + k)); v += held[j]; c++; } return Math.max(-.8, Math.min(.8, v / c)); });
    for (let i = 0; i < m; i++) { least = Math.min(least, at[i][0] - soft[i], soft[i] - at[i][1]); left = Math.min(left, at[i][0] - soft[i]); }
    if (soft.some((v) => Math.abs(v) > .01)) { const q = {}, out = []; for (let i = 0; i < n; i++) { const s = raw.s[i]; raw.smooth(s, q, .9); const u = s / raw.length * (m - 1), k = Math.min(m - 2, Math.floor(u)), v = soft[k] + (soft[k + 1] - soft[k]) * (u - k); out.push(p[2 * i] + q.tz * v, p[2 * i + 1] - q.tx * v); } for (let i = 0; i < out.length; i++) p[i] = out[i]; }
    return { least, left };
  }

  #join(n) {
    const into = [], out = []; for (const [e, end] of n.ends) { const dir = end ? 0 : 1; e.lanes.forEach((_, k) => { const a = this.of(e, dir, k), b = this.of(e, 1 - dir, k); if (a) into.push([a, e, end]); if (b) out.push([b, e, end]); }); }
    const main = new Set(n.through.map(([e, end]) => e * 2 + end)); n.turns = [];
    for (const [a, ea, enda] of into) {
      const wide = ea.lanes.length > 1;
      for (const [b, eb, endb] of out) {
        if (ea === eb && enda === endb) continue; const p = a.line.at(a.length, {}), q = b.line.at(0, {}), h0 = a.line.smooth(Math.max(0, a.length - 1), {}, 2.5), h1 = b.line.smooth(Math.min(b.length, 1), {}, 2.5), bend = wrap(Math.atan2(h1.tx, h1.tz) - Math.atan2(h0.tx, h0.tz)), turn = n.ends.length < 3 || Math.abs(bend) < .62 ? STRAIGHT : bend > 0 ? LEFT : RIGHT;
        if (Math.abs(bend) > 2.7 && n.ends.length > 2) continue; const to = eb.lanes.length > 1;
        if (wide && (turn === LEFT ? a.k !== 1 : turn === RIGHT ? a.k !== 0 : to && a.k !== b.k)) continue; if (to && !wide && (turn === RIGHT ? b.k !== 0 : turn === LEFT ? b.k !== 1 : b.k !== 1)) continue; if (wide && to && turn !== STRAIGHT && (turn === LEFT ? b.k !== 1 : b.k !== 0)) continue; if (wide && !to && turn === STRAIGHT && a.k !== 1) continue;
        // A turn begins as the front wheels pass the lane's end and is over a little way into the next street.
        // Right turns out of a pocket start from the middle of the road.
        const bent = turn !== STRAIGHT, near = !bent && Math.hypot(q.x - p.x, q.z - p.z) < 1.5, back = bent ? Math.min(2.2, a.length * .3) : near ? Math.min(1, a.length * .3) : 0, enter = bent ? Math.min(2.4, b.length * .3) : near ? Math.min(1, b.length * .3) : 0; if (bent || near) { a.line.at(a.length - back, p); b.line.at(enter, q); }
        const px = a.pocket && turn === RIGHT ? a.pocket.shift : 0, x0 = p.x - h0.tz * px, z0 = p.z + h0.tx * px, dx = q.x - x0, dz = q.z - z0, d = Math.hypot(dx, dz), pts = [x0, z0], m = Math.max(2, Math.ceil(d / .8));
        // Handles that make a circle when both arms are equally long.
        const cross = h0.tx * h1.tz - h0.tz * h1.tx; let k0 = d * .38, k1 = d * .38; if (Math.abs(cross) > .3) { const m0 = (dx * h1.tz - dz * h1.tx) / cross, m1 = (h0.tz * dx - h0.tx * dz) / -cross, c = 4 / 3 * Math.tan(Math.abs(bend) / 4) / Math.tan(Math.min(1.5, Math.abs(bend) / 2)); if (m0 > .5 && m1 > .5) { k0 = m0 * c; k1 = m1 * c; } }
        for (let i = 1; i <= m; i++) { const u = i / m, v = 1 - u, c0 = v * v * v, c1 = 3 * v * v * u, c2 = 3 * v * u * u, c3 = u * u * u; pts.push(x0 * c0 + (x0 + h0.tx * k0) * c1 + (q.x - h1.tx * k1) * c2 + q.x * c3, z0 * c0 + (z0 + h0.tz * k0) * c1 + (q.z - h1.tz * k1) * c2 + q.z * c3); }
        const line = new Line(pts); let tight = 0; for (let s = 1.5; s < line.length - 1.5; s += 1) { line.smooth(s - 1.2, Q, .5); line.smooth(s + 1.2, R, .5); tight = Math.max(tight, Math.abs(wrap(Math.atan2(R.tx, R.tz) - Math.atan2(Q.tx, Q.tz))) / 2.4); }
        const t = { i: this.turns.length, node: n, from: a, to: b, leave: a.length - back, enter, line, length: line.length, turn: true, way: turn, bend, tight, main: n.ends.length < 3 || main.has(ea.i * 2 + enda), signal: n.signal, foes: [], zone: null, room: [1.2, 1.4], limit: Math.min(a.limit, b.limit), px, car: a.car && b.car && this.#fits(line), zebra: [], rail: [], speed: tight > .02 ? Math.min(a.limit, Math.sqrt(2.3 / tight)) : Infinity, next: [b] };
        this.turns.push(t); n.turns.push(t); a.next.push(t); b.prev.push(t);
      }
    }
  }

  #fits(line) { if (!this.ground) return true; const G = {}; for (let s = .5; s < line.length; s += 1) { line.smooth(s, Q, .5); this.ground.gap(Q.x, Q.z, Q.tx, Q.tz, 2, G); if (G.hi < .68 || G.lo > -.68) return false; } return true; }

  // Where two turns of a junction come closer than a car's width, and who gives way.
  #conflicts(n) {
    if (n.ends.length < 3) return; const P = n.turns.map((t) => { const p = [], q = {}; for (let s = 0; s <= t.length; s += .5) { t.line.at(s, q); p.push(q.x, q.z); } return p; });
    for (let i = 0; i < n.turns.length; i++) for (let j = 0; j < n.turns.length; j++) {
      const a = n.turns[i], b = n.turns[j]; if (i === j || a.from.edge === b.from.edge && a.from.dir === b.from.dir) continue; const p = P[i], q = P[j]; let a0 = -1, a1 = -1, b0 = 1e9, b1 = -1;
      for (let k = 0; k < p.length; k += 2) { let near = 1e9, at = 0; for (let m = 0; m < q.length; m += 2) { const d = (p[k] - q[m]) ** 2 + (p[k + 1] - q[m + 1]) ** 2; if (d < near) { near = d; at = m / 4; } } if (near < 2.25 * 2.25) { if (a0 < 0) a0 = k / 4; a1 = k / 4; b0 = Math.min(b0, at); b1 = Math.max(b1, at); } }
      if (a0 < 0) continue; a.foes.push({ turn: b, a0, a1, b0, b1, yield: this.#yields(a, b), merge: a.to === b.to });
    }
    // The stretch nobody should be left standing on.
    for (const t of n.turns) t.zone = t.foes.length ? [Math.min(...t.foes.map((f) => f.a0)), Math.max(...t.foes.map((f) => f.a1))] : null;
  }
  #yields(a, b) {
    const facing = Math.abs(wrap(Math.atan2(...dir(a.from)) - Math.atan2(...dir(b.from)))) > 2.2;
    if (a.signal) return a.way === RIGHT && b.way !== RIGHT && facing;          // the lights keep the other pairs apart
    if (a.main !== b.main) return !a.main; if (a.way === RIGHT && b.way !== RIGHT && facing) return true; if (b.way === RIGHT && a.way !== RIGHT && facing) return false;
    // Equal streets: the one on the left goes first.
    const h = a.from.line.at(a.from.length, {}), o = b.from.line.at(b.from.length, {}); return !facing && (o.x - h.x) * h.tz - (o.z - h.z) * h.tx > 0;
  }

  // The lane a body is on: nearest line that runs the same way. Used to read what the driver of the player's car intends.
  find(x, z, yaw, reach = 3.2) {
    let best = null, score = Infinity; const fx = Math.sin(yaw), fz = Math.cos(yaw); this.grid ||= this.#index(); const list = this.grid.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)); if (!list) return null;
    for (const w of list) { w.line.locate(x, z, Q); if (Q.d > reach) continue; const c = Q.tx * fx + Q.tz * fz; if (c < .35) continue; const v = Q.d + (1 - c) * 2; if (v < score) { score = v; best = { way: w, s: Q.s, off: Q.off }; } } return best;
  }
  #index() { const g = new Map(), q = {}; for (const w of [...this.lanes, ...this.turns]) for (let s = 0; ; s += 6) { w.line.at(Math.min(s, w.length), q); const i = Math.floor(q.x / 16), j = Math.floor(q.z / 16); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = (i + a) * 4096 + j + b; let l = g.get(k); if (!l) g.set(k, l = []); if (!l.includes(w)) l.push(w); } if (s >= w.length) break; } return g; }
}
const dir = (lane) => { const h = lane.line.smooth(Math.max(0, lane.length - 1), {}, 2.5); return [h.tx, h.tz]; };
