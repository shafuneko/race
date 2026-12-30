// The town as one running whole: map, lights, trains, the learner's car and everybody on the street, on one clock.
import { Bodies } from './bodies.js';
import { Contact } from './contact.js';
import { LEFT, Lanes, RIGHT, STRAIGHT } from './lanes.js';
import { Railway, Signals, TRAIN, TRAIN_LENGTH } from './signals.js';
import { KIND, TownSurface } from './surface.js';
import { extras } from './extras.js';
import { MOODS, STEP, Traffic } from './traffic.js';
import { TownCar } from './car.js';
import { Dispatch } from './dispatch.js';
import { Driver } from './driver.js';
import { Walkers } from './walkers.js';
import { Coach } from './coach.js';
import { V3 } from '../dmath.js';
import { overlap } from './bodies.js';

export const DT = .001;
const SUB = Math.round(STEP / DT), KEEP = 75, LIGHT = {}, GATE = {}, Q = {}, Q2 = {}, A = {}, B = {}, RUNS = [];

export class TownWorld {
  constructor(T, { seed = 11, mood = 'normal', counts = {}, walkers = 34, S = new TownSurface(T), X = extras(T, S), start = null, time = 30, tireMode = 'r5', controls } = {}) {
    this.T = T; this.S = S; this.X = X; this.lanes = new Lanes(T, S); this.signals = new Signals(T); this.railway = new Railway(T); this.bodies = new Bodies(); this.time = time; this.events = []; this.pool = []; this.sub = 0; this.mood = MOODS[mood] || MOODS.normal; this.uprooted = [];
    this.car = new TownCar(S, undefined, tireMode); this.driver = new Driver(this.car, controls); this.self = { kind: 'player', still: 0, edge: false, reason: false }; this.intent = null; this.eye = { x: 0, z: 0, fx: 0, fz: 1 }; this.past = []; this.trip = 0; this.touched = 0;
    this.traffic = new Traffic(this, { seed, mood, ...counts }); this.walkers = this.people = new Walkers(this, { seed: seed + 12, count: walkers }); this.contact = new Contact(this); this.coach = new Coach(this); this.lots = new Map(); for (const p of X.parked) { const k = Math.floor(p.x / 16) * 4096 + Math.floor(p.z / 16); let l = this.lots.get(k); if (!l) this.lots.set(k, l = []); l.push(p); }
    this.place(start || this.begin()); this.gather(); this.traffic.settle(); this.walkers.settle();
    // A few seconds unseen, so that nobody starts out inside somebody else.
    this.quiet = true; for (let i = 0; i < 200; i++) { this.time += STEP; this.sub += SUB; this.tick(); } this.quiet = false; this.dispatch = new Dispatch(this, seed, mood); this.sub = 0; this.past.length = 0; this.events.length = 0; this.traffic.events.length = 0; this.gather(); this.keep();
  }
  // Pulled up at the kerb of the loop in front of the station.
  begin() {
    const e = this.T.edges.filter((e) => e.square).sort((a, b) => b.length - a.length)[0], l = e ? e.line : this.lanes.lanes.find((l) => l.open).line, S = this.S; l.smooth(l.length * .42, Q); const { x, z, tx, tz } = Q, clear = (k) => { for (const u of [-2.3, -1.2, 0, 1.2, 2.3]) for (const w of [-1.1, 0, 1.1]) if (S.at(x + tx * u + tz * (w - k), z + tz * u - tx * (w - k)) !== KIND.road) return false; return true; };
    let k = 0; while (k < 4 && !clear(k)) k += .1; if (k >= 4) k = 0; return { x: x - tz * k, z: z + tx * k, yaw: Math.atan2(tx, tz) };
  }
  place({ x, z, yaw }) { const c = this.car; c.reset(new V3(x, this.S.height(x, z) + 1, z), yaw); c.scrape = null; c.hits.length = 0; this.driver.reset(); this.look(); }
  look() { const c = this.car, b = c.box(Q), e = this.eye; e.x = b.x; e.z = b.z; e.fx = b.fx; e.fz = b.fz; }
  note(e) { e.t = this.time; this.events.push(e); this.dispatch?.report(e); }

  // ---- the clock ----
  // Runs n milliseconds of town time with the driver's hands and feet as given.
  run(n, raw, how) {
    for (let i = 0; i < n; i++) { this.driver.step(DT, raw, how); this.car.step(DT); this.time += DT; this.trip += Math.abs(this.car.vLocal.z) * DT; if (++this.sub % 5 === 0) this.#touch(); if (this.sub % SUB === 0) this.tick(); }
    return (this.sub % SUB) / SUB;
  }
  tick() {
    this.look(); this.gather(); if (this.sub % (SUB * 5) === 0) { this.#mind(); if (!this.quiet) { this.coach.step(STEP * 5); this.dispatch.step(STEP * 5); } } this.traffic.step(this.time); this.walkers.step(this.time, STEP); if (!this.quiet) this.contact.step(STEP);
    if (!this.quiet && this.sub % (SUB * 10) === 0) this.keep();
  }
  // Put everyone where the others can see them.
  gather() {
    const P = this.pool, S = this.self, c = this.car, b = c.box(Q); this.bodies.clear(); let n = 0; for (const m of this.traffic.list) if (!m.dead) this.bodies.add(this.traffic.body(m, P[n++] ||= {})); for (const m of this.walkers.list) if (!m.dead) this.bodies.add(this.walkers.body(m, P[n++] ||= {}));
    S.x = b.x; S.z = b.z; S.fx = b.fx; S.fz = b.fz; S.hl = b.hz; S.hw = b.hx; S.vx = c.vel.x; S.vz = c.vel.z; S.slows = c.vLocal.z > .3 && this.driver.foot > .12; S.who = c; this.bodies.add(S);
  }
  #touch() {
    const c = this.car, b = c.box(Q); for (let i = Math.floor((b.x - 6) / 16); i <= Math.floor((b.x + 6) / 16); i++) for (let j = Math.floor((b.z - 6) / 16); j <= Math.floor((b.z + 6) / 16); j++) for (const p of this.lots.get(i * 4096 + j) || []) {
      if (p.gone || (p.x - b.x) ** 2 + (p.z - b.z) ** 2 > 30) continue; const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1, v = (c.vel.x * dx + c.vel.z * dz) / d; if (v < 1.5) continue; A.x = b.x; A.z = b.z; A.fx = b.fx; A.fz = b.fz; A.hl = b.hz; A.hw = b.hx; const k = this.#shape(p, B); if (overlap(A, k, .13)) { const s = this.contact.uproot(p, v); this.bodies.add(this.traffic.body(s, {})); }
    }
    this.#rails(b); const hit = this.contact.player(c); if (hit) { this.touched = Math.max(this.touched, hit); c.carHit = Math.max(c.carHit || 0, hit); }
    for (const h of c.hits) if (h.v > .8) this.note({ type: 'post', x: h.x, z: h.z, v: h.v, tag: h.tag }); c.hits.length = 0; const w = c.lastWallImpact || 0; if (w > .8) this.note({ type: 'wall', x: c.pos.x, z: c.pos.z, v: w, by: c, tag: c.wallTag }); c.lastWallImpact = 0;
  }
  // Trains do not stop for a car on the rails.
  #rails(b) {
    if (this.time < (this.struck || 0)) return; const R = this.railway; for (const c of this.T.crossings) { if ((c.x - b.x) ** 2 + (c.z - b.z) ** 2 > 900) continue; for (const r of R.active(this.time, RUNS)) { const w = R.ways[r.track]; w.line.locate(b.x, b.z, Q2); const x = w.dir > 0 ? Q2.s : w.length - Q2.s, head = r.head(this.time), along = b.fx * Q2.tx + b.fz * Q2.tz, across = Math.abs(b.fx * Q2.tz - b.fz * Q2.tx), wide = b.hz * across + b.hx * Math.abs(along), long = b.hz * Math.abs(along) + b.hx * across; if (Q2.d > TRAIN.width / 2 + wide - .05 || x < head - TRAIN_LENGTH - long || x > head + long) continue;
      const v = r.speed(this.time), s = w.dir, car = this.car; this.struck = this.time + 4; car.vel.x += s * Q2.tx * v * .7; car.vel.z += s * Q2.tz * v * .7; car.vel.y += v * .04; car.angVel.y += v * .12 * (Q2.off > 0 ? 1 : -1); this.touched = Math.max(this.touched, v); this.note({ type: 'train', x: b.x, z: b.z, v, own: car.speed }); return; } }
  }
  #shape(p, o) { const w = p.walls; o.x = p.x; o.z = p.z; o.fx = Math.sin(p.yaw); o.fz = Math.cos(p.yaw); o.hl = Math.max(w[1]?.l || 0, w[0]?.l || 0) / 2 + .06; o.hw = Math.min(w[1]?.l || 9, w[0]?.l || 9) / 2 + .03; return o; }

  // What the others can tell about the learner: where he stands, which way he means to go, and whether he has reason to wait.
  #mind() {
    const c = this.car, S = this.self, D = this.driver, v = c.vLocal.z, dt = STEP * 5, b = c.box(Q), yaw = Math.atan2(b.fx, b.fz); S.still = Math.abs(v) < .25 ? S.still + dt : 0; const at = this.lanes.find(b.x, b.z, yaw, 4.2); this.at = at; S.edge = false; S.reason = false; if (!at) { this.intent = null; S.edge = true; return; }
    const w = at.way, side = D.hazard ? 0 : D.side, y = this.intent ||= { turns: [] }; y.v = Math.max(0, v); y.still = S.still; y.front = b.hz; y.rear = b.hz; y.s = at.s; if (w.turn) { y.on = w; y.turns = [w]; y.to = 0; } else {
      const want = side > 0 ? LEFT : side < 0 ? RIGHT : STRAIGHT; let turns = w.next.filter((t) => t.way === want); if (!turns.length) turns = w.next; y.on = null; y.turns = turns; y.to = (turns[0]?.leave ?? w.length) - at.s; S.edge = at.off > .55 && w.room[0] - at.off - b.hx < .75 || D.hazard;
      if (w.kind === 'signal') { const d = w.stop - at.s - b.hz; if (d > -1.5 && d < 60 && turns[0]) { this.signals.light(turns[0].node.i, w.edge.i, w.dir ? 0 : 1, this.time, LIGHT); if (LIGHT.state !== 'g') S.reason = true; } } else if (w.kind === 'stop' && w.stop - at.s < 9 && S.still < 9) S.reason = true;
      for (const r of w.rail) if (r.s0 - at.s < 40 && r.s1 > at.s) { const g = this.railway.gate(r.i, this.time, GATE); if (g.ringing || g.down > .05) S.reason = true; }
      for (const z of w.zebra) { const l = this.walkers.ways.zebras.get(w.edge.i * 16 + z.j); if (z.s - at.s < 9 && z.s > at.s && (l?.on.length || l?.wait.length)) S.reason = true; }
    }
    if (side < 0 && w.turn && w.way === RIGHT) S.reason = true; for (const o of this.bodies.near(b.x + b.fx * 6, b.z + b.fz * 6, 6, A.list ||= [])) if (o.kind !== 'player' && Math.hypot(o.vx, o.vz) < 1.5 && Math.abs((o.x - b.x) * b.fz - (o.z - b.z) * b.fx) < o.hw + .9 && (o.x - b.x) * b.fx + (o.z - b.z) * b.fz > 1) S.reason = true;
  }

  // How everybody else behaves: calm, normal or chaos.
  temper(mood) { this.dispatch.mode = mood; if (mood === 'calm') this.dispatch.reset(); this.mood = this.traffic.mood = MOODS[mood] || MOODS.normal; }
  // The town ends here. Whoever drives out of it comes back in on the nearest street.
  get outside() { const p = this.car.pos; return Math.max(Math.abs(p.x), Math.abs(p.z)) > this.T.half + 3; }
  turnBack() {
    const p = this.car.pos, h = this.T.half - 9, list = this.lanes.lanes.filter((l) => l.edgeIn && l.car && l.length > 14).map((l) => { l.line.at(0, Q); return { l, d: Math.hypot(Q.x - p.x, Q.z - p.z) + (l.open ? 0 : 60) }; }).sort((a, b) => a.d - b.d);
    for (const { l } of list) for (let s = 1; s < l.length - 8; s++) { l.line.at(s, Q); if (Math.max(Math.abs(Q.x), Math.abs(Q.z)) < h) return this.#onto(l, s, 5); } return this.toRoad();
  }
  // Sets the car straight on the nearest street, facing more or less the way it did.
  toRoad() {
    const b = this.car.box({}); let best = null, at = 0, d = Infinity; for (const l of this.lanes.lanes) { if (!l.car || l.length < 12) continue; l.line.locate(b.x, b.z, Q); const m = Q.d + (Q.tx * b.fx + Q.tz * b.fz < 0 ? 4 : 0) + (l.open ? 0 : 3); if (m < d) { d = m; best = l; at = Q.s; } } if (!best) return false;
    let s = Math.max(4, Math.min(best.length - 5, at)); for (const r of best.rail) if (s > r.s0 - 4 && s < r.s1 + 4) s = Math.max(4, r.stop - 3.5); return this.#onto(best, s, 0);
  }
  #onto(lane, s, v) {
    lane.line.smooth(s, Q); const { x, z, tx, tz } = Q, c = this.car; for (const m of this.traffic.list) if (Math.hypot(m.px - x, m.pz - z) < (v ? 16 : 7)) this.traffic.drop(m); for (const m of this.walkers.list) if (Math.hypot(m.px - x, m.pz - z) < 3) this.walkers.drop(m);
    this.place({ x, z, yaw: Math.atan2(tx, tz) }); if (v) { c.vel.set(tx * v, 0, tz * v); c.prevVel.copy(c.vel); for (const w of c.wheels) w.omega = v / c.spec.wheelRadius; } this.#anew(); return true;
  }
  // From the station again, with the street as it is.
  again() { const at = this.begin(); for (const m of this.traffic.list) if (Math.hypot(m.px - at.x, m.pz - at.z) < 9) this.traffic.drop(m); this.place(at); this.trip = 0; this.#anew(); }
  #anew() { this.dispatch.reset(); this.past.length = 0; this.events.length = 0; this.touched = 0; this.struck = 0; this.coach.reset(); this.gather(); this.keep(); }

  // ---- memory ----
  keep() {
    const c = this.car, D = this.driver, q = c.q; this.past.push({ dispatch: { ...this.dispatch.state }, time: this.time, sub: this.sub, trip: this.trip, car: { x: c.pos.x, y: c.pos.y, z: c.pos.z, q: [q.x, q.y, q.z, q.w], v: [c.vel.x, c.vel.y, c.vel.z], w: [c.angVel.x, c.angVel.y, c.angVel.z], wheels: c.wheels.map((w) => [w.omega, w.angle, w.s]), gear: c.gear, auto: c.auto, rpm: c.engineW }, hand: D.snapshot(), cars: this.traffic.list.map((m) => ({ m, s: { ...m, plan: m.plan.slice(), seen: [], ahead: null } })), folk: this.walkers.list.map((m) => ({ m, s: { ...m } })), uprooted: this.uprooted.length });
    if (this.past.length > KEEP) this.past.shift();
  }
  // Goes back about `sec` seconds. The people are the same, but what they do next is up to them.
  rewind(sec = 10) {
    const P = this.past; if (!P.length) return 0; const from = this.time; let i = P.length - 1; while (i > 0 && (P[i].time > from - sec || Math.hypot(...P[i].car.v) > 17)) i--; const k = P[i], c = this.car, D = this.driver; P.length = i + 1; this.struck = 0; this.time = k.time; this.dispatch.state = { ...k.dispatch }; this.dispatch.target = this.dispatch.paths = null; this.sub = k.sub; this.trip = k.trip; this.events.length = 0; this.touched = 0; this.coach.reset();
    while (this.uprooted.length > k.uprooted) { const p = this.uprooted.pop(); p.gone = false; for (const q of p.walls) q.off = false; for (const q of p.posts) q.off = false; }
    c.reset(new V3(k.car.x, k.car.y, k.car.z), 0, true); c.pos.set(k.car.x, k.car.y, k.car.z); [c.q.x, c.q.y, c.q.z, c.q.w] = k.car.q; c.vel.set(...k.car.v); c.prevVel.copy(c.vel); c.angVel.set(...k.car.w); c._updateBasis(); c.auto = k.car.auto; c.gear = c.shiftTarget = k.car.gear; c.engineW = k.car.rpm; c.wheels.forEach((w, j) => { [w.omega, w.angle, w.s] = k.car.wheels[j]; }); c.scrape = null; c.hits.length = 0; c.lastWallImpact = 0; D.restore(k.hand);
    // Back to where they were, but not sharing the plans that have been kept.
    this.traffic.recall(k.cars.map(({ m, s }) => Object.assign(m, s, { plan: s.plan.slice(), seen: [], dead: false }))); this.walkers.recall(k.folk.map(({ m, s }) => Object.assign(m, s, { dead: false }))); this.look(); this.gather(); return from - this.time;
  }
}
