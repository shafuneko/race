import assert from 'node:assert/strict';
import { createFrameRateMeter } from '../src/game/frame-rate.js';

const meter = createFrameRateMeter();
let t = 0;
const next = ms => meter.sample(t += ms);
assert.equal(meter.sample(t), null);
for (let window = 0; window < 2; window++) {
  for (let i = 0; i < 59; i++) assert.equal(next(1000 / 60), null);
  // 60 frames in ~1483 ms; counting only 100 ms of the stall gives 55 fps.
  const rate = next(500);
  assert.ok(Math.abs(rate - 60000 / (59 * 1000 / 60 + 500)) < 1e-9);
  assert.ok(rate < 50);
}
for (let i = 0; i < 5; i++) assert.equal(next(200), null);
assert.ok(Math.abs(next(200) - 5) < 1e-9);

// A pause, inspector, or tab switch discards any partial measurement.
assert.equal(next(900), null);
meter.reset();
assert.equal(next(30000), null);
for (let i = 0; i < 62; i++) assert.equal(next(16), null);
assert.equal(next(16), 62.5);
console.log('PASS real frame cadence, long stalls and measurement reset');
