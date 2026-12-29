import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { smoothBody } from '../src/game/body-normals.js';

const mesh = new BufferGeometry();
mesh.setAttribute('position', new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3));
mesh.setAttribute('normal', new Float32BufferAttribute([0,0,1, .2,0,Math.sqrt(.96), 0,1,0], 3));
mesh.setIndex([0,1,2]);
const result = smoothBody(mesh);
assert.equal(result, smoothBody(mesh));
assert.equal(result.index, mesh.index);
assert.equal(result.attributes.position, mesh.attributes.position);
assert.equal(mesh.attributes.normal.getX(0), 0);
const n = result.attributes.normal;
assert.ok(n.getX(0) > 0 && n.getX(0) < .2);
assert.equal(n.getY(2), 1);
assert.ok(Math.abs(Math.hypot(n.getX(0), n.getZ(0)) - 1) < 1e-6);
console.log('PASS smooth normals, preserve sharp creases and shared geometry');
