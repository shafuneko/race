// The town as a whole: hits, going back in time, the ends of the map.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { KIND } from '../src/sim/town/surface.js';

const raw = JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url), 'utf8')), T = readTown(raw);
const make = (o = {}) => new TownWorld(T, { seed: 5, mood: 'calm', counts: { cars: 0, cycles: 0, bikes: 0, stopped: 0 }, walkers: 0, ...o });
const pad = { device: 'gamepad', easy: true }, raws = (throttle, brake, steer = 0) => ({ steer, throttle, brake, handbrake: 0, clutch: 0 });
const roll = (W, v) => { const c = W.car; c.lever = 'D'; c.gear = c.shiftTarget = 1; c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); c.prevVel.copy(c.vel); for (const w of c.wheels) w.omega = v / c.spec.wheelRadius; };
const Q = {};

// ---- starts at the station, in P, off the kerb ----
{
  const W = make(), { x, z } = W.car.pos, [sx, sz] = T.station.passage;
  assert.equal(W.car.lever, 'P');
  assert.ok(Math.hypot(x - sx, z - sz) < 20, 'near the station entrance');
  assert.equal(W.S.at(x, z), KIND.road);
  assert.equal(W.outside, false);
  assert.ok(W.past.length >= 1);
  W.run(1500, raws(0, .3), pad);
  assert.ok(Math.abs(W.car.vLocal.z) < .05, 'stands still in P');
  assert.equal(W.events.length, 0);
}

// ---- driving out of the map brings the car back in ----
{
  const W = make(); let n = 0; for (const l of W.lanes.lanes) {
    if (!l.edgeOut || !l.car || l.length < 14) continue; l.line.at(l.length, Q); W.place({ x: Q.x + Q.tx * 6, z: Q.z + Q.tz * 6, yaw: Math.atan2(Q.tx, Q.tz) }); if (!W.outside) continue; n++;
    assert.ok(W.turnBack()); const c = W.car, p = c.pos, at = W.lanes.find(p.x, p.z, Math.atan2(c.fwd.x, c.fwd.z), 4); assert.equal(W.outside, false); assert.ok(at && !at.way.turn, 'back on a lane'); assert.ok(Math.abs(at.off) < .4, 'in the middle of it'); assert.equal(c.lever, 'D'); W.run(20, raws(.2, 0), pad); assert.ok(c.vLocal.z > 4 && c.vLocal.z < 6);
    const r = Math.max(Math.abs(p.x), Math.abs(p.z)); W.run(1200, raws(.2, 0), pad); assert.ok(Math.max(Math.abs(c.pos.x), Math.abs(c.pos.z)) < r + .5, 'and it leads inwards'); assert.ok(c.up.y > .98); assert.equal(W.past.length >= 1, true); if (n > 11) break;
  } assert.ok(n >= 6, 'streets that leave the map: ' + n);
}

// ---- back onto the street from anywhere ----
{
  const W = make(), S = W.S; for (const [x, z, yaw] of [[-40, 30, 0], [120, -60, 2], [60, 60, -1], [-200, -180, 3], [300, 200, 1]]) {
    W.place({ x, z, yaw }); assert.ok(W.toRoad()); const c = W.car, at = W.lanes.find(c.pos.x, c.pos.z, Math.atan2(c.fwd.x, c.fwd.z), 3); assert.ok(at && Math.abs(at.off) < .3); for (const r of at.way.rail || []) assert.ok(at.s < r.s0 - 2 || at.s > r.s1 + 2, 'not on the rails'); W.run(1500, raws(0, .4), pad); assert.ok(c.up.y > .97 && Math.abs(c.vLocal.z) < .1); assert.ok(c.pos.y - S.height(c.pos.x, c.pos.z) < 1);
  }
}

// ---- going back ten seconds ----
{
  const W = make({ counts: { cars: 14, cycles: 4, bikes: 2, stopped: 1 }, walkers: 12, mood: 'normal' }); W.run(6000, raws(0, .3), pad); const t = W.time, k = W.past.at(-1), was = W.traffic.list.map((c) => [c.id, c.px, c.pz, c.v]), x = W.car.pos.x, z = W.car.pos.z; W.run(1, raws(0, 0), pad); assert.ok(k.time <= t);
  W.run(9000, raws(.5, 0), pad); assert.ok(Math.hypot(W.car.pos.x - x, W.car.pos.z - z) > 5, 'has driven off'); const back = W.rewind(9); assert.ok(back >= 9 && back < 9.6, 'went back ' + back); assert.ok(Math.hypot(W.car.pos.x - x, W.car.pos.z - z) < .6); assert.equal(W.events.length, 0);
  let same = 0; for (const [id, px, pz] of was) { const c = W.traffic.list.find((c) => c.id === id); if (c && Math.hypot(c.px - px, c.pz - pz) < 8) same++; } assert.ok(same >= was.length - 1, `the others too: ${same} of ${was.length}`); W.run(3000, raws(.3, 0), pad); assert.ok(W.car.up.y > .98);
}

// ---- a parked car is knocked out of its place, and stands there again afterwards ----
{
  const W = make(), S = W.S; let done = 0; for (const p of W.X.parked) for (const way of [1, -1]) {
    if (done > 3) break; if (p.gone || Math.max(Math.abs(p.x), Math.abs(p.z)) > 300) continue; const fx = Math.sin(p.yaw) * way, fz = Math.cos(p.yaw) * way; let clear = true; for (let d = 2.4; d < 9.6 && clear; d += .5) for (const u of [-1, 0, 1]) { const x = p.x - fx * d + fz * u, z = p.z - fz * d - fx * u; if (S.wallAt(x, z)?.pen > 0 && d > 3 || d > 3.4 && S.postsNear(x, z, .9).some((q) => !p.posts.includes(q)) || Math.abs(S.height(x, z) - S.height(p.x, p.z)) > .4) { clear = false; break; } } if (!clear) continue;
    done++; W.place({ x: p.x - fx * 6.6, z: p.z - fz * 6.6, yaw: p.yaw + (way < 0 ? Math.PI : 0) }); W.past.length = 0; W.events.length = 0; roll(W, 8); W.keep(); const strays = W.traffic.list.length; W.run(1600, raws(0, 0), pad); const hit = W.events.find((e) => e.type === 'hit'); assert.ok(hit, 'hit it'); assert.ok(p.gone); assert.ok(W.traffic.list.length > strays); const c = W.traffic.list.at(-1); assert.ok(Math.hypot(c.px - p.x, c.pz - p.z) > .3, 'it moved'); assert.ok(W.car.up.y > .95);
    W.rewind(1.5); assert.ok(!p.gone, 'back in its place'); assert.equal(W.uprooted.length, 0); assert.equal(W.traffic.list.length, strays); assert.ok(p.walls.every((w) => !w.off) && p.posts.every((w) => !w.off)); W.traffic.list.length = 0;
  } assert.ok(done >= 3, 'tried ' + done);
}

// ---- head on ----
{
  const W = make(), lane = W.lanes.lanes.find((l) => l.open && l.length > 70 && !l.rail.length && !l.zebra.length && l.edge.width < 7 && Math.abs(l.line.p[0]) < 300 && Math.abs(l.line.p[1]) < 300); lane.line.smooth(20, Q); W.place({ x: Q.x, z: Q.z, yaw: Math.atan2(Q.tx, Q.tz) }); const c = W.traffic.add('compact', lane, 28, { v: 0 }); c.fx = -c.fx; c.fz = -c.fz; W.contact.loosen(c); c.vx = c.fx * 6; c.vz = c.fz * 6; roll(W, 8); W.events.length = 0; W.run(2500, raws(0, 0), pad); const e = W.events.find((e) => e.type === 'hit'); assert.ok(e && e.v > 7, 'met head on at ' + e?.v); assert.ok(W.car.up.y > .95); assert.ok(W.car.vLocal.z < 4, 'and is stopped by it'); assert.ok(c.hurt > 6); W.run(20000, raws(0, .5), pad); assert.equal(c.state, 'wreck', 'nobody drives on after that');
}

// ---- a tap is soon forgotten ----
{
  const W = make(), lane = W.lanes.lanes.find((l) => l.open && l.length > 70 && !l.rail.length && !l.zebra.length && Math.abs(l.line.p[0]) < 300 && Math.abs(l.line.p[1]) < 300); lane.line.smooth(20, Q); W.place({ x: Q.x, z: Q.z, yaw: Math.atan2(Q.tx, Q.tz) }); const c = W.traffic.add('van', lane, 27, { v: 0 }); c.cmd = 0; roll(W, 1.2); const at = [c.px, c.pz]; W.run(3000, raws(0, .1), pad); W.run(15000, raws(0, .5), pad); assert.ok(Math.hypot(c.px - at[0], c.pz - at[1]) > 12 || c.dead, 'it has driven on'); assert.ok(!c.hurt);
}
console.log('town-world OK');
