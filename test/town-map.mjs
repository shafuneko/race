// The street map: one connected town to drive through, lights that never let two streets go at once, bars that are down for every train.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { KIND, TownSurface } from '../src/sim/town/surface.js';
import { extras } from '../src/sim/town/extras.js';
import { Lanes } from '../src/sim/town/lanes.js';
import { Railway, Signals, TRAIN_LENGTH } from '../src/sim/town/signals.js';
import { TownWorld } from '../src/sim/town/world.js';

const file = new URL('../assets/town/yaho.json', import.meta.url), T = readTown(JSON.parse(readFileSync(file, 'utf8'))), S = new TownSurface(T), X = extras(T, S), L = new Lanes(T, S), Q = {}, G = {};
const inside = (x, z, m = 0) => Math.max(Math.abs(x), Math.abs(z)) < T.half - m;

// ---- the file ----
assert.ok(statSync(file).size < 6e6, 'the map stays small enough to fetch'); for (const name of ['OpenStreetMap', 'PLATEAU', '国土地理院']) assert.ok(T.credit.some((c) => c.includes(name)), 'credits ' + name);
assert.ok(T.half >= 700 && T.edges.length > 700 && T.buildings.length > 4500 && T.nodes.filter((n) => n.signal).length >= 8 && T.crossings.length === 4);
for (const e of T.edges) { assert.ok(e.width > 1.4 && e.width < 32, `width ${e.width}`); assert.ok(e.limit >= 20 && e.limit <= 60); assert.ok(T.nodes[e.a] && T.nodes[e.b]); if (e.rank < 3 && !e.oneway && e.lanes.length === 1 && !e.pocket) assert.ok(e.limit <= 40); }

// ---- the ground: no holes, no steps in the road ----
for (let z = -T.view; z < T.view; z += 7) for (let x = -T.view; x < T.view; x += 7) { const h = S.height(x, z); assert.ok(Number.isFinite(h) && h > -20 && h < 12, `height at ${x},${z}`); }
const open = L.lanes.filter((l) => l.open), P = { nx: 0, ny: 1, nz: 0 }; let rough = 0, off = 0, tight = 0, len = 0;
for (const l of open) for (let s = 1; s < l.length - 1; s += 1) {
  l.line.smooth(s, Q); if (!inside(Q.x, Q.z, 4)) continue; len++; const a = S.height(Q.x, Q.z), b = S.height(Q.x + Q.tx * .5, Q.z + Q.tz * .5); if (Math.abs(b - a) > .09) rough++;
  const k = S.at(Q.x, Q.z); if (![KIND.road, KIND.deck, KIND.concrete, KIND.asphalt].includes(k)) off++; S.gap(Q.x, Q.z, Q.tx, Q.tz, 3, G); if (G.hi - G.lo < 1.75) tight++;
  S.query(Q.x, Q.z, 0, P); assert.ok(Number.isFinite(P.y) && P.ny > .9, 'nearly level');
}
assert.ok(len > 12000, `lanes to drive on: ${len} m`); assert.ok(rough < len * .002, `steps in the road: ${rough}`); assert.ok(off < len * .004, `off the road: ${off}`); assert.equal(tight, 0, 'a car fits everywhere');

// ---- one town: nearly every street can be reached, and nothing is a trap ----
{
  // From the station, changing lanes where there are two, and back in from the edges of the map.
  const near = (x, z) => open.reduce((m, l) => { l.line.locate(x, z, Q); return Q.d < m.d ? { d: Q.d, l } : m; }, { d: Infinity }).l, seen = new Set(), go = [near(78, -50)]; let turned = false;
  while (go.length) { const l = go.pop(); if (seen.has(l)) continue; seen.add(l); for (const t of l.next) if (t.car && t.to.open) go.push(t.to); for (let k = 0; k < l.edge.lanes.length; k++) { const q = L.of(l.edge, l.dir, k); if (q?.open) go.push(q); } if (l.edgeOut && !turned) { turned = true; for (const q of open) if (q.edgeIn) go.push(q); } }
  assert.ok(turned); assert.ok(seen.size > open.length * .92, `reached ${seen.size} of ${open.length}`); for (const l of open) assert.ok(l.edgeOut || l.next.some((t) => t.car && t.to.open), 'no dead end for through traffic');
}

// ---- traffic lights ----
{
  const lights = new Signals(T), A = {}, B = {}, C = {}; let greens = 0; for (const [node, plan] of lights.plans) for (let t = 0; t < 2 * plan.cycle; t += .5) {
    const now = [new Set(), new Set()]; for (const [e, end] of plan.node.ends) { const s = lights.light(node, e.i, end, t, A).state, k = plan.legs.get(e.i * 2 + end); now[k].add(s); const w = lights.walk(node, e.i, end, t, B); if (w.state !== 'r') assert.equal(s, 'r', 'people cross in front of standing cars'); if (w.state === 'g') greens++; const u = lights.light(node, e.i, end, t + plan.cycle, C); assert.equal(u.state, s, 'the same every round'); }
    assert.ok(now[0].size <= 1 && now[1].size <= 1); const [a] = now[0], [b] = now[1]; assert.ok(!a || !b || a === 'r' || b === 'r', `both ways ${a}/${b}`);
  } assert.ok(greens > 0); assert.equal(lights.light(-1, 0, 0, 0), null);
}

// ---- trains and bars ----
{
  const R = new Railway(T), K = {}; let trains = 0; for (const g of R.gates) for (const c of g.crossing.tracks) for (const r of R.runs) {
    if (r.track !== c.track || r.start > 2400) continue; const w = R.ways[r.track], x = w.dir > 0 ? c.s : w.length - c.s, a = r.when(x), b = r.when(x + TRAIN_LENGTH); assert.ok(b > a); trains++;
    for (let t = a - 3; t <= b; t += .5) { R.gate(g.crossing.i ?? R.gates.indexOf(g), t, K); assert.ok(K.ringing && K.down > .99 && K.late > .99, 'bars are down'); } let warn = 0; for (let t = a; t > a - 80; t -= .5) { if (!R.gate(R.gates.indexOf(g), t, K).ringing) break; warn = a - t; } assert.ok(warn >= 20, `bells ${warn} s ahead`);
  } assert.ok(trains > 20); for (let i = 0; i < R.gates.length; i++) { let shut = 0; for (let t = 0; t < 1800; t++) if (R.gate(i, t, K).ringing) shut++; assert.ok(shut < 1800 * .55, `gate ${i} is shut for ${shut} s of 1800`); }
  for (const r of R.runs.slice(0, 40)) { for (let t = r.start; t < r.end - 1; t += 1) { const d = r.head(t + 1) - r.head(t); assert.ok(d > -1e-6 && d < 20.6, 'never backwards'); } const [on, shut] = r.doors; assert.ok(shut > on && Math.abs(r.speed((on + shut) / 2)) < 1e-6, 'stands with its doors open'); }
}

// ---- what stands about ----
{
  let bad = 0; for (const p of X.parked) for (const l of open) { l.line.locate(p.x, p.z, Q); if (Q.d < 1.3) bad++; } assert.ok(bad <= 2, `parked in a lane: ${bad}`); assert.ok(X.parked.length > 1200); const grid = new Map(); let near = 0; for (const p of X.parked) { const k = Math.round(p.x / 3) + ':' + Math.round(p.z / 3); for (const q of grid.get(k) || []) if (Math.hypot(p.x - q.x, p.z - q.z) < 1.2) near++; grid.set(k, [...(grid.get(k) || []), p]); } assert.equal(near, 0, 'one car to a place');
  const W = new TownWorld(T, { seed: 3, counts: { cars: 0, cycles: 0, bikes: 0, stopped: 0 }, walkers: 0 }), b = W.car.box({}); assert.equal(S.at(b.x, b.z), KIND.road, 'starts on the street'); assert.ok(S.wallAt(b.x, b.z) === null);
}
console.log('town-map OK');
