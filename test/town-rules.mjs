// What the instructor notices, rule by rule: every breach once, and nothing to say about the same place driven properly.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { LEFT, RIGHT, STRAIGHT } from '../src/sim/town/lanes.js';

const T = readTown(JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url), 'utf8')));
const W = new TownWorld(T, { seed: 5, mood: 'calm', counts: { cars: 0, cycles: 0, bikes: 0, stopped: 0 }, walkers: 0 }), { lanes: { lanes }, signals, railway } = W, Q = {}, P = {}, hz = W.car.box({}).hz;
W.traffic.step = W.walkers.step = () => {}; W.contact.step = () => {};

// Moves the car like a chess piece: the rules only ask where it is, how fast it goes and which lamp is on.
function put(x, z, fx, fz, v) {
  const c = W.car, k = c.spec.wheelbase * (.5 - c.spec.frontWeight), yaw = Math.atan2(fx, fz); c.pos.set(x - fx * k, W.S.height(x, z) + .55, z - fz * k); Object.assign(c.q, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }); c._updateBasis(); c.vel.set(fx * v, 0, fz * v); c.vLocal.set(0, 0, v);
}
const tick = () => { W.time += .02; W.sub += 20; W.tick(); };
const fresh = (time = W.time) => { W.traffic.list.length = 0; W.walkers.list.length = 0; for (const l of W.walkers.ways.zebras.values()) l.on.length = l.wait.length = 0; W.time = time; W.driver.reset(); W.coach.reset(); W.events.length = 0; W.sub = 0; };
// path: [lane or turn, from, to], in metres of the middle of the car. halts: where the nose stops, for how long.
function ride(path, { v = 6, halts = [], side = 0, off = 0, reverse = false } = {}) {
  let left = halts.map((h) => ({ ...h })); if (side) W.driver.signal(side);
  for (const [w, a, b] of path) for (let s = a; s < b;) {
    const h = left.find((h) => h.way === w && s + hz >= h.at); const now = h ? 0 : v; if (h && (h.sec -= .02) <= 0) left = left.filter((q) => q !== h);
    w.line.at(s, Q); const f = reverse ? -1 : 1; put(Q.x + Q.tz * off, Q.z - Q.tx * off, Q.tx * f, Q.tz * f, now); tick(); s += now * .02;
  }
  return W.events.filter((e) => e.type === 'rule').map((e) => e.key);
}
const inside = (l) => Math.max(...[...l.line.p].map(Math.abs)) < T.half - 5, plain = (l) => l.car && inside(l) && !l.rail.length && !l.zebra.length;

// ---- red lights ----
{
  const l = lanes.find((l) => l.kind === 'signal' && l.length > 35 && l.car && inside(l) && !l.rail.length && l.zebra.every((z) => z.light) && l.next.some((t) => t.way === STRAIGHT)), go = l.next.find((t) => t.way === STRAIGHT), node = go.node.i, end = l.dir ? 0 : 1; assert.ok(l);
  const state = (t) => ({ ...signals.light(node, l.edge.i, end, t) }), when = (want, spare) => { for (let t = 100; t < 400; t += .25) { const q = state(t); if (q.state === want && q.left > spare) return t; } throw new Error(want); };
  const from = Math.max(1, l.stop - 20), lead = (l.stop + .4 - from - hz) / 6, path = [[l, from, go.leave], [go, 0, go.length * .7]];
  const at = (want, spare) => fresh(when(want, spare) - lead); at('r', 3); assert.deepEqual(ride(path), ['red']); at('g', 5); assert.deepEqual(ride(path), []); at('y', 1); assert.deepEqual(ride(path), [], 'amber is not red');
  // Waiting on the line for green.
  const t = when('r', 6); fresh(t - lead); assert.deepEqual(ride(path, { halts: [{ way: l, at: l.stop - .5, sec: state(t).left + 1 }] }), []);
}

// ---- stop signs ----
{
  const all = lanes.filter((l) => l.kind === 'stop' && l.length > 22 && plain(l) && l.next[0]?.car); assert.ok(all.length > 20, 'stop signs: ' + all.length);
  for (const l of all.slice(0, 12)) {
    const go = l.next[0], path = [[l, Math.max(1, l.stop - 16), go.leave], [go, 0, go.length]], side = go.way === LEFT ? 1 : go.way === RIGHT ? -1 : 0, sec = .4;
    fresh(); W.coach.step(.1); assert.deepEqual(ride(path, { v: 4, side }), ['stop'], 'rolled through ' + l.i); fresh(); assert.deepEqual(ride(path, { v: 1, side }), ['stop'], 'walking pace is not a stop');
    fresh(); assert.deepEqual(ride(path, { v: 4, side, halts: [{ way: l, at: l.stop - .6, sec }] }), []); fresh(); assert.deepEqual(ride(path, { v: 4, side, halts: [{ way: l, at: l.stop - 4, sec }] }), [], 'behind another car'); fresh(); assert.deepEqual(ride(path, { v: 4, side, halts: [{ way: l, at: l.stop - 12, sec }] }), ['stop'], 'too early');
    // The sign shows ahead until the stop has been made.
    fresh(); ride([[l, Math.max(1, l.stop - 16), l.stop - 6 - hz]], { v: 4 }); assert.equal(W.coach.ahead?.kind, 'stop'); assert.ok(Math.abs(W.coach.ahead.d - 6) < 1);
  }
}

// ---- level crossings ----
{
  // The way to a place on a lane, `back` metres of it, through the corners before.
  const lead = (l, s, back) => { const t = l.prev.find((t) => t.car && t.way === STRAIGHT) || l.prev.find((t) => t.car); if (s - back >= 0 || !t) return [[l, Math.max(0, s - back), s]]; return [...lead(t.from, t.leave, back - (s - t.enter) - t.length), [t, 0, t.length], [l, t.enter, s]]; };
  const after = (l, s, on) => { const t = l.next.find((t) => t.car && t.way === STRAIGHT) || l.next.find((t) => t.car); if (s + on <= l.length || !t) return [[l, s, Math.min(l.length, s + on)]]; return [[l, s, t.leave], [t, 0, t.length], ...after(t.to, t.enter, on - (t.leave - s) - t.length)]; };
  let n = 0; for (const l of lanes) for (const r of l.rail) {
    if (!l.car) continue; n++; const s = Math.max(0, r.s0), path = [...lead(l, s, 17), ...after(l, s, r.s1 - s + 6)], spans = railway.gates[r.i].spans, k = spans.findIndex((q, i) => i && q[0] - spans[i - 1][1] > 45), quiet = spans[k - 1][1] + 8, loud = spans[k][0] + 9;
    // Some approaches also have a separate stop line, tested above.
    // The line may lie in the corner before, so the halt is counted along the whole path.
    const middle = 17 - (s - r.stop) - .5 - hz, run = (sec) => { let gone = 0; const halts = []; if (sec) for (const [way, a, b] of path) { if (gone + b - a >= middle && !halts.length) halts.push({ way, at: a + middle - gone + hz, sec }); gone += b - a; } return ride(path, { v: 5, halts }).filter((key) => key !== 'lamp' && key !== 'stop'); };
    fresh(quiet); assert.deepEqual(run(0), ['rail'], 'straight over gate ' + r.i); fresh(quiet); assert.deepEqual(run(.5), [], `stopped at gate ${r.i}, lane ${l.i}`); fresh(loud); assert.deepEqual(run(0), ['shut']); fresh(loud); assert.deepEqual(run(1), ['shut'], 'stopping first does not help while the bells ring');
  } assert.ok(n >= 4, 'ways over the rails: ' + n);
}

// ---- speed ----
for (const limit of [20, 30]) {
  const l = lanes.find(l => plain(l) && l.length > 90 && Math.round(l.limit*3.6) === limit);
  assert.ok(l, 'a long street at ' + limit + ' km/h');
  const path = [[l, 3, l.length - 14]], k = l.limit;
  fresh(); assert.deepEqual(ride(path, { v: k + 12 / 3.6 }), ['speed']); assert.equal(W.events.at(-1).limit, limit); fresh(); assert.deepEqual(ride(path, { v: k + 6 / 3.6 }), []); fresh(); assert.deepEqual(ride(path, { v: k }), []);
}

// ---- lamps ----
for (const way of [LEFT, RIGHT, STRAIGHT]) {
  let n = 0; for (const l of lanes) {
    const go = l.next.find((t) => t.way === way && t.car); if (!plain(l) || !go || l.kind === 'signal' || l.length < 14 || go.node.ends.length < 3 || !plain(go.to) || go.to.length < 12) continue; if (++n > 8) break; const side = way === LEFT ? 1 : way === RIGHT ? -1 : 0, halts = l.stop === null ? [] : [{ way: l, at: l.stop - .5, sec: .5 }];
    const path = [[l, Math.max(1, l.length - 12), go.leave], [go, 0, go.length], [go.to, go.enter, go.enter + 5]]; fresh(); assert.deepEqual(ride(path, { v: 4, halts }), side ? ['lamp'] : [], `${l.i} to ${go.to.i}`); if (side) assert.equal(W.events[0].side, side); fresh(); assert.deepEqual(ride(path, { v: 4, halts, side }), []);
    if (side) { fresh(); assert.deepEqual(ride(path, { v: 4, halts, side: -side }), ['lamp'], 'the other lamp will not do'); }
  } assert.ok(n > 5, 'corners: ' + n);
}

// ---- people on the stripes ----
{
  const ways = W.walkers.ways; let n = 0; for (const l of lanes) for (const z of l.zebra) {
    if (n > 5 || z.light || !l.car || !inside(l) || l.rail.length || z.s < 14 || l.stop !== null && l.stop < 14) continue; const link = ways.links.find((q) => q.kind === 'cross' && q.edge === l.edge && q.j === z.j), people = ways.zebras.get(l.edge.i * 16 + z.j); if (!link || !people) continue; n++;
    const path = [[l, z.s - 13, Math.min(l.length, z.s + 3)]], stand = (u) => { fresh(); const c = W.walkers.add(link, link.length * u, 1); c.link = link; people.on.push(c); return c; }, near = l.stop !== null && Math.abs(l.stop - z.s) < 9, halts = near ? [{ way: l, at: l.stop - .5, sec: .5 }] : [];
    stand(.5); assert.deepEqual(ride(path, { v: 4, halts }), ['zebra']); if (!near) { stand(.5); ride([[l, z.s - 13, z.s - 8]], { v: 4 }); assert.equal(W.coach.ahead?.kind, 'zebra', 'the crossing is pointed out'); } fresh(); assert.deepEqual(ride(path, { v: 4, halts }), [], 'nobody there'); assert.equal(W.coach.ahead, null);
  } assert.ok(n > 4, 'zebras without a light: ' + n);
}

// ---- passing a cyclist ----
{
  const l = lanes.find((l) => plain(l) && l.length > 70 && l.stop === null && l.edge.width > 7) || lanes.find((l) => plain(l) && l.length > 70), path = [[l, 6, 50]];
  const pass = (air, v) => { fresh(); const m = W.traffic.add('cycle', l, 28, { v: 3 }); l.line.at(28, P); const d = W.car.box({}).hx + .3 + air; m.px = P.x + P.tz * d; m.pz = P.z - P.tx * d; m.fx = P.tx; m.fz = P.tz; m.v = 3; m.state = 'drive'; return ride(path, { v }); };
  assert.deepEqual(pass(.45, 7), ['cycle']); assert.deepEqual(pass(1.05, 7), [], 'a metre of air'); assert.deepEqual(pass(.45, 5), [], 'or gently');
}

// ---- the wrong side ----
{
  const l = lanes.find((l) => plain(l) && !l.edge.oneway && l.length > 80 && l.off > 1.3 && l.off < 2.4 && l.edge.lanes.length === 1), path = [[l, 6, 60]], right = -2 * l.off; assert.ok(l);
  fresh(); assert.deepEqual(ride(path, { v: 6, off: right }), ['right']); fresh(); assert.deepEqual(ride(path, { v: 6 }), []); fresh(); assert.deepEqual(ride([[l, 6, 20]], { v: 6, off: right }), [], 'round something in the way');
  const one = lanes.find((l) => plain(l) && l.edge.oneway && l.length > 40); assert.ok(one); fresh(); assert.deepEqual(ride([[one, 6, 30]], { v: 5, reverse: true }), ['oneway']); fresh(); assert.deepEqual(ride([[one, 6, 30]], { v: 5 }), []);
}
console.log('town-rules OK');
