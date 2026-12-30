// Traffic lights, trains and level crossings. Every state is a function of town time alone,
// so stepping back ten seconds needs nothing but the clock.
import { seeded } from './map.js';

const YELLOW = 3, CLEAR = 2.4;

export class Signals {
  constructor(T) {
    this.town = T; this.plans = new Map();
    for (const n of T.nodes) {
      if (!n.signal) continue; const main = new Set(n.through.map(([e, end]) => e * 2 + end)), trunk = n.ends.some(([e]) => e.lanes.length > 1), a = trunk ? 46 : 32, b = trunk ? 24 : 20;
      const legs = new Map(); for (const [e, end] of n.ends) legs.set(e.i * 2 + end, main.has(e.i * 2 + end) ? 0 : 1);
      this.plans.set(n.i, { node: n, legs, green: [a, b], cycle: a + b + 2 * (YELLOW + CLEAR), shift: (n.x * .061 + n.z * .043 + 400) % 97 });
    }
  }
  // 'g' go, 'y' amber, 'r' stop, null where there is no light. `left` is the time until the state changes.
  light(node, edge, end, t, out = STATE) {
    const p = this.plans.get(node); if (!p) return null; const k = p.legs.get(edge * 2 + end), [a, b] = p.green; let u = ((t + p.shift) % p.cycle + p.cycle) % p.cycle; const from = k ? a + YELLOW + CLEAR : 0, len = p.green[k]; u = (u - from + p.cycle) % p.cycle;
    if (u < len) { out.state = 'g'; out.left = len - u; } else if (u < len + YELLOW) { out.state = 'y'; out.left = len + YELLOW - u; } else { out.state = 'r'; out.left = p.cycle - u; } return out;
  }
  // The walking light across a leg runs with the traffic beside it: 'g', 'b' flashing, 'r'.
  walk(node, edge, end, t, out = WALK) {
    const p = this.plans.get(node); if (!p) return null; const k = 1 - p.legs.get(edge * 2 + end), [a] = p.green, from = k ? a + YELLOW + CLEAR : 0, len = p.green[k], u = ((t + p.shift - from) % p.cycle + p.cycle) % p.cycle;
    if (u > .8 && u < len - 9) { out.state = 'g'; out.left = len - 9 - u; } else if (u >= len - 9 && u < len - 4) { out.state = 'b'; out.left = len - 4 - u; } else { out.state = 'r'; out.left = u < .8 ? .8 - u : p.cycle - u + .8; } return out;
  }
}
const STATE = {}, WALK = {};

// ---- railway ----
export const TRAIN = { cars: 6, car: 20, width: 2.95, cruise: 20.5, brake: .85, pull: .72 };
export const TRAIN_LENGTH = TRAIN.cars * TRAIN.car;
const WARN = 27, OPEN = 1.6;

export class Railway {
  constructor(T, seed = 5) {
    this.town = T; this.runs = [];
    // Trains keep left: the north track runs east, the south track west.
    this.ways = T.tracks.map((line, k) => {
      const east = line.at(line.length / 2).tx > 0, dir = (k === 0) === east ? 1 : -1; let lo = Infinity, hi = -Infinity;
      for (const p of T.platforms) for (let i = 0; i < p.length; i += 2) { const q = line.locate(p[i], p[i + 1]); if (q.d < 14) { lo = Math.min(lo, q.s); hi = Math.max(hi, q.s); } }
      // The head stops short of the leading end of the platform. Distances run in the direction of travel.
      const far = dir > 0 ? hi : line.length - lo, near = dir > 0 ? lo : line.length - hi; return { line, dir, stop: Math.min(far - 3, near + TRAIN_LENGTH + 6), length: line.length };
    });
    const rnd = seeded(seed); this.ways.forEach((w, k) => { let t = k ? 118 : 26; for (let i = 0; i < 400; i++) { this.runs.push(this.#plan(k, w, t, 24 + rnd() * 12)); t += 150 + rnd() * 170; } });
    this.gates = T.crossings.map((c) => {
      const spans = []; for (const r of this.runs) for (const q of c.tracks) if (q.track === r.track) { const w = this.ways[r.track], x = w.dir > 0 ? q.s : w.length - q.s; spans.push([r.when(x - 4) - WARN, r.when(x + TRAIN_LENGTH + 4) + OPEN]); }
      spans.sort((a, b) => a[0] - b[0]); const out = []; for (const s of spans) { const l = out[out.length - 1]; if (l && s[0] < l[1] + 7) l[1] = Math.max(l[1], s[1]); else out.push(s); } return { crossing: c, spans: out };
    });
  }
  #plan(track, w, start, dwell) {
    const { cruise: v, brake: b, pull: a } = TRAIN, xs = w.stop, xb = xs - v * v / (2 * b), t1 = xb / v, t2 = t1 + v / b, t3 = t2 + dwell, t4 = t3 + v / a, xa = xs + v * v / (2 * a), end = t4 + (w.length + TRAIN_LENGTH - xa) / v;
    const head = (u) => u < t1 ? v * u : u < t2 ? xs - b * (t2 - u) ** 2 / 2 : u < t3 ? xs : u < t4 ? xs + a * (u - t3) ** 2 / 2 : xa + v * (u - t4);
    const when = (x) => start + (x < xb ? x / v : x <= xs ? t2 - Math.sqrt(2 * (xs - x) / b) : x < xa ? t3 + Math.sqrt(2 * (x - xs) / a) : t4 + (x - xa) / v);
    return { track, start, end: start + end, head: (t) => head(t - start), speed: (t) => { const u = t - start; return u < t1 ? v : u < t2 ? b * (t2 - u) : u < t3 ? 0 : u < t4 ? a * (u - t3) : v; }, when, doors: [start + t2 + 1.2, start + t3 - 1.5] };
  }
  // Trains on the map now: head position along the direction of travel.
  active(t, out = []) { out.length = 0; for (const r of this.runs) if (t >= r.start && t <= r.end) out.push(r); return out; }
  // `s` is measured along the track polyline, whatever the direction of travel.
  spot(run, back, t, out = {}) { const w = this.ways[run.track], x = run.head(t) - back; w.line.at(w.dir > 0 ? x : w.length - x, out); if (w.dir < 0) { out.tx = -out.tx; out.tz = -out.tz; } return out; }
  // Directions of the trains the bells are ringing for: 1 along the first track's polyline, 2 against it.
  coming(i, t) { let bits = 0; const c = this.gates[i].crossing; for (const r of this.runs) { if (r.start > t + 1 || r.end < t) continue; for (const q of c.tracks) if (q.track === r.track) { const w = this.ways[r.track], x = w.dir > 0 ? q.s : w.length - q.s; if (t > r.when(x - 4) - WARN && t < r.when(x + TRAIN_LENGTH + 4)) { const a = this.town.tracks[c.tracks[0].track].at(c.tracks[0].s, P0), b = w.line.at(q.s, P1); bits |= (a.tx * b.tx + a.tz * b.tz) * w.dir > 0 ? 1 : 2; } } } return bits; }
  // Bells and lamps, and how far the bars are down (0 up, 1 down). The entry bars drop first.
  gate(i, t, out = GATE) {
    out.ringing = false; out.down = 0; out.late = 0; out.since = 0; out.next = Infinity;
    for (const [a, b] of this.gates[i].spans) {
      if (t < a) { out.next = a - t; break; } if (t > b + 5) continue;
      if (t <= b) { out.ringing = true; out.since = t - a; out.left = b - t; out.down = ease((t - a - 5) / 5.5); out.late = ease((t - a - 9) / 5.5); } else out.down = out.late = 1 - ease((t - b) / 4.2); break;
    }
    return out;
  }
}
const GATE = {}, P0 = {}, P1 = {}, ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
