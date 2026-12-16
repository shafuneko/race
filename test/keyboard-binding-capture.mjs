import assert from 'node:assert/strict';
import { bindKeyboard } from '../src/input/keyboard.js';
const target = new EventTarget();
globalThis.addEventListener = target.addEventListener.bind(target);
const results = [];
const controls = {
  menuOpen: true, keys: new Set(), actions: [],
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


globalThis.document = new EventTarget();
const drive = { keys: new Set(), actions: [], B: { key: { quick: ['KeyT'], pause: ['KeyP'], steerL: ['KeyA'] } } };
bindKeyboard.call(drive);
function press(code) {
  target.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false }));
}
press('KeyT');
assert.deepEqual(drive.actions, ['quick'], 'foreground retry still queues');
press('KeyA');
target.dispatchEvent(new Event('blur'));
assert.deepEqual(drive.actions, [], 'queued retry must not survive a blur');
assert.equal(drive.keys.size, 0);
press('KeyP');
document.hidden = true;
document.dispatchEvent(new Event('visibilitychange'));
assert.deepEqual(drive.actions, [], 'queued pause must not survive a visibility loss without blur');
assert.equal(drive.keys.size, 0);
document.hidden = false;
document.dispatchEvent(new Event('visibilitychange'));
press('KeyP');
assert.deepEqual(drive.actions, ['pause'], 'fresh commands work after returning');
console.log('PASS queued keyboard actions expire on focus and visibility loss');
