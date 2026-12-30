// The instructor in the passenger seat: sees which sign comes next, and notes what the learner does against the rules of the road.
import { LEFT, STRAIGHT } from './lanes.js';

const LIGHT = {}, GATE = {}, Q = {}, HALT = .35;          // slower than this counts as a stop, m/s
const PAUSE = { speed: 25, cycle: 15, right: 20, zebra: 8 };

export class Coach {
  constructor(world) { this.w = world; this.reset(); }
  reset() { this.lane = null; this.fronts = new Map(); this.halted = new Set(); this.said = {}; this.over = 0; this.wrong = 0; this.against = 0; this.lamp = { 1: -99, '-1': -99 }; this.ahead = null; }
  #say(key, more) { const t = this.w.time; if (t - (this.said[key] ?? -99) < (PAUSE[key] || 5)) return; this.said[key] = t; const c = this.w.car; this.w.note({ type: 'rule', key, x: c.pos.x, z: c.pos.z, v: c.speed, ...more }); }

  // Ten times a second, after the world has found the lane the car is on.
  step(dt) {
    const { w } = this, D = w.driver, at = w.at, v = w.car.vLocal.z, t = w.time, b = w.car.box(Q); if (D.side) this.lamp[D.side] = t; this.ahead = null; this.#passing(b, v); this.#sides(dt, b, v, at); if (!at) { this.fronts.clear(); this.over = 0; return; }
    const l = at.way, kmh = v * 3.6, limit = l.limit * 3.6, was = this.fronts, now = this.fronts = new Map(); this.over = kmh > limit + 9 ? this.over + dt : kmh < limit + 3 ? 0 : this.over; if (this.over > 2.5) { this.over = 0; this.#say('speed', { limit: Math.round(limit) }); }
    // Half way round a corner the nose may still be short of the line it leaves, or already at the one it comes to.
    if (l.turn) { this.#lane(l.from, l.leave + at.s + b.hz, v, was, now, b); this.#lane(l.to, l.enter - l.length + at.s + b.hz, v, was, now, b); return; }
    const turned = this.lane && this.lane !== l && this.lane.next.find((q) => q.to === l); if (turned && turned.way !== STRAIGHT && turned.node.ends.length > 2) { const side = turned.way === LEFT ? 1 : -1; if (t - this.lamp[side] > 10) this.#say('lamp', { side }); }
    if (this.lane !== l) { for (const k of this.halted) if (k[0] !== l) this.halted.delete(k); this.lane = l; } this.#lane(l, at.s + b.hz, v, was, now, b);
  }
  // Lines, rails and stripes of one lane; `front` is how far along it the nose has come.
  #lane(l, front, v, was, now, b) {
    const { w } = this, from = was.get(l) ?? front, t = w.time; now.set(l, front); const crossed = (s) => from < s && front >= s && v > .4, next = (kind, d, more) => { if (d > -1 && d < 75 && (!this.ahead || d < this.ahead.d)) this.ahead = { kind, d, ...more }; };
    const near = (what, s, reach) => { for (const k of this.halted) if (k[0] === l && k[1] === what) return true; const d = s - front; if (Math.abs(v) < HALT && d > -.9 && d < reach) { this.halted.add([l, what]); return true; } return false; };
    if (l.stop !== null) {
      if (l.kind === 'signal') { const g = l.next[0]; if (g && crossed(l.stop + .4)) { w.signals.light(g.node.i, l.edge.i, l.dir ? 0 : 1, t, LIGHT); if (LIGHT.state === 'r') this.#say('red'); } }
      else { const ok = near('stop', l.stop, 5.5); if (!ok) next('stop', l.stop - front); if (crossed(l.stop + 1) && !ok) this.#say('stop'); }
    }
    for (const r of l.rail) { const ok = near(r.i, r.stop, 7); if (!ok) next('rail', r.stop - front); if (crossed(r.s0 - .4)) { const g = w.railway.gate(r.i, t, GATE); if (g.ringing || g.down > .15) this.#say('shut'); else if (!ok) this.#say('rail'); } }
    for (const z of l.zebra) { const people = w.walkers.ways.zebras.get(l.edge.i * 16 + z.j); if (!people) continue; if (!z.light && (people.wait.length || people.on.length)) next('zebra', z.s - front); if (crossed(z.s - 1) && v > 1.4 && people.on.some((p) => { const dx = p.px - b.x, dz = p.pz - b.z; return Math.abs(dx * b.fz - dz * b.fx) < 3.6 && dx * b.fx + dz * b.fz > 0; })) this.#say('zebra'); }
  }
  // A cyclist needs a metre of air, or somebody who creeps past.
  #passing(b, v) { if (v < 5.6) return; for (const m of this.w.traffic.list) { if (!m.cycle || m.state !== 'drive') continue; const dx = m.px - b.x, dz = m.pz - b.z, along = dx * b.fx + dz * b.fz, side = Math.abs(dx * b.fz - dz * b.fx) - b.hx - .3; if (Math.abs(along) < b.hz && side < .85 && m.fx * b.fx + m.fz * b.fz > .7 && v - m.v > 2.5) this.#say('cycle'); } }
  // On the wrong half of the road, or the wrong way up a one-way street.
  #sides(dt, b, v, at) {
    if (v < 3) { this.wrong = this.against = 0; return; } const mine = at && !at.way.turn ? at : null, other = this.w.lanes.find(b.x, b.z, Math.atan2(-b.fx, -b.fz), 1.3), foreign = other && !other.way.turn && !other.way.edge.square ? other : null;
    this.wrong = foreign && mine && mine.off < -1.9 && Math.abs(foreign.off) < 1 ? this.wrong + dt : 0; if (this.wrong > 3.5) { this.wrong = 0; this.#say('right'); }
    this.against = foreign && foreign.way.edge.oneway && !at ? this.against + dt : 0; if (this.against > .8) { this.against = 0; this.#say('oneway'); }
  }
}
