import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeGrandstandStep } from '../src/game/scene.js';

const crowd = new THREE.MeshStandardMaterial({ color: 0x778899 });
const stand = new THREE.MeshStandardMaterial({ color: 0x9a9a94 });
const original = new THREE.BoxGeometry(56, 0.9, 1.6);
const originalMaterials = [crowd, crowd, stand, stand, crowd, crowd];
const step = makeGrandstandStep(crowd, stand);

function materialByIndex(geometry, materials) {
  const slots = [];
  for (const { start, count, materialIndex } of geometry.groups) {
    assert.equal(start, slots.length, 'groups are adjacent, in index order');
    for (let i = start; i < start + count; i++) slots.push(materials[materialIndex]);
  }
  assert.equal(slots.length, geometry.index.count);
  return slots;
}
assert.equal(original.groups.length, 6);
assert.equal(step.geometry.groups.length, 3);
const before = materialByIndex(original, originalMaterials);
const after = materialByIndex(step.geometry, step.material);
assert(after.every((material, i) => material === before[i]));
assert.deepEqual(step.geometry.index.array, original.index.array);
for (const name of ['position', 'normal', 'uv']) {
  assert.deepEqual(step.geometry.attributes[name].array, original.attributes[name].array);
}
assert.notEqual(step.geometry, makeGrandstandStep(crowd, stand).geometry);
console.log('Grandstand: six face submissions reduced to three, original indices, attributes and material assignment unchanged');
