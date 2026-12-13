import assert from 'node:assert/strict';
import { woodlandCover, woodlandProbability, woodlandSpecies } from '../src/game/woodland.js';

let low = 0, high = 0;
for (let z = -300; z < 300; z += 5) for (let x = -300; x < 300; x += 5) {
  const cover = woodlandCover(x, z), species = woodlandSpecies(x, z);
  assert.equal(cover, woodlandCover(x, z));  // same locations on all tiers
  assert.ok(cover >= 0 && cover <= 1 && species >= 0 && species <= 1);
  assert.ok(Math.abs(cover - woodlandCover(x + 1, z)) < 0.16);
  const p = woodlandProbability(cover, 160);
  if (p < 0.14) low++;
  if (p > 0.72) high++;
}
assert.ok(low > 200 && high > 200, 'retain clearings and denser groves');
assert.ok(woodlandProbability(0.7, 30) < woodlandProbability(0.7, 160));
console.log('Woodland coverage: deterministic correlated groves and clearings');
