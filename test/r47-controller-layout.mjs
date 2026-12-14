import assert from 'node:assert/strict';
import * as THREE from 'three';
import { defaultBindings, migratePadBindings } from '../src/input/bindings.js';
import { readGamepads, padVal } from '../src/input/gamepad.js';
import { bindKeyboard } from '../src/input/keyboard.js';
import { cameraStick } from '../src/input/camera-stick.js';
import { updateDrivingCamera } from '../src/game/camera/driving.js';

const B = defaultBindings();
const pad = { mapping: 'standard', index: 0, axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 23 }, () => ({ pressed: false, value: 0 })) };
const c = { B, device: 'gamepad', keys: new Set(), _padPrev: [], actions: [], pads: () => [pad], _padVal: padVal };
const initial = { steer: 0, thr: 0, brk: 0, hb: 0, clutch: 0, analog: true, look: false };
const poll = () => readGamepads.call(c, initial, {}, B);
function button(i, on) {
  pad.buttons[i] = { pressed: on, value: Number(on) };
  return poll();
}
for (const i of [0, 1, 2, 4, 5, 10, 11, 18, 19]) {
  const v = button(i, true);
  assert.equal(v.hb, Number(i === 1));
  assert.equal(v.look, false);
  assert.deepEqual(c.actions.splice(0), i === 4 ? ['padShiftDown'] : i === 5 ? ['padShiftUp'] : []);
  button(i, false);
}
assert.equal(B.pad.clutch, null);
B.pad.shiftUp = [{ t: 'b', i: 18 }];
B.pad.shiftDown = [{ t: 'b', i: 19 }];
B.pad.look = [{ t: 'b', i: 20 }];
button(18, true);
assert.deepEqual(c.actions.splice(0), ['padShiftUp']);
poll();
assert.deepEqual(c.actions.splice(0), [], 'held paddle is not a new edge');
button(18, false);
button(19, true);
assert.deepEqual(c.actions.splice(0), ['padShiftDown']);
button(19, false);
assert.equal(button(20, true).look, true);
button(20, false);

const listeners = {}, descriptor = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
try {
  globalThis.addEventListener = (event, listener) => { listeners[event] = listener; };
  bindKeyboard.call(c);
} finally {
  if (descriptor) Object.defineProperty(globalThis, 'addEventListener', descriptor);
  else delete globalThis.addEventListener;
}
listeners.keydown({ code: 'KeyE' });
listeners.keydown({ code: 'KeyQ' });
assert.deepEqual(c.actions.splice(0), ['shiftUp', 'shiftDown']);

const old = { pad: { look: [{t:'b',i:11}], handbrake: {t:'b',i:1},
  shiftUp: [{t:'b',i:0},{t:'b',i:5}], shiftDown: [{t:'b',i:2},{t:'b',i:4}] } };
migratePadBindings(old);
assert.deepEqual(old.pad, { look: null, handbrake: {t:'b',i:1}, shiftUp: [{t:'b',i:5}], shiftDown: [{t:'b',i:4}] });
const custom = { pad: { look: [{t:'b',i:3},{t:'b',i:11}], handbrake:{t:'b',i:1},
  shiftDown: [{t:'b',i:4}], clutch: {t:'b',i:5} } };
const original = structuredClone(custom.pad);
migratePadBindings(custom);
assert.deepEqual(custom.pad, original, 'custom entries are retained');
const conflict = {pad:{ shiftUp:[{t:'b',i:0},{t:'b',i:5}], shiftDown:[{t:'b',i:2},{t:'b',i:4}],
  handbrake:{t:'b',i:4}, clutch:{t:'b',i:5}, camera:[{t:'b',i:1}] }};
migratePadBindings(conflict);
assert.deepEqual(conflict.pad,{shiftUp:null,shiftDown:null,handbrake:{t:'b',i:4},clutch:{t:'b',i:5},camera:[{t:'b',i:1}]});
const unset = {pad:{ shiftUp:null, shiftDown:null, handbrake:null, look:null }};
const savedUnset = structuredClone(unset.pad);
migratePadBindings(unset);
assert.deepEqual(unset.pad,savedUnset, 'intentional unbind remains unbound');
pad.axes = [.43, .1, .04, .05];
assert.equal(cameraStick(pad, {}, B), null);
const drive = poll();
pad.axes[2] = 1; pad.axes[3] = 0;
const right = poll();
assert.equal(right.steer, drive.steer);
assert.deepEqual(right.viewStick, { x: 1, y: 0 });

function cameraPose(mode, stick, release = false) {
  const V = THREE.Vector3, camera = new THREE.PerspectiveCamera();
  const car = { q: new THREE.Quaternion(), pos: new V(), fwd: new V(0, 0, 1),
    left: new V(1, 0, 0), acc: new V(), vLocal: new V(), vel: new V(), speed: 0,
    wheels: Array.from({length:4}, () => ({surf:0})) };
  const camState = { init: false, pos: new V(), look: new V(), yaw: 0 };
  const env = { camera, car, camState, viewStick: stick, lookBack: false, CITY: false,
    track: {query:()=>({y:0})}, settings: {camera: mode}, placeSun(){} };
  const frames = () => { for(let i=0;i<120;i++) updateDrivingCamera(1/60, env); };
  frames();
  if (release) { env.viewStick = null; frames(); }
  return { pos: camera.position.clone(), forward: camera.getWorldDirection(new V()), yaw: camState.stickYaw };
}
for (let mode=0;mode<6;mode++) {
  const defaultView = cameraPose(mode, null);
  const rightView = cameraPose(mode, {x:1,y:0});
  const rearView = cameraPose(mode, {x:0,y:1});
  const returned = cameraPose(mode, {x:1,y:0}, true);
  const settled = cameraPose(mode, null, true);
  assert.equal(returned.yaw, 0);
  assert(returned.pos.distanceTo(settled.pos) < 1e-12);
  assert(returned.forward.distanceTo(settled.forward) < 1e-12);
  assert(rightView.forward.x < -.95 && rearView.forward.z < -.95);
  if (mode < 4) {
    assert(rightView.pos.x > 3 && rearView.pos.z > 3, 'external camera orbits car');
  } else {
    assert.deepEqual(rightView.pos.toArray(), defaultView.pos.toArray());
    assert.deepEqual(rearView.pos.toArray(), defaultView.pos.toArray());
  }
}
console.log('controller layout: input edges, bindings, live view PASS');
