import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { contactImpulse } from '../src/sim/town/contact.js';

const T = readTown(JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url))));
const w = new TownWorld(T, { mood:'calm', seed:42, walkers:0,
  counts:{ cars:0, cycles:0, bikes:0, stopped:0 } });
const dispatch = w.dispatch;
const tick = n => {
  for (let i=0; i<n; i++) { w.time += .02; w.sub += 20; w.tick(); }
};
const hit = () => w.note({ type:'hit', own:6, v:7 });
hit();
assert.equal(dispatch.state.level,0);
w.temper('normal');
w.note({ type:'hit', own:0, v:9 });
assert.equal(dispatch.state.level,0, 'a rear-end hit from another driver is not an offence');
tick(15);
hit();
tick(25);
const unit = w.traffic.list.find(c => c.chasing);
assert.ok(unit?.patrol && unit.plan.length);
const start = unit.x;
tick(50);
assert.ok(unit.x > start, 'unit moves along a traffic route');
assert.ok(dispatch.paths.next.size);
w.rewind(2);
assert.equal(dispatch.state.level,0);
assert.ok(!w.traffic.list.some(c=>c.chasing));
hit();
tick(25);
const patrol = w.traffic.list.find(c=>c.chasing);
assert.ok(patrol);
w.car.pos.x = patrol.px + patrol.fx * 9;
w.car.pos.z = patrol.pz + patrol.fz * 9;
w.look();
for (let i=0; i<31; i++) dispatch.step(.1);
assert.equal(dispatch.state.level,0);
assert.ok(!patrol.chasing);
w.temper('chaos');
dispatch.reset();
hit();
w.time += 10;
dispatch.state.delay = w.time + 20;
for (let i=0; i<122; i++) dispatch.step(.1);
assert.equal(dispatch.state.level,0, 'escape after losing contact');
const street = w.traffic.roads.find(l => l.length > 90 && !l.rail.length && !l.zebra.length && l.edge.width > 5.6);
const c = w.traffic.add('sedan',street,20,{v:7});
w.eye.x = c.px - 52; w.eye.z = c.pz;
dispatch.incident();
assert.ok(c.stallUntil || c.rushUntil);
w.temper('calm');
assert.equal(c.stallUntil + c.rushUntil,0);

// Impulse tests: dissipate energy, limit sliding friction and respect inertia.
for (const vn of [-.8,-4,-14,-35]) for (const vt of [-12,0,9]) {
  const m = 1/1200 + 1/1700;
  const { normal, tangent } = contactImpulse(vn,vt,m,0,0,0,0,0,0);
  assert.ok(Math.abs(tangent) <= .36 * normal);
  assert.ok((vn + normal*m)**2 + (vt + tangent*m)**2 < vn**2 + vt**2);
  const glancing = contactImpulse(vn,vt,m,1,2,1/1800,-.7,2,1/2400);
  assert.ok(glancing.normal < normal);
}
assert.equal(contactImpulse(2,5,.001,0,0,0,0,0,0).normal,0);
console.log('town-dispatch OK');
