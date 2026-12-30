import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DriverArms } from '../src/game/cockpit/driver.js';
import { readPeople } from '../src/game/town/people.js';
import { Pose, seatDriver } from '../src/game/town/pose.js';
import { Mirrors } from '../src/game/cockpit/mirrors.js';
import { cockpitFrame, SEAT } from '../src/game/cockpit/gt86.js';
import { TOWN } from '../src/game/launch-data.js';
import { townSpec } from '../src/sim/town/car.js';
import { Car } from '../src/sim/car.js';
import { Eyes } from '../src/game/town/eyes.js';

const data = readFileSync(new URL('../assets/town/cabin.bin', import.meta.url));
const head = JSON.parse(data.toString('utf8', 4, 4 + data.readUInt32LE()));
const car = new Car(townSpec(), {});
assert.equal(head.carId, car.spec.carId);
assert.equal(TOWN.car.id, car.spec.carId);
assert.equal(head.mirrors.length, 1);
assert.ok(Math.abs(head.wheel.c[0] - SEAT.x) < .001);
assert.ok(head.wheel.c[2] > SEAT.z);
for (const group of ['body', 'wheel', 'lever', 'turn', 'wipe', 'outside']) {
  const [offset, length] = head.groups[group];
  assert.ok(length > 0 && offset + length <= head.i);
}

const frame = cockpitFrame(new THREE.Matrix4(), car);
assert.ok(frame.elements.every(Number.isFinite));
const scene = new THREE.Scene(), screen = { material: new THREE.MeshBasicMaterial() };
const map = screen.material;
const mirrors = new Mirrors(null, null, { head, scene, cluster: { screen } }, null, { level: 'mid' });
const camera = new THREE.PerspectiveCamera(60, 16 / 9, .5, 3000);
const eyes = new Eyes(camera, {});
car.lever = 'R';
car.gear = -1;
car.vLocal.z = -1;
for (const steer of [-.5, 0, .5]) {
  car.wheels[0].steer = car.wheels[1].steer = steer;
  eyes.update(.1, frame, car, { wheel: steer });
  assert.equal(eyes.into, 0);
  assert.equal(mirrors.wanted(0, false, car)[0], mirrors.reverse);
  const path = screen.material.uniforms.path.value;
  assert.equal(Math.sign(path.x), Math.sign(steer));
  assert.equal(path.y, car.spec.dims[1] / 2);
}
car.lever = 'D';
car.gear = 1;
assert.ok(!mirrors.wanted(0, true, car).includes(mirrors.reverse));
assert.equal(screen.material, map);
mirrors.dispose();
map.dispose();
assert.equal(scene.children.length, 0);
const wheel = new THREE.Group();
wheel.position.fromArray(head.wheel.c);
wheel.rotation.x = head.wheel.tilt;
const arms = new DriverArms(scene, wheel);
const bytes = readFileSync(new URL('../assets/town/people.bin', import.meta.url));
const fig = readPeople(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)).people[6].figure;
const pose = new Pose(), lock = car.spec.maxSteer * car.spec.steerRatio;
const switched = new Set();
for (let i=0; i<=360; i++) {
  const rotation = lock * Math.sin(i * Math.PI / 180);
  arms.update(1/60, rotation, true);
  const hands = arms.grip.hands;
  assert.ok(hands.some(h => h.open === 0), 'one hand supports the rim');
  for (const h of hands) if (h.open > .9) switched.add(h.side);
  assert.ok(arms.arms[0].centre.x > arms.arms[1].centre.x);
  for (const { shoulder, elbow, wrist } of arms.arms) {
    assert.ok(Math.abs(shoulder.distanceTo(elbow) - .32) < .01);
    assert.ok(Math.abs(elbow.distanceTo(wrist) - .283) < .01);
  }
  seatDriver(fig, pose, arms);
  assert.ok(pose.at.every(Number.isFinite));
}
assert.equal(switched.size, 2);
for (let i=0; i<60; i++) arms.update(1/60, 1 - i/60, false);
assert.ok(arms.grip.hands.every(h => h.open > .45 && Math.abs(h.angle) < .2));
arms.dispose();
assert.equal(scene.children.length, 0);
console.log('town-cockpit OK');
