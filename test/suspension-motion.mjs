import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { updateDrivingCamera } from '../src/game/camera/driving.js';
import { wheelTilt } from '../src/game/suspension-motion.js';

const car = new Car(buildSpec(), { query: () => ({ y: 0 }) });
car.reset(new THREE.Vector3(0, 1, 0), 0);
const camera = new THREE.PerspectiveCamera();
const camState = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const args = { camera, car, camState, settings: { camera: 0 }, track: { query: () => ({ y: 0 }) }, placeSun() {} };
const snapshot = () => JSON.stringify([car.pos, car.q, car.vel, car.wheels.map(w => [w.s, w.sv, w.steer, w.compression])]);
function frame(front, side, velocity = 0, dt = 1 / 60) {
  for (const w of car.wheels) {
    w.compression = (w.front ? front : -front) + (w.left ? -side : side);
    w.s = car.sStatic + (car.spec.rideOffset?.[w.front ? 0 : 1] ?? 0) - w.compression;
    w.sv = velocity;
  }
  const before = snapshot();
  updateDrivingCamera(dt, args);
  assert.equal(snapshot(), before);
  assert.ok(camera.matrixWorld.elements.every(Number.isFinite));
  return camera.position.clone();
}
const rest = frame(0, 0);
assert.equal(wheelTilt(car.spec, car.wheels[0]), -wheelTilt(car.spec, car.wheels[1]));
const brake = frame(0.04, 0);
assert.ok(brake.z > rest.z && brake.y > rest.y);
camState.init = false;
assert.ok(frame(-0.04, 0).z < rest.z);
camState.init = false;
assert.ok(frame(0, 0.03).x > rest.x && camera.up.x > 0);
camState.init = false;
assert.ok(frame(0, -0.03).x < rest.x && camera.up.x < 0);
camState.init = false;
assert.ok(frame(0, 0, -1).y > rest.y);
for (let i = 0; i < 60; i++) frame(0, 0);
assert.ok(Math.abs(camState.bump) < 0.0001);
for (let mode = 0; mode < 6; mode++) {
  args.settings.camera = mode;
  camState.init = false;
  frame(0.03, 0.02, 1);
}
console.log('PASS suspension camera motion');
