import * as THREE from 'three';

// Cockpit coordinates are in metres, +X left, +Z forward. The model's datum
// sits 115 mm below the tyres. Both the mirrors and driver's eye use this frame.
export const SEAT = new THREE.Vector3(-.37, 1.165, -.117);
const rotation = new THREE.Quaternion();
const offset = new THREE.Vector3();

export function cockpitFrame(frame, { spec, pos, q }) {
  rotation.set(q.x, q.y, q.z, q.w);
  offset.set(0, -spec.cgHeight - .115, spec.wheelbase * (.5 - spec.frontWeight));
  offset.applyQuaternion(rotation).add(pos);
  return frame.makeRotationFromQuaternion(rotation).setPosition(offset);
}
