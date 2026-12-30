// The other drivers. Each one follows a route over the lanes, sees what is in front of it after a moment's delay,
// and keeps the rules more or less as people do. Nothing here is scripted: queues, near misses and shunts
// come from the same few habits.
import { SHAPES } from './vehicles.js';
import { LEFT, RIGHT, STRAIGHT } from './lanes.js';
import { seeded } from './map.js';
import { overlap } from './bodies.js';

export const STEP = .02;
export const RIDERS = { cycle: { L: 1.8, W: .58, H: 1.66, wb: 1.09, m: 82 }, scooter: { L: 1.72, W: .7, H: 1.68, wb: 1.2, m: 160 }, moto: { L: 2.08, W: .78, H: 1.62, wb: 1.4, m: 240 } };
const MIX = [['tall', .23], ['kei', .07], ['compact', .2], ['liftback', .1], ['sedan', .05], ['van', .12], ['suv', .1], ['cargo', .055], ['truck', .03], ['taxi', .02], ['lorry', .035]], MASS = { tall: 930, kei: 840, compact: 1080, liftback: 1380, sedan: 1180, van: 1680, suv: 1420, cargo: 1650, taxi: 1390, truck: 820, lorry: 3600, bus: 9200 };
// Moods of the town: how closely people follow, how often their mind wanders, and how much they bend the rules.
// amber: how many hurry through on yellow, late: the braking [m/s2] they would rather not do. miss: how often somebody comes
// to a junction without noticing the line or the others; wild: such a one does not notice the learner either. slow: how long it takes them to react, against the ordinary.
export const MOODS = { calm: { lapse: 0, gap: 1.25, roll: 0, amber: 0, late: 3.1, yield: 1, miss: 0, slow: .4 }, normal: { lapse: 1 / 80, gap: 1, roll: .12, amber: .25, late: 1.9, yield: .85, miss: .07, slow: 1 }, chaos: { lapse: 1 / 38, gap: .76, roll: .45, amber: .75, late: 1.3, yield: .45, miss: .18, slow: 1.3, wild: true } };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }, NEAR = [], P = {}, Q = {}, LIGHT = {}, GATE = {}, SPOT = {}, SELF = {}, THEM = {}, N = 72;
// Room left beside things, by what they are.
const BERTH = { walker: .95, cycle: 1.05, scooter: .9, moto: .8, parked: .6, wreck: .7, player: .6, car: .6 };
// Time to cover d from speed v, pulling away with a.
const reachTime = (d, v, a) => d <= 0 ? 0 : (Math.sqrt(v * v + 2 * a * d) - v) / a;

export class Traffic {
  constructor(world, { seed = 11, cars = 30, cycles = 9, bikes = 4, stopped = 3, mood = 'normal' } = {}) {
    this.w = world; this.lanes = world.lanes; this.list = []; this.rnd = seeded(seed); this.ids = 0; this.want = { car: cars, cycle: cycles, bike: bikes, stopped }; this.mood = MOODS[mood] || MOODS.normal; this.users = new Map(); this.spawnT = 0; this.tick = 0; this.events = [];
    const L = this.lanes.lanes; this.roads = L.filter((l) => l.open && l.length > 14); this.paths = L.filter((l) => l.length > 14 && l.ride && l.rank > 0 && l.rank < 5); this.weight = (l) => l.length * (l.rank >= 4 ? 3.6 : l.rank >= 3 ? 2 : 1);
  }

  // ---- routes ----
  #choose(c, lane) {
    const turn = c.chasing && this.w.dispatch.paths?.next.get(lane);
    if (turn) return turn;
    const list = c.cycle ? lane.next.filter((t) => t.way !== RIGHT && t.to.ride) : lane.next.filter((t) => t.car && t.to.open); if (!list.length) return null; let sum = 0;
    const k = (t) => (t.way === STRAIGHT ? 3.2 : t.way === LEFT ? 1.1 : .95) * (t.to.rank >= 3 ? 1.5 : 1); for (const t of list) sum += k(t); let u = this.rnd() * sum; for (const t of list) if ((u -= k(t)) <= 0) return t; return list[0];
  }
  redirect(c) {
    if (c.state !== 'drive') return;
    // Leave the immediate junction alone once braking or indicating.
    const i = c.plan.findIndex((p, i) => i >= c.pi && !p.w.turn && p.d1 - c.x > 22);
    if (i < 0) return;
    const e = c.plan[i], turn = this.w.dispatch.paths.next.get(e.w);
    if (!turn || turn === c.plan[i+1]?.w || turn.leave - e.a + e.d0 < c.x + 16) return;
    for (const p of c.plan.splice(i)) if (p.w.turn && !c.plan.some(q => q.w === p.w))
      this.users.get(p.w.i)?.delete(c);
    c.last = false;
    this.#take(c, e.w, e.a, e.d0);
    this.#lead(c, 44);
  }
  #take(c, lane, a, d) {
    const t = this.#choose(c, lane), b = Math.max(a + .1, t ? t.leave : lane.length), e = { w: lane, a, b, d0: d, d1: d + b - a, slide: t && t.px ? t.px : 0 }; c.plan.push(e); if (!t) { c.last = true; return; }
    c.plan.push({ w: t, a: 0, b: t.length, d0: e.d1, d1: e.d1 + t.length, slide: 0 }); let u = this.users.get(t.i); if (!u) this.users.set(t.i, u = new Set()); u.add(c);
  }
  #lead(c, far) { for (let e = c.plan[c.plan.length - 1]; !c.last && e.d1 - c.x < far; e = c.plan[c.plan.length - 1]) this.#take(c, e.w.to, e.w.enter, e.d1); }
  #forget(c) {
    while (c.plan.length > 1 && c.plan[0].d1 < c.x - 16) { const e = c.plan.shift(); if (e.w.turn && !c.plan.some((q) => q.w === e.w)) this.users.get(e.w.i)?.delete(c); c.pi = Math.max(0, c.pi - 1); }
    while (c.pi < c.plan.length - 1 && c.x >= c.plan[c.pi].d1) c.pi++; while (c.pi > 0 && c.x < c.plan[c.pi].d0) c.pi--;
  }
  // A point of the route, d metres ahead of the middle of the car.
  at(c, d, out, even = false) {
    const p = c.plan, x = c.x + d; let i = c.pi; while (i > 0 && x < p[i].d0) i--; while (i < p.length - 1 && x >= p[i].d1) i++; const e = p[i], s = e.a + x - e.d0; if (even) e.w.line.smooth(s, out, .9); else e.w.line.at(s, out); out.e = e;
    if (e.slide) { const k = e.slide * smooth((s - e.w.pocket.from + 6) / 16); out.x -= out.tz * k; out.z += out.tx * k; } return out;
  }

  // ---- entering and leaving ----
  #make(kind, still) {
    const two = RIDERS[kind], S = two || SHAPES[kind], r = this.rnd, cycle = kind === 'cycle', fo = two ? (S.L - S.wb) / 2 : S.fo, eager = r();
    return { id: ++this.ids, kind, two: !!two, cycle, L: S.L, W: S.W, H: S.H, m: two ? two.m : MASS[kind], af: S.L / 2 - fo, ar: S.L / 2 - fo - S.wb, tint: r(), who: Math.floor(r() * 1e6), state: still ? 'parked' : 'drive', plan: [], pi: 0, x: 0, last: false, v: 0, a: 0, off: 0, vo: 0, want: 0, over: 0, far: false, need: 9, cap: Infinity, hold: Infinity, seen: [], ahead: null, held: Infinity, cmd: 0, panic: 0, lapse: 0, wait: 0, halt: null, haltT: 0, go: null, amber: null, glance: null, blind: false, sure: null, free: null, back: 0, side: 0, brake: false, hazard: still, beat: r() * .7, roll: 0, steer: 0, lean: 0,
      px: 0, pz: 0, fx: 0, fz: 1, ox: 0, oz: 0, ofx: 0, ofz: 1, vx: 0, vz: 0, spin: 0, fallen: 0, tip: 0, hurt: 0, rest: 0, crashed: 0, dead: false, age: 0, idle: 0, stay: still ? 60 + r() * 200 : 0, pulling: 0, honked: -99,
      pace: cycle ? 3.4 + r() * 2 : kind === 'scooter' ? 8.4 + r() * 2.4 : 0, eager: .92 + eager * .3, headway: (1.05 + .7 * r()) * this.mood.gap, react: .45 + r() * .5, comfort: 1.5 + r() * .9, pull: cycle ? .7 : two ? 2.2 : S.L > 5 ? .9 : 1.35 + eager * .8, calm: r(), roller: r() < this.mood.roll, bold: r() < this.mood.amber, phase: Math.floor(r() * 5) };
  }
  add(kind, lane, s, { still = false, v, patrol = false } = {}) {
    const c = this.#make(kind, still); c.patrol = c.chasing = patrol; c.stallUntil = c.rushUntil = 0; this.#take(c, lane, s, 0); this.#lead(c, c.chasing ? 44 : 70); c.off = c.want = this.#keep(c, lane); if (still) c.off = c.want = lane.room[0] - c.W / 2 - .12; else { const n = c.plan[1], d = lane.stop != null ? lane.stop - s - c.L / 2 - 3 : n && !(n.w.main && n.w.way === STRAIGHT) ? n.d0 - c.L / 2 - 4 : 99; c.v = Math.min(v ?? (c.cycle ? c.pace : Math.min(lane.limit, c.pace || 99)) * .85, Math.sqrt(2.6 * Math.max(0, d))); }
    this.#pose(c, 0); c.ox = c.px; c.oz = c.pz; c.ofx = c.fx; c.ofz = c.fz; this.list.push(c); this.w.bodies.add(this.body(c, {})); return c;
  }
  // A vehicle with nobody in it and no route, such as a parked one that has been hit.
  stray(kind, x, z, yaw, tint) { const c = this.#make(kind, true); c.tint = tint; c.hazard = false; c.px = c.ox = x; c.pz = c.oz = z; c.fx = c.ofx = Math.sin(yaw); c.fz = c.ofz = Math.cos(yaw); c.stay = Infinity; c.stray = true; this.list.push(c); return c; }
  // Where on the lane this rider or driver likes to be.
  #keep(c, way) {
    if (!c.two) return 0; if (!c.cycle) for (let i = c.pi; i < c.plan.length && c.plan[i].d0 - c.x < 34; i++) { const t = c.plan[i].w; if (t.turn && t.way === RIGHT) return 0; } if (c.kind === 'moto') return .15; const k = c.cycle ? .5 : .95; if (!way.turn) return Math.max(0, way.room[0] - k);
    const u = clamp((c.x - (c.plan[c.pi]?.d0 ?? 0)) / way.length, 0, 1), a = Math.max(0, way.from.room[0] - k), b = Math.max(0, way.to.room[0] - k), m = a + (b - a) * u; return way.way === LEFT ? Math.min(m, .9) : m;
  }
  drop(c) { c.dead = true; for (const e of c.plan) if (e.w.turn) this.users.get(e.w.i)?.delete(c); }
  // Hidden from the player's eyes: far off, behind, or round a corner.
  hidden(x, z, near = 46) { const e = this.w.eye, dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz); if (d < near) return false; if (d > 205) return true; if ((dx * e.fx + dz * e.fz) / d < .45 && d > 70) return true; return this.w.S.ray(e.x, e.z, dx / d, dz / d, d) < d - 1; }
  #place(kind, list, still) {
    let sum = 0; const e = this.w.eye, near = []; for (const l of list) { l.line.at(l.length / 2, P); const d = Math.hypot(P.x - e.x, P.z - e.z); if (d < 270) { near.push(l); sum += this.weight(l); } } if (!near.length) return null;
    for (let k = 0; k < 8; k++) {
      let u = this.rnd() * sum, l = near[0]; for (l of near) if ((u -= this.weight(l)) <= 0) break; const end = Math.max(6, (l.stop ?? l.length) - (still ? 34 : 5)); if (end < 8) continue; const s = 5 + this.rnd() * (end - 5); l.line.at(s, P); const half = this.w.T.view - 6; if (Math.abs(P.x) > half || Math.abs(P.z) > half || Math.hypot(P.x - e.x, P.z - e.z) > 285) continue;
      if (still && (l.edge.width < 5.6 || l.edge.lanes.length > 1 || l.pocket || l.zebra.some((z) => Math.abs(z.s - s) < 13) || l.rail.some((r) => s > r.s0 - 18 && s < r.s1 + 18) || s < 14)) continue; if (!this.hidden(P.x, P.z)) continue; if (this.w.bodies.near(P.x, P.z, still ? 48 : 26, NEAR).some((b) => { const dx = b.x - P.x, dz = b.z - P.z, u = dx * P.tx + dz * P.tz, w = Math.abs(dx * P.tz - dz * P.tx), d = Math.hypot(dx, dz); return b.kind === 'walker' ? u > -4 && w < 2.6 : still ? b.vx || b.vz || d < 14 : d < 20; })) continue;
      return this.add(kind, l, s, { still });
    } return null;
  }
  #people() {
    let car = 0, cycle = 0, bike = 0, stopped = 0; for (const c of this.list) if (c.state === 'parked') stopped++; else if (c.cycle) cycle++; else if (c.two) bike++; else car++; const kind = () => { let u = this.rnd(); for (const [k, p] of MIX) if ((u -= p) <= 0) return k; return 'compact'; };
    if (car < this.want.car) this.#place(kind(), this.roads); if (cycle < this.want.cycle) this.#place('cycle', this.paths); if (bike < this.want.bike) this.#place(this.rnd() < .7 ? 'scooter' : 'moto', this.roads); if (stopped < this.want.stopped) this.#place(['cargo', 'lorry', 'tall', 'van', 'compact', 'truck'][Math.floor(this.rnd() * 6)], this.roads, true);
    // Out of reach, or finished and out of sight.
    const e = this.w.eye, edge = this.w.T.view - 5, t = this.w.time; for (const c of this.list) {
      if (c.state === 'loose' || c.state === 'wreck' && t - c.crashed < 45) continue; const d = Math.hypot(c.px - e.x, c.pz - e.z), end = c.last && c.x > c.plan[c.plan.length - 1].d1 - 3;
      if (Math.max(Math.abs(c.px), Math.abs(c.pz)) > edge || d > 330 || (end || c.state === 'wreck' || c.idle > 80 || d > 215 && this.rnd() < .006) && (this.hidden(c.px, c.pz, c.state === 'wreck' ? 14 : 60) || c.state === 'wreck' && d > 85)) this.drop(c);
    }
  }
  // Fill the streets at once, before anyone looks.
  settle() { const e = this.w.eye, seen = this.hidden; this.hidden = (x, z) => Math.hypot(x - e.x, z - e.z) > 24; for (let i = 0; i < 90; i++) { this.#people(); this.w.gather(); } this.hidden = seen; }

  // After a light knock people sort themselves out and drive on, if they are still more or less on their way.
  resume(c) {
    c.age = 0; if (c.hurt > 6.5 || !c.plan.length) return; let best = 9, at = 0, off = 0, turn = 0; for (let d = -9; d <= 9; d += .5) { this.at(c, d, P); const dx = c.px - P.x, dz = c.pz - P.z, m = Math.hypot(dx, dz); if (m < best) { best = m; at = d; off = dx * P.tz - dz * P.tx; turn = Math.atan2(c.fx * P.tz - c.fz * P.tx, c.fx * P.tx + c.fz * P.tz); } }
    if (Math.abs(off) > 2.6 || Math.abs(turn) > .75) return; const tight = this.w.bodies.near(c.px, c.pz, 5.4, NEAR).some((b) => b.who !== c && (b.x - c.px) * c.fx + (b.z - c.pz) * c.fz > .5 && Math.hypot(b.x - c.px, b.z - c.pz) < c.L / 2 + b.hl + .3), was = c.off; c.x += at; c.off = off;
    if (tight) { const room = this.#room(c); if (room < 1.6) { c.x -= at; c.off = was; return; } c.back = Math.min(room - .6, 4); }
    c.lean = turn; c.v = c.a = c.vo = c.cmd = 0; c.state = 'drive'; c.hazard = false; c.fallen = 0; c.tip = 0; c.hurt = 0; c.halt = null; for (const e of c.plan) if (e.w.turn && e.d1 > c.x) { let u = this.users.get(e.w.i); if (!u) this.users.set(e.w.i, u = new Set()); u.add(c); }
  }
  // Everybody as they were a while ago.
  recall(list) { this.list = list; this.users.clear(); for (const c of list) for (const e of c.plan) if (e.w.turn && c.state !== 'loose' && c.state !== 'wreck') { let u = this.users.get(e.w.i); if (!u) this.users.set(e.w.i, u = new Set()); u.add(c); } }

  // ---- one step of 20 ms ----
  step(t) {
    const dt = STEP; this.tick++; if ((this.spawnT -= dt) <= 0) { this.spawnT = .22; this.#people(); }
    for (const c of this.list) {
      if (c.dead) continue; if (c.state !== 'loose') { c.ox = c.px; c.oz = c.pz; c.ofx = c.fx; c.ofz = c.fz; } c.age += dt; if (c.side || c.hazard) c.beat = (c.beat + dt) % .7; if (c.state === 'loose' || c.state === 'wreck') continue;
      if (c.state === 'parked') { if (!c.stray && c.stay > 2 && (this.tick + c.phase) % 50 === 0 && this.#jam(c)) c.stay = 1 + c.calm; if ((c.stay -= dt) < 0 && (this.tick + c.phase) % 10 === 0 && this.#mirror(c)) { c.state = 'drive'; c.hazard = false; c.side = -1; c.pulling = 2.5; } else continue; } if (c.pulling > 0 && (c.pulling -= dt) <= 0) c.side = 0;
      if ((this.tick + c.phase) % 5 === 0) this.#think(c, t, dt * 5); this.#move(c, dt);
    }
    let n = 0; for (const c of this.list) if (!c.dead) this.list[n++] = c; this.list.length = n;
  }

  // Look, decide, and set the pedal ten times a second.
  #think(c, t, dt) {
    if (c.stallUntil) {
      if (t < c.stallUntil) { c.cmd = -Math.min(Math.max(1, c.v * 1.6), 3.7); return; }
      c.hazard = false; c.stallUntil = 0;
    }
    if (c.rushUntil && t >= c.rushUntil) c.rushUntil = 0;
    if (c.lapse > 0) { c.lapse -= dt; c.cmd = Math.min(c.cmd, .25); return; }
    // Minds wander while following somebody along, not while coming up to a line.
    if (!c.patrol && this.mood.lapse && c.v > 3 && this.rnd() < this.mood.lapse * dt && !(c.held < (this.mood.wild ? 6 : 20 + c.v * 2.6)) && !c.over && c.off > -.6) { c.lapse = .7 + this.rnd() * (this.mood.wild ? 2.3 : 1.8); return; }
    this.#lead(c, c.chasing ? 44 : 78); this.#look(c); this.#steer(c, dt); const a = this.#pace(c, t, dt); if (this.#reverse(c)) { c.cmd = 0; return; }
    // A sudden need to brake is met only after the driver has noticed it.
    if (a < -3.6 && a < c.a - 1.5) { c.panic += dt; if (c.panic < c.react * this.mood.slow * (c.v < 3 ? .15 : c.v < 6 || c.plan[c.pi].w.turn ? .45 : 1)) { c.cmd = Math.min(c.cmd, .1); return; } } else c.panic = 0; c.cmd = a;
  }

  // What lies along the route: distance ahead, and how far to the left (+) or right of it. A little of what is behind too.
  #look(c) {
    const far = c.far ? 104 : clamp(c.v * 3.3 + 16, 18, 74), back = -c.L / 2 - 12, n = Math.min(N, Math.ceil((far - back) / 2) + 1), X = c.sx ||= new Float64Array(N), Z = c.sz ||= new Float64Array(N); for (let i = 0; i < n; i++) { this.at(c, back + i * 2, P); X[i] = P.x; Z[i] = P.z; }
    const mid = Math.min(n - 1, Math.floor(n * .5)), S = this.w.S; this.w.bodies.near(X[mid], Z[mid], (far - back) * .54 + 9, NEAR); c.seen.length = 0; const ex = c.px + c.fx * c.L * .1, ez = c.pz + c.fz * c.L * .1;
    for (const b of NEAR) {
      if (b.who === c) continue; let best = 1e9, k = 0; for (let i = 0; i < n; i++) { const d = (b.x - X[i]) ** 2 + (b.z - Z[i]) ** 2; if (d < best) { best = d; k = i; } } if (best > (b.hl + 5.2) ** 2) continue;
      const o = this.#beside(c, b, k, n, back), v = b.vx * o.tx + b.vz * o.tz; if (o.d1 < -c.L / 2 - .4 && (v < c.v + .3 || o.l0 < .5 && o.l1 > -.5)) continue;
      if (o.d0 + o.d1 > 2 * c.L && b.kind !== 'player') { const dx = b.x - ex, dz = b.z - ez, r = Math.hypot(dx, dz); if (r > 6 && S.ray(ex, ez, dx / r, dz / r, r) < r - b.hl - .4) continue; }
      c.seen.push({ b, d0: o.d0, d1: o.d1, l0: o.l0, l1: o.l1, tx: o.tx, tz: o.tz, u: v, w: b.vx * o.tz - b.vz * o.tx, face: o.face, meet: o.face < -.4 && b.kind !== 'walker' && b.kind !== 'parked' && b.kind !== 'wreck' });
    }
    c.seen.sort((p, q) => p.d0 - q.d0);
  }

  // Where a body lies along the sampled route. Long ones are measured at both ends, since the route may bend past them.
  #beside(c, b, k, n, back) {
    const X = c.sx, Z = c.sz, o = SPOT; o.d0 = o.l0 = 1e9; o.d1 = o.l1 = -1e9; const ends = b.hl > .6 ? 2 : 1;
    for (let q = 0; q < ends; q++) {
      const g = ends === 2 ? (q ? -1 : 1) * (b.hl - b.hw * .5) : 0, x = b.x + b.fx * g, z = b.z + b.fz * g; let i = Math.min(n - 2, k), m = (x - X[i]) ** 2 + (z - Z[i]) ** 2; for (const s of [1, -1]) for (let j = i + s; j >= 0 && j < n; j += s) { const d = (x - X[j]) ** 2 + (z - Z[j]) ** 2; if (d >= m) break; m = d; i = j; } i = Math.min(n - 2, i);
      const l = Math.hypot(X[i + 1] - X[i], Z[i + 1] - Z[i]) || 1, tx = (X[i + 1] - X[i]) / l, tz = (Z[i + 1] - Z[i]) / l, u = back + i * 2 + (x - X[i]) * tx + (z - Z[i]) * tz, w = (x - X[i]) * tz - (z - Z[i]) * tx, face = b.fx * tx + b.fz * tz, side = Math.abs(b.fz * tx - b.fx * tz), end = ends === 2 ? b.hw * .5 : b.hl, r = end * Math.abs(face) + b.hw * side, e = b.hw * Math.abs(face) + end * side;
      if (u - r < o.d0) { o.d0 = u - r; o.tx = tx; o.tz = tz; o.face = face; } if (u + r > o.d1) o.d1 = u + r; if (w - e < o.l0) o.l0 = w - e; if (w + e > o.l1) o.l1 = w + e;
    } return o;
  }
  // May this thing be driven round, rather than waited behind?
  #around(c, s) { const b = s.b, k = b.kind; if (c.two && c.idle > 2.5 && s.u < .3 && k !== 'walker') return true; if (k === 'walker') return true; if (k === 'wreck' || k === 'parked') return true; if (k === 'cycle') return !c.cycle || s.u < c.v * .7; if (k === 'scooter') return !c.two && s.u < 6.5; if (k === 'player') return b.still > 5 && b.edge || b.still > 14 && !b.reason; return false; }

  // Choose a line past what stands at the side: a little over within the lane, or across the centre when the way is clear.
  #steer(c, dt) {
    const e = c.plan[c.pi], w = e.w.turn && e.w.way === STRAIGHT && e.w.main ? e.w.from : e.w, h = c.W / 2, base = this.#keep(c, e.w), centre = w.room[1], side = Math.max(base, (e.w.turn && e.w.way !== LEFT ? Math.min(e.w.from.room[0], e.w.to.room[0]) : w.room[0]) - h - .1), full = w.turn || w.edge.oneway ? centre : w.edge.lanes.length > 1 ? centre + (w.k ? 2.9 : 0) : centre + Math.min(w.edge.left, w.edge.right) - .1, own = Math.min(base, h + .08 - centre), wide = h + .3 - full;
    // A cyclist who cannot get by takes to the verge.
    let left = side; if (c.two) { c.verge = c.idle > 3.5 ? 6 : Math.max(0, (c.verge || 0) - dt); if (c.verge > 0) { this.at(c, 1.5, Q); const k = left + .75; if (!this.w.S.wallAt(Q.x + Q.tz * k, Q.z - Q.tx * k)) left = k; } }
    // Whatever else comes: no closer to people on foot at the side.
    for (const s of c.seen) if (s.b.kind === 'walker' && s.d0 < 8 + c.v * 2 && s.d1 > -c.L / 2 && s.l0 > c.off && Math.abs(s.w) < .5) left = Math.min(left, Math.max(s.l0 - h - .35, own - .1));
    let want = Math.min(base, left), a = -99, b = 99, far = false, still = false; c.hold = Infinity; c.need = 9; c.cap = Infinity; c.over = Math.max(0, c.over - dt); if (c.back > 0) { c.want = left; return; }
    for (const s of c.seen) {
      if (s.d1 < -c.L / 2 - .3 || s.d0 > 50) continue; const k = s.b.kind;
      // Side by side: never lean on a neighbour.
      const fast = s.face > .5 && k !== 'walker' ? Math.max(0, c.v - s.u) : 0; if (s.d0 < c.L / 2 + .4 + fast + fast * fast / 6) { if (s.l0 > c.off + h - .1) b = Math.min(b, s.l0 - h - .2); else if (s.l1 < c.off - h + .1) a = Math.max(a, s.l1 + h + .2); }
      if (s.meet) {
        // Meeting somebody: keep left, and slow down as the gap closes.
        if (s.l1 < base - h - .55 || s.d0 > 34) continue; const need = s.l1 + h + .4; if (need > want) { want = Math.min(left, need); a = Math.max(a, want); } const gap = want - h - s.l1; if (s.d0 - s.u * 1.5 < 22) c.cap = Math.min(c.cap, gap < .25 ? 1.6 : gap < .5 ? 3 : 5.5); continue;
      }
      // Somebody stepping across: stay on this line, slowly, until it is plain where he is going.
      if (k === 'walker' && Math.abs(s.w) >= .5) { if (s.d0 - c.L / 2 < 4 + c.v * 1.5 && s.l1 > Math.min(c.off, want) - h - .9 && s.l0 < Math.max(c.off, want) + h + .9) { still = true; c.cap = Math.min(c.cap, 3.6); } continue; }
      if (!this.#around(c, s) || s.u > Math.max(2.4, c.v * .8) && k !== 'cycle') continue; let gap = c.cycle ? (c.idle > 6 ? .26 : .5) : BERTH[k] || .6; const creep = k === 'walker' && !c.cycle && s.l0 - gap - h < own && s.l0 - .48 - h >= own; if (creep) gap = .48; const r = s.l0 - gap - h, l = s.l1 + gap + h; if (r >= want - .02 || l <= want + .02 || s.d0 - c.L / 2 > Math.max(s.u > 1 ? 7 : 13, (c.v - Math.max(0, s.u)) * 3.6 + 4)) continue;
      if (s.d0 < 26) c.cap = Math.min(c.cap, k === 'walker' ? (s.d0 - c.L / 2 > 9 ? 4.2 : creep ? 2.4 : 3.6) : Math.max(5.2, s.u + (k === 'cycle' || k === 'scooter' ? 4.2 : 6)));
      if (l <= left && l - want < want - r) { want = l; a = Math.max(a, l); continue; } c.need = Math.min(c.need, r); if (r >= own) { want = r; b = Math.min(b, r); continue; }
      if (r >= own - .6 && !w.turn && !w.edge.oneway && !c.seen.some((q) => q !== s && q.l1 > r - h - .35 && q.l0 < s.l0 && q.d1 > 0 && q.b.kind !== 'walker' && q.d0 < s.d1 + 5 + (c.v + Math.max(0, -q.u)) * 2.2)) { want = r; b = Math.min(b, r); continue; }
      const stand = s.d0 < c.L / 2 - .2 ? Infinity : s.d0 - Math.max(1.4, (base - r) * 1.9); if (r < wide) { c.hold = Math.min(c.hold, stand); continue; }
      // Over the centre line: only when the road is seen to be empty for long enough. Once begun it is carried through.
      far = true; if (c.over > 0 && c.off < base - .3 || c.far && this.#clear(c, s, r)) { want = r; b = Math.min(b, r); c.over = Math.max(c.over, 1.2); } else c.hold = Math.min(c.hold, stand);
    }
    c.far = far; if (a > b || still) want = c.off; else want = clamp(want, a, b); c.want = clamp(want, wide, left);
  }
  #clear(c, s, r) {
    if (c.v > 12) return false; const e0 = c.plan[c.pi].w, w = e0.turn ? e0.from : e0, multi = w.edge.lanes.length > 1, rel = Math.max(1.2, clamp(c.v + 2, 3.6, 8.5) - Math.max(0, s.u)), T = (Math.max(0, s.d1) + c.L / 2 + 3) / rel + (c.v < 2 ? 1.6 : .5), run = s.d1 + c.L + 2 + Math.max(0, s.u) * T, lo = r - c.W / 2 - .3;
    for (const q of c.seen) {
      if (q === s || q.b.kind === 'parked' || q.l1 < lo || q.l0 > s.l0) continue;
      if (q.d1 < c.L / 2) { if (q.d1 > -c.L / 2 || q.u > c.v + (-q.d1 - c.L / 2) / Math.max(1, T)) return false; continue; }             // someone coming up beside
      if (q.meet || !multi) { if (q.d0 + Math.min(0, q.u) * T < run + 6 && q.u < 1.2) return false; } else if (q.d0 < run + 4 && q.u < c.v + .5) return false;
    }
    // Not at a junction, a crossing or the railway.
    if (!multi) for (let i = c.pi; i < c.plan.length; i++) { const e = c.plan[i], at = e.d0 - c.x; if (at > run) break; if (e.w.turn) { if (e.w.node.ends.length > 2 && e.d1 > c.x && (e.w.signal || !e.w.main || e.w.way !== STRAIGHT)) return false; continue; } const o = at - e.a; if (e.w.zebra.some((z) => o + z.s > 0 && o + z.s < run + 3) || e.w.rail.some((r) => o + r.s1 > 0 && o + r.s0 < run + 6)) return false; if (e.w.kind && e.w.stop + o < run + 4 && e.w.stop + o > 0) return false; }
    return true;
  }
  // Nose to nose with no way past: whoever has strayed over, or has the room, backs up a little.
  #reverse(c) {
    if (c.back > 0) return true; if (c.asked > 0) { c.asked -= .1; const mine = this.#room(c); if (mine > 1.6) { c.asked = 0; c.back = Math.min(mine - .6, 5); return true; } this.#ask(c); }
    const s = c.ahead; if (!s || c.idle < 2.6 + c.calm * 2) return false; const o = s.b.who, front = c.L / 2;
    // The learner gets the benefit of the doubt: whoever faces a car that has come to a stand makes way for it.
    if (s.d0 - front > 7) return false; if (s.b.kind === 'player') { if (c.two || !s.meet) return false; if (s.b.still < 1.6 + c.calm * 2) return false; const mine = this.#room(c); if (mine < 1.6) { this.#ask(c); return false; } c.back = Math.min(mine - .6, 7); return true; } if (o && o.plan && o.state === 'drive' && o.idle > 2 && o.ahead && o.ahead.b.who === c) { const mine = this.#room(c), able = (who, room) => room < 1.6 ? -1 : (who.off < -.3 && !who.two ? 6 : 0) + room + (who.two ? 2 : 0), p = able(c, mine), q = able(o, this.#room(o)); if (p < 0 && q < 0 && c.idle > 6) this.#ask(c); if (p < 0 || p < q || p === q && c.id < o.id) return false; c.back = Math.min(mine - .6, c.two ? 2.5 : 7); return true; } if (s.meet) return false;
    // Too close behind something left standing to swing out past it.
    if ((s.b.kind === 'parked' || s.b.kind === 'wreck') && c.off - c.need > .25 && s.d0 - front < 2.6) { const mine = this.#room(c); if (mine > 1.6) { c.back = Math.min(mine - .6, 3); return true; } }
    if (o && o.back > 0 && s.d0 - front < 1.4) { const mine = this.#room(c); if (mine > 1.6) { c.back = Math.min(mine - .6, 3.5); return true; } } return false;
  }
  // No room to back up: the one behind has to make some first.
  #ask(c) { const x = c.px - c.fx * (c.L / 2 + 2), z = c.pz - c.fz * (c.L / 2 + 2); for (const b of this.w.bodies.near(x, z, 4.4, NEAR)) { const o = b.who; if (o !== c && o && o.plan && o.state === 'drive' && o.idle > 1.5 && b.fx * c.fx + b.fz * c.fz > .5 && (b.x - c.px) * c.fx + (b.z - c.pz) * c.fz < 0) o.asked = 2; } }
  // Has the car at the kerb brought the street to a standstill?
  #jam(c) { let n = 0; for (const b of this.w.bodies.near(c.px, c.pz, 15, NEAR)) { const q = b.who; if (q === c || Math.abs(b.fx * c.fx + b.fz * c.fz) < .8) continue; if (b.kind === 'player') { if (b.still > 12 && (b.x - c.px) * c.fx + (b.z - c.pz) * c.fz < c.L / 2) return true; } else if (q.state === 'drive' && q.idle > 7 && !q.two) n += q.idle > 18 ? 2 : 1; } return n > 1; }
  // Nobody coming up from behind before pulling out. Those who are stuck themselves let him go.
  #mirror(c) { for (const b of this.w.bodies.near(c.px, c.pz, 42, NEAR)) { if (b.who === c || b.who?.idle > 5 || b.still > 9) continue; const dx = b.x - c.px, dz = b.z - c.pz, u = dx * c.fx + dz * c.fz, w = dx * c.fz - dz * c.fx, v = b.vx * c.fx + b.vz * c.fz;
      // Pulling out past a pedestrian can take us over the centre line.
      // Wait for oncoming vehicles that will pass during the manoeuvre.
      if (v < -1 && u > 0 && u < 5 - v * 2 && Math.abs(w) < c.W/2 + b.hw + 1.5) return false;
      if (u < c.L / 2 + 5 && u > -40 && Math.abs(w) < 4.4 && (v > .8 || u > -c.L / 2 - b.hl - .3 && Math.abs(w) < 3)) return false; } return true; }
  // Free road behind the bumper, over the whole width the car sweeps while it draws in again.
  #room(c) { let d = 9; const rear = -c.L / 2, lo = Math.min(c.off, 0) - c.W / 2 - .15, hi = Math.max(c.off, 0) + c.W / 2 + .15; for (let k = 1; k <= 9; k += 2) { this.at(c, rear - k, P); const m = (lo + hi) / 2; for (const b of this.w.bodies.near(P.x + P.tz * m, P.z - P.tx * m, 4.9, NEAR)) { if (b.who === c) continue; const dx = b.x - P.x, dz = b.z - P.z, w = dx * P.tz - dz * P.tx, f = Math.abs(b.fx * P.tx + b.fz * P.tz), g = Math.abs(b.fx * P.tz - b.fz * P.tx), r = g * b.hl + f * b.hw; if (Math.abs(dx * P.tx + dz * P.tz) < f * b.hl + g * b.hw + .9 && w + r > lo && w - r < hi) d = Math.min(d, k - 1); } } return d; }

  // ---- pedal ----
  #pace(c, t, dt) {
    const v = c.v, front = c.L / 2, e = c.plan[c.pi], h = c.W / 2, pace = c.chasing ? 1.65 : c.rushUntil ? 1.42 : c.eager; let top = (c.pace || e.w.limit * pace) * (e.w.limit > 12 ? .96 : 1); if (e.w.turn && e.w.speed < top) top = e.w.speed * (c.two ? 1.1 : 1); top = Math.min(top, c.cap); let a = v < top ? c.pull * (1 - (v / Math.max(.5, top)) ** 4) : Math.max(-2.2, (top - v) * 1.1);
    const stop = (d) => { if (d < 40 + v * 3) a = Math.min(a, this.#stopAt(c, d)); };
    // Bends and turns ahead.
    for (let i = c.pi + 1; i < c.plan.length; i++) { const q = c.plan[i], d = q.d0 - c.x; if (d > 60) break; const s = q.w.turn ? q.w.speed * (c.two ? 1.1 : 1) : q.w.limit * pace; if (s < v) { const r = (v * v - s * s) / (2 * Math.max(.5, d - .5)); if (r > c.comfort * .75) a = Math.min(a, -r); } }
    // Whoever is in front, in the strip this car is about to sweep.
    c.ahead = null; const shift = Math.abs(c.want - c.off);
    for (const s of c.seen) {
      if (s.d1 < front - .3 && s.b.kind !== 'walker' || s.d1 < 0) continue; const gap = s.d0 - front, walk = s.b.kind === 'walker', slim = s.meet || s.b.kind === 'parked' ? (v < 3.5 ? .08 : .18) : .2, near = gap < (walk ? Math.max(shift * 1.9, (v - Math.min(0, s.u)) * (shift / clamp(v * (v < 3 ? .5 : .3), .3, 1.1) + .5)) : v < 3 ? shift * 1.9 : Math.max(shift * 3.2, v * (shift / 1.1 + .4))) ? c.off : c.want, lo = Math.min(near, c.want) - h - slim, hi = Math.max(near, c.want) + h + slim; let u = s.u, hit = s.l1 > lo && s.l0 < hi;
      // On two wheels: not up the inside of a car that is out over the middle and about to come back in.
      if (c.two && !hit && s.face > .8 && gap > -.6 && s.l1 < c.off && s.b.who?.plan && s.b.who.off < -.7 && s.b.who.idle < 5) hit = true;
      if (Math.abs(s.w) > .35 && (walk || Math.abs(s.face) < .8)) {
        // Crossing my path: where will it be when I get there?
        const side = s.w > 0 ? lo - s.l1 : s.l0 - hi, w = Math.abs(s.w), tin = side / w, tout = tin + (hi - lo + s.l1 - s.l0) / w, me = Math.max(0, gap) / Math.max(v, 1.2); if (!hit && side > 0 && tin < 4.5 && me > tin - .9 && me < tout + .5 && this.#comes(s, side, w)) { hit = true; u = Math.min(0, u); } else if (hit && walk && gap > 2 + v && tout < me - .4) hit = false;
      }
      // Which side he should keep to, if he is in the way at all. The nearest driver is the one he heeds.
      if (walk && hit && gap < 9 && s.b.who.state === 'walk') { const q = s.b.who, m = q.asker === c.id && q.asked > t ? q.askSide : (s.l0 + s.l1) / 2 > c.want ? 1 : -1, need = m > 0 ? hi - s.l0 + .25 : s.l1 - lo + .25; if (need > .05 && (q.asked < t || q.asker === c.id || gap < q.askGap - .5)) { q.asked = t + .4; q.asker = c.id; q.askGap = gap; q.askSide = m; q.ax = s.tz * m; q.az = -s.tx * m; q.need = need; } }
      // Somebody who just stands there is asked, at a crawl, to step aside.
      if (walk && hit && c.idle > 6 && !c.two && Math.hypot(s.b.vx, s.b.vz) < .2 && !s.b.who.down) c.shove = 3; if (walk && c.shove > 0 && !s.b.who.down && Math.hypot(s.b.vx, s.b.vz) < .7) { c.shove -= dt; a = Math.min(a, (.55 - v) * 1.5); continue; }
      if (!hit || gap < 0 && (s.l1 < c.off - h || s.l0 > c.off + h || !walk && s.d0 + s.d1 < .2 && !this.#after(c, s))) continue; if (!c.ahead || s.d0 < c.ahead.d0) c.ahead = s;
      a = Math.min(a, s.meet ? this.#stopAt(c, this.#berth(c, s, gap)) : this.#follow(c, Math.max(.05, gap - (walk ? .9 + Math.max(0, -s.u) * .7 : 0)), Math.max(0, u)));
    }
    if (v > .25) { const g = this.#touch(c); if (g) { a = Math.min(a, -Math.min(8.2, v * v / (2 * Math.max(.12, v * g.at - .3)))); if (!c.ahead || g.s.d0 < c.ahead.d0) c.ahead = g.s; } }
    if (c.hold < Infinity) stop(c.hold - front);
    const line = this.#rules(c, t, dt); if (line < Infinity) stop(line - (line > 0 ? Math.min(.55, line * .5) : 0)); c.held = line;
    c.idle = v < .15 ? c.idle + dt : 0; const l = c.ahead; if (l && l.b.kind === 'player' && c.idle > 4.5 && l.b.still > 6 && line === Infinity && !l.b.reason && !c.two && t - c.honked > 11) { c.honked = t; this.events.push({ type: 'honk', x: c.px, z: c.pz, long: c.calm < .3 }); }
    return a;
  }
  // Where a vehicle will stand after so many seconds, going on along its route as it does now.
  #later(c, sec, out) {
    const d = c.v * sec, off = c.off + clamp(c.want - c.off, -Math.abs(c.vo) * sec, Math.abs(c.vo) * sec); this.at(c, d + c.af, P); const fx = P.x + P.tz * off, fz = P.z - P.tx * off; this.at(c, d + c.ar, P); const rx = P.x + P.tz * off, rz = P.z - P.tx * off, l = Math.hypot(fx - rx, fz - rz) || 1, m = -c.ar / (c.af - c.ar);
    out.fx = (fx - rx) / l; out.fz = (fz - rz) / l; out.x = rx + (fx - rx) * m; out.z = rz + (fz - rz) * m; out.hl = c.L / 2; out.hw = c.W / 2; return out;
  }
  // The last look: if both go on as they are, do the two touch within the second? Bodies as they really stand, not as strips along the lane.
  #touch(c) {
    let best = null; for (const s of c.seen) {
      const b = s.b; if (b.kind === 'walker' || (s.d0 + s.d1) / 2 < .4 && s.face > -.4 || s.d0 - c.L / 2 > 1.5 + (c.v - Math.min(0, s.u)) * 1.35 || s.d1 < -c.L / 2) continue; if (Math.min(Math.abs(s.l0 - c.off), Math.abs(s.l1 - c.off)) > c.W / 2 + 1.3 && Math.abs(s.w) < .5) continue;
      for (const at of [.3, .6, .9, 1.25]) {
        this.#later(c, at, SELF); const o = b.who; if (o && o.plan && o.state === 'drive' && !(o.back > 0)) this.#later(o, at, THEM); else { THEM.x = b.x + b.vx * at; THEM.z = b.z + b.vz * at; THEM.fx = b.fx; THEM.fz = b.fz; THEM.hl = b.hl; THEM.hw = b.hw; } if (overlap(SELF, THEM, .13)) { if (!best || at < best.at) best = { s, at }; break; }
      }
    } return best;
  }
  // Somebody coming the other way is out on my side. If that is because of a thing left standing there, stop short of it, so that he can get in again.
  #berth(c, s, gap) { let d = gap - 1.8 - Math.max(0, -s.u) * 1.6; for (const q of c.seen) if ((q.b.kind === 'parked' || q.b.kind === 'wreck') && q.l1 < c.off - c.W / 2 + .4 && q.d0 > c.L / 2 && q.d0 < s.d1 + 4) d = Math.min(d, q.d0 - c.L / 2 - 6.5); return d; }
  // Two cars crossing at arm's length: the one from the lesser street stops, else the one that came later.
  #after(c, s) { const q = s.b.who; if (Math.abs(s.face) > .8 || !q || !q.plan || q.state !== 'drive' || q.v < .3) return false; const a = c.plan[c.pi].w, b = q.plan[q.pi].w; return a.turn && b.turn && a.main !== b.main ? !a.main : c.id > q.id; }
  // Is this one really going to cross, or about to stop at a line of its own?
  #comes(s, side, w) { const q = s.b.who; if (s.b.kind === 'walker') return true; if (w < .6) return false; if (q && q.plan) return q.state !== 'drive' || q.held > side + .6; return w * w > 5 * side; }
  #follow(c, gap, u) { const v = c.v, b = c.comfort, near = c.two ? .8 : 1.7 + c.calm * .8, s = near + Math.max(0, v * c.headway + v * (v - u) / (2 * Math.sqrt(c.pull * b))), k = s / Math.max(.3, gap - .15); let a = c.pull * (1 - k * k); const need = v > u ? (v - u) ** 2 / (2 * Math.max(.2, gap - .6)) : 0; if (need > b) a = Math.min(a, -need * 1.1); return Math.max(-8.2, a); }
  #stopAt(c, d) { const v = c.v; if (d < .12) return v > .05 ? -clamp(v * 4, 2.5, 8.2) : -.5; const to = Math.sqrt(2 * c.comfort * .8 * Math.max(0, d - .1)), need = v * v / (2 * Math.max(.1, d - .05)); return need > c.comfort * 1.05 ? Math.max(-8.2, -need * 1.08) : Math.min(c.pull, (to - v) * 1.8); }

  // Distance from the bumper to the first place where the rules say stop, or Infinity.
  #rules(c, t, dt) {
    const w = this.w, front = c.x + c.L / 2; let line = Infinity; if (!(c.pulling > 0)) c.side = 0;
    for (let i = c.pi; i < c.plan.length; i++) {
      const e = c.plan[i], o = e.d0 - e.a - front; if (e.d0 - front > 58) break;
      if (e.w.turn) {
        const to = e.d0 - front; if (e.w.way !== STRAIGHT && to < 30 && !(c.pulling > 0)) c.side = e.w.way === LEFT ? 1 : -1;
        // Riders on the inside go first; do not enter a junction that cannot be left again.
        if (e.w.way === LEFT && !c.two && to < 9 && to > -3.5 && this.#inside(c)) line = Math.min(line, Math.max(0, to - .3));
        if (to > -.6) { const z = e.w.zone, q = c.ahead, at = () => { const l = e.w.from, s = l.kind ? to - e.w.leave + l.stop : -9; return s > -.9 ? s : Math.max(0, to + (z ? z[0] : 0) - .7); }; if (z && q && !q.meet && q.u < 1.4) { const end = q.d0 - c.L / 2 - 1.9; if (end > to + z[0] && end - c.L < to + z[1]) line = Math.min(line, at()); }
          if (e.w.gate) { const G = e.w.gate, g = w.railway.gate(G.i, t, GATE); if (g.ringing || g.down > .05 || g.next < 9 || q && !q.meet && q.u < 4 && q.d0 - c.L / 2 < to + G.end + c.L + 2.5) line = Math.min(line, at()); else c.free = G.i; } }
        const d = this.#give(c, e, t); if (d < line) line = d; if (line < Infinity) break; continue;
      }
      const L = e.w, next = c.plan[i + 1], enter = next ? next.w : null;
      // Level crossing: always stop, look, and go only if there is room beyond.
      for (const r of L.rail) { const d = o + r.stop, key = 'r' + r.i; if (o + r.s1 < 0) c.free = null; if (d < -.8 || o + r.s1 < 0 || c.free === r.i) continue; if (this.#pause(c, key, d, dt, .9 + c.calm)) { const g = w.railway.gate(r.i, t, GATE), q = c.ahead, beyond = q && !q.meet && q.u < 4 && q.d0 - c.L / 2 < o + r.s1 + c.L + 2.5; if (g.ringing || g.down > .05 || g.next < 3 || beyond) line = Math.min(line, d); } else line = Math.min(line, d); }
      for (const z of L.zebra) { const d = o + z.s - (z.light || L.rank > 1 ? 2.75 : 2.2); if (d < -1.4) continue; if (w.people && w.people.blocks(L.edge, z.j, L.dir ? -L.off : L.off, c, d, z.light)) line = Math.min(line, d); }
      if (L.stop != null && enter) {
        const d = o + L.stop; if (d > -.9) {
          if (L.kind === 'signal') { w.signals.light(enter.node.i, L.edge.i, L.dir ? 0 : 1, t, LIGHT); const s = LIGHT.state; const need = c.v * c.v / (2 * Math.max(.3, d));
            // Go or stop is decided once, when the light turns yellow.
            if (s === 'g') c.go = c.amber = null; else { if (c.amber !== enter) { c.amber = enter; c.go = s === 'y' && need > (c.bold ? this.mood.late : 3.1) ? enter : null; } if (c.go !== enter || need < 1.2) { c.go = null; line = Math.min(line, d); } } }
          else if (this.#blind(c, enter)) { if (this.#give(c, next, t) < Infinity) line = Math.min(line, d); }
          else if (c.halt === 's' + enter.i || (c.roller ? c.v < 2.2 && d < 2 : this.#pause(c, 's' + enter.i, d, dt, .35 + c.calm * .8))) { c.halt = 's' + enter.i; if (this.#give(c, next, t) < Infinity) line = Math.min(line, d); }
          else if (!c.roller || c.v * c.v / 2 > Math.max(0, d) * 1.4 + 1.6) line = Math.min(line, d);
        }
      }
      if (line < Infinity) break;
    }
    return line;
  }
  // True once the car has stood still at the line.
  #pause(c, key, d, dt, long) { if (c.halt === key) return true; if (c.v < .14 && d < 1.7) { c.haltT += dt; if (c.haltT > long) { c.halt = key; c.haltT = 0; return true; } } return false; }
  // A bicycle or scooter coming up between the car and the kerb.
  #inside(c) { const h = c.W / 2; for (const s of c.seen) if ((s.b.kind === 'cycle' || s.b.kind === 'scooter' || s.b.kind === 'moto') && !s.meet && s.l0 > c.off + h - .5 && s.l0 < c.off + h + 2.4 && s.u > .5 && s.d1 > -c.L / 2 - Math.max(1, s.u * 2.2 - c.v * .9) && s.d0 < c.L / 2 + 2.5) return true; return false; }

  // Decided once for each junction: does this one look at all?
  #blind(c, turn) { if (c.glance !== turn) { c.glance = turn; c.blind = this.rnd() < this.mood.miss; } return c.blind; }

  // Giving way inside a junction. Returns the distance to wait at, or Infinity when the way is free.
  #give(c, e, t) {
    const T = e.w, blind = this.#blind(c, T); if (!T.foes.length || blind && this.mood.wild) return Infinity; const front = c.x + c.L / 2, rear = c.x - c.L / 2; if (rear > e.d1) return Infinity; let at = Infinity; const patience = Math.max(.25, 1 - c.wait / 26), pull = c.pull * .9;
    for (const f of T.foes) {
      const enter = e.d0 + f.a0 - front; if (enter < -1.2) continue; const mine = reachTime(Math.max(0, enter), c.v, pull), done = reachTime(e.d0 + f.a1 - rear + .5, Math.max(c.v, .1), pull), block = (tin, tout) => tin < done + (f.merge ? 1.9 : 1.25) * patience && tout > mine - .5 * patience, users = this.users.get(f.turn.i);
      if (users && !blind) for (const q of users) { if (q === c || q.state !== 'drive') continue; const p = q.plan.find((p) => p.w === f.turn && p.d1 > q.x - q.L); if (!p) continue; const a = p.d0 + f.b0 - q.x - q.L / 2, b = p.d0 + f.b1 - q.x + q.L / 2; if (b < 0 || a > 90) continue; if (!f.yield && a > 0) continue; if (a > 0 && q.held < a + 1 || q.v < .3 && q.idle > 1.2 && (a > 0 || c.sure === T || c.idle > 1.5 && c.wait > q.wait + .05)) continue; if (block(a <= 0 ? 0 : a / Math.max(q.v, 2.2), b / Math.max(q.v, 1.6))) { at = Math.min(at, enter); break; } }
      if (!f.yield) continue; const y = this.w.intent; if (y && y.turns.includes(f.turn)) { const a = y.on === f.turn ? f.b0 - y.s - y.front : y.to + f.b0 - y.front, b = a + f.b1 - f.b0 + y.front + y.rear; if (b > 0 && a < 90 && !(a > 0 && y.v < .4 && y.still > 1.6) && block(a <= 0 ? 0 : a / Math.max(y.v, 1.5), b / Math.max(y.v, 1.6))) at = Math.min(at, enter); }
    }
    if (at === Infinity) { if (c.wait > 1.5) c.sure = T; if (c.v > .5) c.wait = 0; return Infinity; } c.wait += .1; const lane = T.from, line = lane.kind === 'stop' ? e.d0 - T.leave + lane.stop - front : -9; return line > -.9 ? line : Math.max(0, at - .7);
  }

  // ---- motion ----
  #move(c, dt) {
    if (c.back > 0) { c.v = Math.max(c.two ? -.7 : -1.15, c.v - 1.1 * dt); c.back += c.v * dt; c.a = 0; c.brake = false; if (c.back <= 0 || this.tick % 10 === c.phase && this.#room(c) < .7) c.back = 0; }
    else { const hard = c.cmd < -3.6, jerk = hard ? 40 : c.cmd < c.a ? 5.5 : 3.2; if (c.v < 0) { c.v = Math.min(0, c.v + 2.2 * dt); c.a = 0; } else { c.a += clamp(c.cmd - c.a, -jerk * dt, jerk * dt); c.v += c.a * dt; if (c.v < 0) { c.v = 0; c.a = Math.max(0, c.a); } if (c.v < .04 && c.cmd < .02) { c.v = 0; c.a = 0; } } c.brake = c.a < -.45 || c.v < .1 && c.cmd < .05; }
    c.x += c.v * dt;
    // Sideways only while rolling, as a steered car does.
    const s = Math.abs(c.v), lim = Math.min(1.25, s * (s < 3 ? .5 : .3)), to = clamp((c.want - c.off) * 1.3, -lim, lim); c.vo += clamp(to - c.vo, -2.4 * dt, 2.4 * dt); if (s < .05) c.vo = 0; else c.vo = clamp(c.vo, -s * .55, s * .55); c.off += c.vo * dt; this.#forget(c); this.#pose(c, dt);
  }
  #pose(c, dt) {
    this.at(c, c.af, P, true); const s = Math.abs(c.v) > .4 ? clamp(c.vo / c.v, -.5, .5) : c.lean, k = (c.lean += clamp(s - c.lean, -1.6 * dt, 1.6 * dt)) * (c.af - c.ar), fx = P.x + P.tz * (c.off + k * .5), fz = P.z - P.tx * (c.off + k * .5), hx = P.tx, hz = P.tz; this.at(c, c.ar, Q, true); const rx = Q.x + Q.tz * (c.off - k * .5), rz = Q.z - Q.tx * (c.off - k * .5), l = Math.hypot(fx - rx, fz - rz) || 1, ux = (fx - rx) / l, uz = (fz - rz) / l, m = -c.ar / (c.af - c.ar);
    // Front wheels point along the path under them.
    c.fx = ux; c.fz = uz; c.px = rx + ux * l * m; c.pz = rz + uz * l * m; const bend = Math.atan2(hx * uz - hz * ux, hx * ux + hz * uz) + c.lean; c.steer += (clamp(bend, -.6, .6) - c.steer) * Math.min(1, dt * 8); c.roll = (c.roll + c.v * dt / (SHAPES[c.kind]?.r || .3)) % 6.2831853;
  }
  body(c, out) { out.x = c.px; out.z = c.pz; out.fx = c.fx; out.fz = c.fz; out.hl = c.L / 2; out.hw = c.W / 2; const drive = c.state === 'drive'; out.vx = drive ? c.fx * c.v : c.vx || 0; out.vz = drive ? c.fz * c.v : c.vz || 0; out.kind = c.state === 'wreck' || c.state === 'loose' ? 'wreck' : c.state === 'parked' ? 'parked' : c.two ? c.kind : 'car'; out.who = c; return out; }
}
