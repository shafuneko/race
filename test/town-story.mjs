import assert from 'node:assert/strict';
import { Story } from '../src/game/town/story.js';

function fixture() {
  const calls = { impacts: [], offers: [], notes: [], rewinds: [] };
  const car = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 5 }, up: { y: 1 },
    box: () => ({ x: 0, z: 0, fx: 0, fz: 1 }) };
  const world = { car, events: [], T: { half: 430 },
    rewind(seconds) { calls.rewinds.push(seconds); return seconds; } };
  const story = new Story(world, {
    hurt: v => calls.impacts.push(v),
    offer: title => { if (title) calls.offers.push(title); },
    toast: (_, title) => calls.notes.push(title),
    dark() {}, again() {},
  });
  return { story, world, calls };
}

for (const event of [
  ...['walker', 'cycle', 'scooter', 'moto'].map(kind => ({ type: 'person', kind })),
  { type: 'train' }, { type: 'post', tag: 'pole' },
  { type: 'hit', who: { kind: 'compact', px: 0, pz: 3, fx: 0, fz: -1 } },
]) {
  const { world, story, calls } = fixture();
  world.events.push({ ...event, v: 9, own: 7, t: 1 });
  for (let i = 0; i < 720; i++) {
    story.step(1 / 60);
    assert.equal(story.hold, false, event.type);
    assert.equal(story.rate, 1, event.type);
  }
  assert.deepEqual(calls.impacts, [9]);
  assert.equal(calls.offers.length, 1);
  assert.deepEqual(calls.rewinds, []);
}

const { story, world, calls } = fixture();
world.car.up.y = -1;
for (let i = 0; i < 300; i++) story.step(1 / 60);
assert.equal(calls.notes.length, 1);
assert.deepEqual(calls.rewinds, []);
story.back();
assert.equal(story.hold, true);
for (let i = 0; i < 90; i++) story.step(1 / 60);
assert.deepEqual(calls.rewinds, [10]);
assert.equal(story.hold, false);
assert.equal(story.rate, 1);
console.log('town-story OK');
