// Keep the GT86 steering wheel in the cockpit, behind the windshield instead
// of crossing the exterior glass. The source model's steering wheel is a
// distinct, welded shell; wipers and glass are separate and must stay put.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const path = 'dist/gt86.json';
const asset = JSON.parse(readFileSync(path, 'utf8'));
const glb = Buffer.from(asset.glb, 'base64');
const end = 20 + glb.readUInt32LE(12);
const { accessors, bufferViews, meshes } = JSON.parse(glb.toString('utf8', 20, end));
const stream = (i, ArrayType, channels) => {
  const a = accessors[i], v = bufferViews[a.bufferView];
  assert(!v.byteStride);
  return new ArrayType(glb.buffer, glb.byteOffset + end + 8 + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * channels);
};
const body = meshes.find(m => m.name === 'body').primitives[0];
const p = stream(body.attributes.POSITION, Float32Array, 3);
const ids = stream(body.indices, Uint32Array, 1);
const lo = [-0.1205, 0.207, 0.1585], hi = [-0.036, 0.232, 0.1956];
const inside = new Set();
for (const i of ids) {
  if (lo.every((min, a) => p[3*i+a] >= min && p[3*i+a] <= hi[a])) inside.add(i);
}
// Reject an unexpected source revision rather than moving part of the glass.
const parent = new Map(), weld = new Map();
function root(i) {
  if (!parent.has(i)) parent.set(i, i);
  let r = i;
  while (r !== parent.get(r)) r = parent.get(r);
  parent.set(i, r);
  return r;
}
for (const i of inside) {
  const key = [0,1,2].map(k => Math.round(p[3*i+k] * 1e6)).join(',');
  if (weld.has(key)) parent.set(root(i), root(weld.get(key)));
  else weld.set(key, i);
}
for (let i=0; i<ids.length; i+=3) {
  const [a,b,c] = ids.subarray(i,i+3);
  if (inside.has(a) && inside.has(b) && inside.has(c)) {
    parent.set(root(b), root(a)); parent.set(root(c), root(a));
  }
}
assert(inside.has(20379), 'Calibrate to the GT86 steering wheel shell');
const selected = new Set([...inside].filter(i => root(i) === root(20379)));
assert.equal(selected.size, 105, 'Expected only the GT86 steering wheel vertices');
let triangles = 0;
for (let i=0; i<ids.length; i+=3) {
  const count = Number(selected.has(ids[i])) + Number(selected.has(ids[i+1])) + Number(selected.has(ids[i+2]));
  assert(count === 0 || count === 3, 'Steering-wheel shell crosses another body part');
  if (count) triangles++;
}
assert.equal(triangles, 168);
for (const i of selected) {
  p[3*i+1] -= 0.012;
  p[3*i+2] -= 0.026;
}
asset.glb = glb.toString('base64');
writeFileSync(path, JSON.stringify(asset));
