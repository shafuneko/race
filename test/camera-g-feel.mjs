// The camera answers the G: thrown when the brakes bite, settling while they hold, swinging back when they let go;
// down in a dip and up over a crest. Alike at any frame rate, and scaled by the setting.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updateDrivingCamera } from '../src/game/camera/driving.js';
import { camModes } from '../src/game/camera/presets.js';
const V = THREE.Vector3, DOWN = Math.PI / 180;
// g(t) gives [forward, vertical] acceleration in G, 1 vertical being rest; returns the view at each time asked for.
function ride(g, times, { mode = 0, gFeel = 'mid', dt = 1 / 60 } = {}) {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 8000), camState = { pos: new V(), look: new V(), yaw: 0, init: false }, speed = 40, seen = [];
  const car = { q: new THREE.Quaternion(), pos: new V(), fwd: new V(0, 0, 1), left: new V(1, 0, 0), acc: new V(), vel: new V(0, 0, speed), vLocal: { x: 0, y: 0, z: speed }, speed, wallHit: 0,
    wheels: [0, 1, 2, 3].map(() => ({ surf: 0 })) };
  const track = { query: (x, z, h, o) => Object.assign(o, { y: 0 }) };
  for (let i = 0; seen.length < times.length; i++) {
    const t = i * dt, [lon, up] = g(t); car.pos.set(0, 0.46, speed * t); car.acc.set(0, up * 9.81, lon * 9.81);
    updateDrivingCamera(dt, { camera, settings: { camera: mode, gFeel }, car, camState, lookBack: false, viewStick: null, CITY: false, ground: null, track, placeSun() {} });
    if (t >= times[seen.length] - 1e-9) seen.push({ pitch: Math.asin(camera.getWorldDirection(new V()).y) / DOWN, near: car.pos.z - camera.position.z, high: camera.position.y - car.pos.y });
  }
  return seen;
}
const brake = t => [t >= 1 && t < 4 ? -1 : 0, 1], at = [0.9, 1.3, 3.9, 4.35, 7];
for (let mode = 0; mode < 6; mode++) {
  const name = camModes[mode], [rest, bite, held, swing, after] = ride(brake, at, { mode });
  assert.ok(bite.pitch < held.pitch - 0.1, name + ' is thrown forward before it settles');
  assert.ok(bite.pitch < rest.pitch - 0.3, name + ' dips at the bite');
  assert.ok(swing.pitch > held.pitch + 0.3 && swing.pitch > after.pitch, name + ' swings back when the brakes let go');
  assert.ok(Math.abs(after.pitch - rest.pitch) < 0.05 && Math.abs(after.near - rest.near) < 0.03, name + ' comes to rest');
}
// the steady lean is the same as ever: the throw is gone while the force holds
const [, , held] = ride(brake, at);
assert.ok(Math.abs(held.near - (4.45 - 0.5)) < 0.04, 'steady 1 G brings WIDE 0.5 m closer: ' + held.near);
// dips and crests
const swell = load => t => [0, t >= 1 && t < 2 ? 1 + load : 1];
for (const mode of [0, 1, 2, 3]) {
  const [flat] = ride(swell(0), [1.5], { mode }), [dip] = ride(swell(0.4), [1.5], { mode }), [crest] = ride(swell(-0.4), [1.5], { mode });
  assert.ok(dip.high < flat.high - 0.05 && crest.high > flat.high + 0.05, camModes[mode] + ' sinks in a dip and floats over a crest');
  // a landing or a kick from a kerb must not push the camera down behind the roof
  const [slam] = ride(swell(12), [1.4], { mode, gFeel: 'strong' });
  assert.ok(slam.high > flat.high - 0.3, camModes[mode] + ' keeps its view in a slam');
}
// weak < mid < strong, and an unknown value is the standard
const throwOf = gFeel => { const [a, b] = ride(brake, [0.9, 1.3], { gFeel }); return a.pitch - b.pitch; };
assert.ok(throwOf('weak') < throwOf('mid') * 0.6 && throwOf('strong') > throwOf('mid') * 1.4);
assert.equal(throwOf('?'), throwOf('mid')); assert.equal(throwOf(undefined), throwOf('mid'));
// frame rate
const fine = ride(brake, at, { dt: 1 / 240 });
for (const dt of [1 / 30, 1 / 60, 1 / 144]) ride(brake, at, { dt }).forEach((v, i) => assert.ok(Math.abs(v.pitch - fine[i].pitch) < 0.25, `dt ${dt.toFixed(4)} at ${at[i]} s: ${v.pitch.toFixed(2)} / ${fine[i].pitch.toFixed(2)}`));
console.log('PASS camera G: onset, hold and swing back, dips and crests, strength, frame rate');
