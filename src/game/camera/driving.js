import { suspensionMotion } from '../suspension-motion.js';
import * as THREE from 'three';
import { camModes, CAMP } from './presets.js';
import { gFeel, stepG } from './g-feel.js';
import { stepCameraStickYaw } from '../../input/camera-stick.js';
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const camHint = { i: -1 }, camQ = {}, gradeHint = { i: -1 }, gradeQ = {};
const GRADE_SPAN = 6;
// Rise per metre of the road along the heading (hx, hz). Taken over 12 m, so bumps and kerbs drop out of it.
function roadGrade(track, car, P, hx, hz) {
  const at = d => {
    gradeHint.i = car.wheels[0].hint?.i ?? -1;   // start from the car's own stretch: the course may cross over itself
    return track.query(P.x + hx * d, P.z + hz * d, gradeHint, gradeQ).y;
  };
  return Math.max(-0.25, Math.min(0.25, (at(GRADE_SPAN) - at(-GRADE_SPAN)) / (2 * GRADE_SPAN)));
}
export function updateDrivingCamera(dt, { camera, settings, car, camState, lookBack, viewStick, CITY, ground, track, placeSun }) {
  dt = Math.max(0, dt);
  if (camera.view && camera.view.enabled) camera.clearViewOffset();
  const mode = camModes[settings.camera] || 'CHASE';
  const q = tmpQ.set(car.q.x, car.q.y, car.q.z, car.q.w);
  const P = tmpV.set(car.pos.x, car.pos.y, car.pos.z);
  const speed = car.speed;
  const motion = suspensionMotion(car, camState.motion ??= {});
  const follow = camState.init ? 1 - Math.exp(-11 * dt) : 1, { hold, hit: throwing } = gFeel(settings.gFeel);
  camState.dive = (camState.dive || 0) + (motion.dive * hold - (camState.dive || 0)) * follow;
  camState.lean = (camState.lean || 0) + (motion.lean * hold - (camState.lean || 0)) * follow;
  camState.bump = (camState.bump || 0) + (motion.bump * hold - (camState.bump || 0)) * follow;
  const rebound = camState.bump * 0.065;
  // Keep the stick offset separate from the normal camera follow state, including LOCKED.
  const priorStick = camState.init ? (camState.stickYaw || 0) : 0;
  const stickYaw = camState.stickYaw = lookBack ? 0 : stepCameraStickYaw(priorStick, viewStick, dt);
  // low-passed vertical anchor: the camera rides over bumps/crests smoothly instead of bouncing with the body
  // On a slope it climbs with the road: following the height alone trails by speed x grade / 5, which put the camera
  // 0.7 m down behind the roof on an 8 % climb at 160 km/h.
  const flat = Math.hypot(car.fwd.x, car.fwd.z) || 1, hx = car.fwd.x / flat, hz = car.fwd.z / flat;
  const grade = roadGrade(track, car, P, hx, hz);
  if (!camState.init || camState.ay == null) { camState.ay = P.y; camState.grade = grade; }
  camState.grade += (grade - camState.grade) * Math.min(1, dt * 6);
  camState.ay += camState.grade * (car.vel.x * hx + car.vel.z * hz) * dt;
  camState.ay += (P.y - camState.ay) * Math.min(1, dt * 5);
  const a = car.acc;
  const latG = (a.x * car.left.x + a.z * car.left.z) / 9.81, lonG = (a.x * car.fwd.x + a.z * car.fwd.z) / 9.81;
  camState.lat = (camState.lat || 0) + (latG * hold - (camState.lat || 0)) * Math.min(1, dt * 3);
  camState.lon = (camState.lon || 0) + (lonG * hold - (camState.lon || 0)) * Math.min(1, dt * 3);
  const felt = stepG(camState.g ??= {}, lonG, car, dt, !camState.init), surge = felt.surge * throwing, heave = felt.heave * throwing;
  camState.t = (camState.t || 0) + dt;
  // vibration: road texture grows with speed², kerbs and gravel add a coarse shake (smooth noise, not random jumps)
  let rough = 0;
  for (const w of car.wheels) rough += w.surf === 1 ? 1 : (w.surf === 2 || w.surf === 3) ? 0.45 : 0;   // run-off: a low rumble, not a shaker
  const tt = camState.t;
  const fine = (0.0008 + speed * speed * 1.4e-6) * (Math.sin(tt * 61) * 0.5 + Math.sin(tt * 97 + 0.7) * 0.3 + Math.sin(tt * 149 + 2.1) * 0.2);
  const coarse = rough * 0.0025 * Math.min(1, speed / 15);
  // impacts (barrier / car contact): a sharp shake that dies out in ~0.4 s
  camState.hitS = Math.min(1, Math.max((camState.hitS || 0) - Math.max(0, dt) * 2.5, Math.min(1, (car.wallHit || 0) * 1.4)));
  const hit = camState.hitS * camState.hitS * 0.09, jx = (Math.random() - 0.5) * hit, jy = (Math.random() - 0.5) * hit;
  const vx = Math.sin(tt * 53) * coarse + fine * 0.6, vyv = Math.sin(tt * 71 + 1.3) * coarse + fine;
  if (CAMP[mode]) {
    const C = CAMP[mode];
    // drops back under power and closes in under braking; WIDE and LOCKED add an accel FOV kick
    const lonLag = Math.max(-1.6, Math.min(1.2, camState.lon));
    const dist = C.dist + (lonLag + surge * 0.6) * C.lag - camState.dive * 5,
      height = C.h + camState.dive * 2 + rebound + heave;
    let yaw = Math.atan2(car.fwd.x, car.fwd.z);
    // in a slide the camera follows the PATH more than the nose and moves slower, so the car swings in front of a
    // steady view instead of the whole view swinging with every flick of the tail
    const bSl = speed > 5 ? Math.abs(Math.atan2(car.vLocal.x, Math.max(1, car.vLocal.z))) : 0;
    camState.slide = (camState.slide || 0) + (Math.max(0, Math.min(1, (bSl - 0.08) / 0.25)) - (camState.slide || 0)) * Math.min(1, dt * 3);
    const slK = C.rate === 0 ? 0 : camState.slide;
    if ((C.vel > 0 || slK > 0) && speed > 3) {
      const vy = Math.atan2(car.vel.x, car.vel.z);
      let dyaw = vy - yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      yaw += dyaw * (C.vel + (0.75 - C.vel) * slK) * Math.min(1, (speed - 3) / 10);
    }
    if (lookBack) yaw += Math.PI;
    if (!camState.init || C.rate === 0) camState.yaw = yaw;   // LOCKED: heading 1:1
    let dy = yaw - camState.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    camState.yaw += dy * Math.min(1, dt * (lookBack ? 30 : C.rate * (1 - 0.45 * slK)));
    const viewYaw = camState.yaw + stickYaw;
    // Tilt the camera and its aim with the road, so a hill is framed like the flat: the roof does not hide the way
    // down, nor the car drop out of the picture on a climb. `rise` is the slope in the direction of view (it turns
    // over when looking back).
    const rise = camState.grade * (Math.sin(viewYaw) * hx + Math.cos(viewYaw) * hz);
    const target = tmpV2.set(P.x - Math.sin(viewYaw) * dist, camState.ay + height - rise * dist, P.z - Math.cos(viewYaw) * dist);
    // rigidly follows the smoothed yaw / height / g-lag (no positional spring: it would trail by metres at speed
    // and goes unstable at low frame rates)
    camState.pos.copy(target); camState.init = true;
    // city: never sit inside a building - slide in toward the car until the camera is clear
    if (CITY) for (let k = 0; k < 8 && ground.wallAt(camState.pos.x, camState.pos.z) && !(ground.water(camState.pos.x, camState.pos.z) > 0.5); k++) camState.pos.lerp(tmpV3.set(P.x, camState.pos.y, P.z), 0.22);
    const sq = track.query(camState.pos.x, camState.pos.z, camHint, camQ);
    if (camState.pos.y < sq.y + 0.45) camState.pos.y = sq.y + 0.45;
    camera.position.copy(camState.pos);
    const rx = Math.cos(viewYaw), rz = -Math.sin(viewYaw);
    const sh = C.shake;
    const latO = (camState.lat * 0.10 + camState.lean * 2.5) * (C.roll > 0 ? 1 : 0.3) * (1 - 0.6 * slK);
    camera.position.x += rx * (latO + vx * sh); camera.position.z += rz * (latO + vx * sh);
    camera.position.y += camState.lon * 0.09 + vyv * sh + jy;
    camera.position.x += jx; camera.position.z += jx * 0.6;
    // look a little into the corner (yaw rate) and pitch with the weight transfer (dive under braking, squat on power)
    const yr = car._angVelLocalY ? car._angVelLocalY() : 0;
    camState.into = (camState.into || 0) + (Math.max(-2.6, Math.min(2.6, yr * Math.min(speed, 60) * 0.075)) - (camState.into || 0)) * Math.min(1, dt * 4);
    const ip = camState.into * (C.rate === 0 ? 0.4 : 1) * (1 - 0.75 * slK);
    camState.look.set(P.x + Math.sin(viewYaw) * C.look + rx * ip, camState.ay + C.lookH + rise * C.look + camState.lon * 0.15 - camState.dive * 1.8 + surge * C.lag * 0.7 + heave * 1.8, P.z + Math.cos(viewYaw) * C.look + rz * ip);
    camera.up.set(rx * (camState.lat * 0.45 + camState.lean * 7) * C.roll * (1 - 0.6 * slK), 1, rz * (camState.lat * 0.45 + camState.lean * 7) * C.roll * (1 - 0.6 * slK)).normalize();
    camera.lookAt(camState.look);
    const sp = Math.max(0, Math.min(1, (speed - 8) / 70));
    camState.kick = (camState.kick || 0) + (Math.max(0, Math.min(1, camState.lon)) * C.kick + (car.boost || 0) * C.kick * 0.3 - (camState.kick || 0)) * Math.min(1, dt * 2.5);
    camera.fov = C.fov0 + C.fovS * sp * sp * (3 - 2 * sp) + camState.kick;
  } else {
    // onboard: orientation is low-passed (removes high-frequency body jitter, keeps pitch/roll you feel)
    if (!camState.init || !camState.q) { camState.q = q.clone(); camState.init = true; }
    camState.q.slerp(q, Math.min(1, dt * 18));
    const local = mode === 'HOOD' ? new THREE.Vector3(0, 0.72, 0.45) : new THREE.Vector3(0, 0.02, 2.3);
    // head moves against acceleration (lateral & longitudinal), clamped
    const head = new THREE.Vector3(Math.max(-0.05, Math.min(0.05, -camState.lat * 0.03)), 0, Math.max(-0.04, Math.min(0.04, -camState.lon * 0.025)));
    head.multiplyScalar(0.4);
    camera.position.copy(local.add(head).applyQuaternion(q).add(P));
    camera.position.y += vyv * 0.7 + rebound * 0.55; camera.position.x += vx * 0.4;
    camera.position.y += heave * 0.25;
    // the head nods with the throw
    const fq = camState.q.clone().multiply(tmpQ.setFromAxisAngle(tmpV2.set(1, 0, 0), -surge * 0.014));
    if (lookBack || stickYaw) fq.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), lookBack ? Math.PI : stickYaw));
    camera.quaternion.copy(fq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    { const sp = Math.max(0, Math.min(1, (speed - 8) / 70)); camera.fov = 68 + 10 * sp * sp * (3 - 2 * sp); }
  }
  camera.updateProjectionMatrix();
  placeSun(P);
}
