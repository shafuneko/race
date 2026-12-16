// A first frame whose rAF timestamp predates the loop's start time must not shake the chase camera.
import * as THREE from 'three';
import { updateDrivingCamera } from '../src/game/camera/driving.js';
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 8000);
const car = {
  q: { x: 0, y: 0, z: 0, w: 1 }, pos: new THREE.Vector3(0, 0.5, 0), acc: new THREE.Vector3(0, 9.81, 0),
  fwd: new THREE.Vector3(0, 0, 1), left: new THREE.Vector3(1, 0, 0), vel: new THREE.Vector3(), vLocal: { x: 0, z: 0 },
  wheels: [{ surf: 0 }, { surf: 0 }, { surf: 0 }, { surf: 0 }], speed: 0, wallHit: 0, _angVelLocalY: () => 0,
};
const track = { query: (x, z, h, o) => Object.assign(o, { y: 0 }) };
let worst = 0;
for (const mode of [0, 1, 2, 3]) {
  const camState = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, init: false, look: new THREE.Vector3() };
  const args = { camera, settings: { camera: mode }, car, camState, lookBack: false, viewStick: null, CITY: false, ground: null, track, placeSun: () => {} };
  for (const dt of [-6.7, -0.2, 0, 0.016, 0.016, 0.1, 0.016]) {
    // the frame loop clamps dt; the camera must also stay sane if a caller does not
    updateDrivingCamera(dt, args);
    const off = camera.position.distanceTo(car.pos);
    worst = Math.max(worst, off);
    if (!(off < 7.5) || !(camState.hitS <= 1)) { console.error('FAIL', { mode, dt, off, hitS: camState.hitS }); process.exit(1); }
  }
}
console.log('PASS camera stays within', worst.toFixed(2), 'm of the car through negative and zero frame times');
