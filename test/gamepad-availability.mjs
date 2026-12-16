import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';

const c = new Controls();
const replace = (getGamepads) => Object.defineProperty(globalThis, 'navigator', {
  configurable: true, value: { getGamepads },
});
replace(undefined);
assert.deepEqual(c.pads(), [], 'absent API is optional');

const pad = {
  index: 2, id: 'Test pad', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
};
replace(() => [null, { connected: false }, pad, null]);
assert.deepEqual(c.pads(), [pad], 'real indices and the existing connected filter are retained');
pad.buttons[7].value = 1;
c.poll();
assert.equal(c.raw.throttle, 1, 'allowed trigger still drives');

replace(() => { throw new TypeError('unexpected'); });
assert.throws(() => c.poll(), TypeError, 'do not swallow unrelated failures');

let attempts = 0;
replace(() => { attempts++; throw new DOMException('gamepad disabled by policy', 'SecurityError'); });
c.poll();
assert.equal(c.raw.throttle, 0, 'loss of permission must not stick the last sample');
c.device = 'keyboard';
c.keys.add('KeyW'); c.keys.add('KeyA');
c.poll();
assert.equal(c.raw.throttle, 1);
assert.equal(c.raw.steer, 1);
c.touch.active = true;
c.touch.brake = 0.7;
c.poll();
assert.equal(c.raw.brake, 0.7, 'touch is still polled without a gamepad');
assert.equal(c.raw.throttle, 0);
assert.deepEqual(c.pads(), []);
assert.equal(attempts, 1, 'a denied document must not throw every frame');
console.log('PASS absent, allowed and policy-blocked gamepads; keyboard and touch fallbacks');
