// The outside cameras must keep the road ahead in sight on a hill as on the flat.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updateDrivingCamera } from '../src/game/camera/driving.js';
import { camModes, CAMP } from '../src/game/camera/presets.js';
const CG = 0.46, ROOF = 1.32, V = THREE.Vector3;
// Straight up or down an even slope along +Z; returns the settled view.
function drive(mode, grade, speed, { lookBack = false, dt = 1 / 60 } = {}) {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 8000), n = Math.hypot(1, grade);
  const camState = { pos: new V(), look: new V(), yaw: 0, init: false }, fwd = new V(0, grade / n, 1 / n);
  const car = { q: new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), fwd), pos: new V(), fwd, left: new V(1, 0, 0), acc: new V(0, 9.81, 0),
    vel: fwd.clone().multiplyScalar(speed), vLocal: { x: 0, y: 0, z: speed }, speed, wallHit: 0, wheels: [0, 1, 2, 3].map(() => ({ surf: 0 })) };
  const track = { query: (x, z, h, o) => Object.assign(o, { y: z * grade }) };
  for (let t = 0; t < 4; t += dt) {
    const z = speed * t / n; car.pos.set(0, z * grade + CG, z);
    updateDrivingCamera(dt, { camera, settings: { camera: mode }, car, camState, lookBack, viewStick: null, CITY: false, ground: null, track, placeSun() {} });
  }
  const eye = camera.position, roof = new V(0, ROOF - CG, -0.2).applyQuaternion(car.q).add(car.pos);
  // where the sight line over the roof meets the road, in metres ahead of the car
  const k = (roof.y - eye.y) / (roof.z - eye.z), z = (eye.y - k * eye.z) / (grade - k);
  camera.updateMatrixWorld();
  const tail = new V(0, -0.28, -2.22).applyQuaternion(car.q).add(car.pos).project(camera).y;   // the rear bumper on screen, -1 at the bottom edge
  return { height: eye.clone().sub(car.pos).dot(new V(0, 1, 0).applyQuaternion(car.q)), seen: k < grade ? z - car.pos.z : Infinity, tail, pitch: Math.asin(camera.getWorldDirection(new V()).y) };
}
for (let mode = 0; mode < 4; mode++) {
  const name = camModes[mode], flat = drive(mode, 0, 44);
  assert.ok(Math.abs(flat.height - CAMP[name].h) < 0.02, name + ' flat height');
  assert.ok(flat.tail > -0.95, name + ' cuts off the car');
  for (const grade of [-0.1, -0.05, 0.05, 0.1]) for (const speed of [12, 44, 70]) for (const dt of [1 / 30, 1 / 144]) {
    const flat = drive(mode, 0, speed), hill = drive(mode, grade, speed, { dt }), at = `${name} ${grade * 100}% ${speed} m/s dt ${dt.toFixed(4)}: ${JSON.stringify(hill)}`;
    assert.ok(Math.abs(hill.height - flat.height) < 0.08, 'sinks or climbs over the road: ' + at);
    assert.ok(hill.tail > flat.tail - 0.1, 'car drops out of the picture: ' + at);
    assert.ok(hill.seen > 0 && hill.seen < flat.seen * 1.25, 'road hidden: ' + at);
    assert.ok(Math.sign(hill.pitch - flat.pitch) === Math.sign(grade), 'view does not tilt with the road: ' + at);
  }
  // looking back up a hill is looking down it
  assert.ok(drive(mode, 0.1, 44, { lookBack: true }).pitch < drive(mode, 0, 44, { lookBack: true }).pitch, name + ' look back');
}
const wide = drive(0, 0, 44);
assert.ok(wide.seen < 13, 'WIDE sees the road from ' + wide.seen.toFixed(1) + ' m');
console.log('PASS cameras hold their height on hills; WIDE sees the road from', wide.seen.toFixed(1), 'm ahead');
