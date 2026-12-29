import assert from 'node:assert/strict';
import { Traffic } from '../src/sim/traffic.js';
import { Track, LAYOUT_HWY } from '../src/sim/track-core.js';
import { World } from '../src/sim/world.js';

const track = new Track(LAYOUT_HWY);
const flow = new Traffic(track);
assert.equal(flow.lanes,4);
const player = {s:5250,d:flow.center(1),v:0};
const first = structuredClone(flow.cars);
let merges=0;
for (let frame=0; frame<1800; frame++) {
  flow.advance(.1,player);
  for (const c of flow.cars) {
    if (c.phase===.1) merges++;
    assert.ok(c.s>=0 && c.s<track.length && c.v>=0);
    assert.ok(Math.abs(c.d)<5);
    if (Math.abs(c.d-player.d)<1.9) assert.ok(Math.abs(flow.delta(player.s,c.s))>5);
    for(let j=c.id+1;j<flow.cars.length;j++) {
      const b=flow.cars[j];
      if (Math.abs(c.d-b.d)<1.9) assert.ok(Math.abs(flow.delta(c.s,b.s))>5);
    }
  }
}
assert.ok(merges>0);
flow.reset(5250);
assert.deepEqual(flow.cars,first);
flow.cars.length=2;
const [a,b]=flow.cars;
Object.assign(a,{lane:0,target:0,s:track.length-12,v:25,wait:0});
Object.assign(b,{lane:0,target:0,s:6,v:12});
flow.advance(.1,{s:track.length-21,d:flow.center(1),v:33});
assert.equal(a.target,0,'rear traffic blocks a merge across the seam');
assert.ok(a.brake);
const drive = new World(undefined, LAYOUT_HWY);
const solo = new World(undefined, LAYOUT_HWY);
drive.freeDrive=true;
drive.timing.update=()=>assert.fail('drive must not start the lap clock');
for(const w of [drive,solo]) {
  w.car.input.throttle=1;
  for(let i=0;i<1000;i++) w.step();
}
assert.deepEqual(drive.car.pos,solo.car.pos);
assert.deepEqual(drive.car.vel,solo.car.vel);
console.log('PASS traffic, clearance, reset, free drive physics and timing',merges);
