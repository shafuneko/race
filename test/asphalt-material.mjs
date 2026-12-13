// Determinism and correlation guard; browser still checks shader compilation and appearance.
import assert from 'node:assert/strict';
import { asphaltMaps, ASPHALT_SIZE } from '../src/game/asphalt.js';

const maps = asphaltMaps(), again = asphaltMaps(), pixels = ASPHALT_SIZE ** 2;
let sum = 0, rSum = 0, joint = 0, nxy = 0;
for (const [name, data] of Object.entries(maps)) {
  assert.equal(data.length, 4 * pixels, name);
  assert.deepEqual(data, again[name], name);
  for (let i = 3; i < data.length; i += 4) assert.equal(data[i], 255, name);
}
for (let i = 0; i < pixels * 4; i += 4) {
  const l = maps.albedo[i], r = maps.roughness[i + 1], x = maps.normal[i] - 127.5, y = maps.normal[i + 1] - 127.5;
  sum += l; rSum += r; joint += l * r; nxy += x * x + y * y;
}
// Dark graphite reflectance, visible but not flat normal relief and no near-mirror aggregate.
assert.ok(sum / pixels > 50 && sum / pixels < 75);
assert.ok(rSum / pixels > 210 && rSum / pixels < 240);
assert.ok(nxy / pixels > 700 && nxy / pixels < 2400);
assert.ok(joint / pixels - (sum / pixels) * (rSum / pixels) < -5);
console.log('Asphalt maps: format, deterministic pixels and correlated dry aggregate OK');
