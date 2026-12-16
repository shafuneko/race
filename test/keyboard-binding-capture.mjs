import assert from 'node:assert/strict';
import { bindKeyboard } from '../src/input/keyboard.js';
const target = new EventTarget();
globalThis.addEventListener = target.addEventListener.bind(target);
const results = [];
const controls = {
  menuOpen: true, keys: new Set(),
  capture: { kind:'pad', done:r=>results.push(r) },
};
bindKeyboard.call(controls);
function key(code, repeat=false) {
  const ev=Object.assign(new Event('keydown',{cancelable:true}),{code,repeat});
  target.dispatchEvent(ev);
  assert(ev.defaultPrevented, 'the menu must not process captured keys');
}
key('KeyG'); assert.deepEqual(results, [], 'keyboard must not dismiss gamepad assignment');
key('Escape', true); assert.deepEqual(results, []);
key('Escape'); assert.deepEqual(results, [null]);
controls.capture.kind='key';
key('KeyG', true); assert.deepEqual(results, [null], 'held key must not be captured');
key('KeyG'); assert.deepEqual(results, [null,{kind:'key',code:'KeyG'}]);
console.log('PASS keyboard capture ownership, Escape and repeat');

