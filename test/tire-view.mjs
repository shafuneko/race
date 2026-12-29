import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bindTire, contactPatches, updateTires } from '../src/game/tire-view.js';

const view = { root: new THREE.Group(), patches: contactPatches(), wheels: [] };
view.root.rotation.z = 0.12;
for (let i = 0; i < 4; i++) {
  const w = { i, R: 0.32, omega: i*35, contact: true, defl: 0.025, Fz: 3600, fy: 2000,
    n: new THREE.Vector3(0,1,0), lat: new THREE.Vector3(1,0,0), fwd: new THREE.Vector3(0,0,1) };
  const v = { w, steer: new THREE.Group(), spin: new THREE.Group() };
  v.steer.rotation.y = 0.4;
  v.spin.rotation.x = i * 1.6;
  bindTire(new THREE.Mesh(), v, w.R);
  view.wheels.push(v);
}
const snapshot = () => JSON.stringify(view.wheels.map(v => v.w));
const before = snapshot();
updateTires(view);
assert.equal(snapshot(), before);
for (const v of view.wheels) {
  const n = new THREE.Vector3().copy(v.tire.plane).applyQuaternion(v.spin.quaternion)
    .applyQuaternion(v.steer.quaternion).applyQuaternion(view.root.quaternion);
  assert.ok(n.distanceTo(v.w.n) < 1e-6);
  assert.equal(v.tire.plane.w, v.w.defl/v.w.R);
  assert.ok(v.tire.motion.x > 0);
}
assert.equal(view.wheels[0].tire.motion.y, 0);
assert.ok(view.wheels[3].tire.motion.y > 0.7);
view.wheels[0].w.contact = false;
view.wheels[1].w.fy = -2500;
updateTires(view);
assert.equal(view.wheels[0].tire.plane.w, 0);
assert.ok(view.wheels[1].tire.motion.x < 0);
const pos = view.patches.geometry.attributes.position.array;
assert.deepEqual(pos.slice(0,3), pos.slice(9,12));
assert.notDeepEqual(pos.slice(12,15), pos.slice(21,24));
updateTires(view, true);
assert.equal(view.patches.visible, false);
updateTires(view, false, true);
assert.ok(view.wheels.every(v => !v.tire.plane.w && !v.tire.motion.y));
console.log('PASS wheel contact, tilt, spin, unloading, distance and replay');
