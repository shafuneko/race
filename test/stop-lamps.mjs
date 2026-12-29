import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { CARS } from '../src/sim/cars.js';
import { STOP_LENS, stopLampOn } from '../src/game/stop-lamps.js';

assert.deepEqual(Object.keys(STOP_LENS).sort(), Object.values(CARS).map(c => c.model).sort());
for (const [x, yLow, yHigh, z] of Object.values(STOP_LENS)) {
  assert.ok(x > 0 && yHigh > yLow && yLow > 0 && z < -.25);
}
for (const pedal of [undefined, Number.NaN, Infinity, 0, -1, .05]) assert.equal(stopLampOn(pedal), false);
assert.equal(stopLampOn(.051), true);
assert.equal(stopLampOn(1), true);

const src = readFileSync(new URL('../src/game/carview.js', import.meta.url), 'utf8');
const method = src.match(/^  setStopLamp\(pedal\) \{[\s\S]*?^  \}/m)?.[0];
assert.ok(method, 'exercise the live material update');
const drive = runInNewContext('({' + method + '}).setStopLamp', { stopLampOn });
function stock() {
  return { defines: { STOCK_STOP_LENS: 1 }, userData: { U: { uStopLamp: { value: 0 } } } };
}
const view = () => ({ tailMat: stock(), roadLight: { uBrakeGlow: { value: 0 } } });
const player = view(), opponent = view(), fallback = { tailMat: {} };
drive.call(player, .8);
assert.equal(player.roadLight.uBrakeGlow.value, 1);
assert.equal(opponent.roadLight.uBrakeGlow.value, 0);
assert.equal(player.tailMat.emissiveIntensity, .3, 'do not turn up the full red atlas');
assert.equal(player.tailMat.userData.U.uStopLamp.value, 1);
assert.equal(opponent.tailMat.userData.U.uStopLamp.value, 0, 'vehicle instance states are independent');
drive.call(player, 0);
assert.equal(player.tailMat.userData.U.uStopLamp.value, 0);
drive.call(fallback, .8);
assert.equal(fallback.tailMat.emissiveIntensity, 2.5, 'retain placeholder/custom behavior');
drive.call({}, .8); // ghost with no physical lamp material
console.log('PASS all four stock cars have rear bounds; brake signal, instance and fallback behavior');
