import assert from 'node:assert/strict';
import { barrierSignU } from '../src/game/barrier-signs.js';

// UVs increase to the spectator's right when they face each wall from the track.
// For concrete and the unprinted backside, neither artwork nor mesh changes.
for (const side of [1, -1]) {
  const left = barrierSignU(side * 2, side), right = barrierSignU(side * 3, side);
  assert.ok(left < right);
  assert.equal(right - left, 1);  // same atlas repeat density
  assert.equal(barrierSignU(1.5, side, true), 1.5);
}
console.log('Course-facing signs: left/right read forward; concrete UVs unchanged');
