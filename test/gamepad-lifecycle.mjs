import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';

const c = new Controls();
const makePad = (index, id) => ({
  id, index, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
});
const button = (p, i, pressed = true) => Object.assign(p.buttons[i], { pressed, value: Number(pressed) });
let connected;
c.pads = () => connected;
function poll(...p) { connected = p; c.poll(); return c.take(); }

const a = makePad(0, 'primary'), b = makePad(1, 'second');
button(a, 1); poll(a);
assert.equal(c.device, 'gamepad');
assert.equal(c.raw.handbrake, 1, 'B alone takes control');
button(a, 7); a.axes[0] = .94;
poll(a, b);
assert.deepEqual([c.raw.steer, c.raw.throttle, c.raw.handbrake], [-1, 1, 1], 'an idle second pad does not zero the active pad');
b.axes[2] = 1; poll(a, b);
assert.deepEqual(c.viewStick, { x: 1, y: 0 }, 'the camera still reads the camera stick');
a.axes[0] = 0; button(a, 7, false); button(a, 1, false);
button(b, 6); poll(a, b);
assert.equal(c.raw.brake, 1, 'lend control to an active pad once the driver goes neutral');
poll(a); assert.equal(c.raw.brake, 0, 'removed pad leaves neutral pedals');

button(a, 5);
assert.deepEqual(poll(a), ['padShiftUp']);
assert.deepEqual(poll(a), []);
assert.deepEqual(poll(), []);
const replacement = makePad(0, 'primary');
button(replacement, 5);
assert.deepEqual(poll(replacement), ['padShiftUp'], 'first input after a disconnected frame has a fresh edge');
assert.deepEqual(poll(replacement), []);
const different = makePad(0, 'replacement in reused slot');
button(different, 5);
assert.deepEqual(poll(different), ['padShiftUp'], 'a different pad in the same slot has a fresh edge');
console.log('PASS active pad arbitration, handbrake-only activation, and reconnect edges');


 // Recover still-held keyboard controls after the driving pad disappears,
 // including when a second idle pad remains connected.
 const remaining = makePad(1, 'idle pad');
 c.keys.add('KeyW'); c.keys.add('KeyA');
 button(different, 7);
 poll(different, remaining);
 assert.equal(c.device, 'gamepad');
 poll(remaining);
 assert.deepEqual([c.device, c.raw.steer, c.raw.throttle, c.raw.analog],
   ['keyboard', 1, 1, false], 'held keyboard input resumes after driver disconnect');
 poll(remaining);
 assert.equal(c.raw.throttle, 1, 'idle pad does not recapture control');
 c.keys.clear(); poll(remaining); assert.equal(c.raw.throttle, 0);
