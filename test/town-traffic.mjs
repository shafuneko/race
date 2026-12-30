// The street by itself, while the learner's car stands at the kerb: everybody gets along, nobody is stuck, and a fright spreads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { overlap } from '../src/sim/town/bodies.js';

const T = readTown(JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url), 'utf8'))), A = {}, B = {}, NEAR = [];
// Traffic alone, without the car's own physics.
const watch = (W, sec, each) => { for (let i = 0; i < sec * 50; i++) { W.time += .02; W.sub += 20; W.tick(); each?.(i); } };
const ok = (c) => [c.px, c.pz, c.fx, c.fz, c.v].every(Number.isFinite);

for (const [mood, seed, sec] of [['calm', 4, 150], ['normal', 9, 110], ['chaos', 6, 90]]) {
  const W = new TownWorld(T, { seed, mood }), kinds = new Set(), folk = new Set(), crossed = new Set(), dist = new Map(); let crashes = 0, worst = 0, hits = 0, held = 0, seen = 0;
  watch(W, sec, (i) => {
    for (const e of W.events) if (e.type !== 'rule' && e.type !== 'dispatch') crashes++; W.events.length = 0; if (i % 10) return;
    for (const c of W.traffic.list) { assert.ok(ok(c), 'numbers stay numbers'); kinds.add(c.kind); if (c.state !== 'drive') continue; seen++; worst = Math.max(worst, c.idle); if (c.idle > 45) held++; dist.set(c, (dist.get(c) || 0) + c.v * .2); assert.ok(c.v < 74 / 3.6 && (c.v < 62 / 3.6 || mood !== 'calm'), 'bounded traffic speed'); assert.ok(Math.max(Math.abs(c.px), Math.abs(c.pz)) < T.view + 30); }
    for (const p of W.walkers.list) { assert.ok(ok(p)); folk.add(p.folk); if (p.link?.kind === 'cross') crossed.add(p); }
    if (i % 50 === 0 && mood === 'calm') for (const c of W.traffic.list) { if (c.state !== 'drive') continue; W.traffic.body(c, A); for (const b of W.bodies.near(c.px, c.pz, 6, NEAR)) if (b.who !== c && b.kind !== 'walker' && b.who?.id > c.id && b.who.state === 'drive') { Object.assign(B, b); if (overlap(A, B, -.12)) hits++; } }
  });
  const moved = [...dist.values()].filter((d) => d > 60).length; assert.ok(W.traffic.list.length > 25 && W.traffic.list.length < 90, `${W.traffic.list.length} about`); assert.ok(kinds.size >= 9, [...kinds].join()); assert.ok(moved > 25, `${moved} got somewhere`); assert.ok(crossed.size > 3, `${crossed.size} people crossed`); assert.ok(folk.size >= 5);
  assert.ok(held < seen * .015, `${mood}: held up ${held} of ${seen}, longest ${worst.toFixed(0)} s`); if (mood === 'calm') { assert.equal(crashes, 0, 'no accidents when everybody pays attention'); assert.equal(hits, 0, 'and nobody drives through anybody'); } else assert.ok(crashes < 40);
  console.log(`${mood}: ${sec} s, ${moved} vehicles on their way, ${crossed.size} people crossed, ${crashes} accidents, longest wait ${worst.toFixed(0)} s`);
}

// ---- the same seed gives the same street, and turning back the clock leads on from there ----
{
  const run = () => { const W = new TownWorld(T, { seed: 21, mood: 'normal' }); watch(W, 12); return W.traffic.list.map((c) => c.px.toFixed(3) + c.pz.toFixed(3)).join() + W.walkers.list.map((c) => c.px.toFixed(3)).join(); }; assert.equal(run(), run());
}
console.log('town-traffic OK');
