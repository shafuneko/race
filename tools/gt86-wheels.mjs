// Repartition the bundled GT86's original GLB at build time, not in the renderer.
// The old radial cut crossed the front tire, leaving parts attached to the body.
// Keep connected parts whole, including seams where the UVs split vertex indices.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const asset = JSON.parse(readFileSync('assets/gt86.json', 'utf8'));
const glb = Buffer.from(asset.glb, 'base64');
const end = 20 + glb.readUInt32LE(12);
const doc = JSON.parse(glb.toString('utf8', 20, end));
const bin = glb.subarray(end + 8);
const { accessors, bufferViews, meshes, nodes } = doc;
const xyz = accessors[0], original = accessors[3]; // unsplit triangle list still in the export
assert.equal(xyz.count, 38169, 'GT86 source changed: recalibrate mesh split');
assert.equal(original.count, 157152, 'Expected the unsplit GT86 mesh');
assert(xyz.type === 'VEC3' && xyz.componentType === 5126 && original.componentType === 5125);
const positions = new Float32Array(bin.buffer, bin.byteOffset + bufferViews[xyz.bufferView].byteOffset, xyz.count * 3);
const indices = new Uint32Array(bin.buffer, bin.byteOffset + bufferViews[original.bufferView].byteOffset, original.count);
const parent = Int32Array.from({length: xyz.count}, (_, i) => i);
function root(i) {
  while (i !== parent[i]) i = parent[i] = parent[parent[i]];
  return i;
}
const welded = new Map();
for (let i = 0; i < xyz.count; i++) {
  const key = [0, 1, 2].map(k => Math.round(positions[i * 3 + k] * 1e6)).join(',');
  if (welded.has(key)) parent[i] = welded.get(key);
  else welded.set(key, i);
}
for (let i = 0; i < indices.length; i += 3) {
  const a = root(indices[i]);
  parent[root(indices[i + 1])] = parent[root(indices[i + 2])] = a;
}

// Individual hub axes measured on the exported model. The two sides have
// slightly different heights; sharing a single pivot makes the rims orbit.
const centers = {
  FL: [ 0.18075, 0.0721,  0.2904], FR: [-0.18075, 0.0768,  0.2904],
  RL: [ 0.18075, 0.0721, -0.3003], RR: [-0.18075, 0.0772, -0.3003],
};
const parts = new Map();
for (let i = 0; i < indices.length; i += 3) {
  const id = root(indices[i]);
  if (!parts.has(id)) parts.set(id, []);
  parts.get(id).push(indices[i], indices[i+1], indices[i+2]);
}
const groups = { body: [] };
for (const [name, center] of Object.entries(centers)) {
  groups['wheel_' + name] = [];
  groups['caliper_' + name] = [];
  Object.assign(doc.asset.extras.wheels[name], {center, radius: 0.0735});
}
for (const part of parts.values()) {
  let group = 'body';
  for (const [name, [x,y,z]] of Object.entries(centers)) {
    if (!part.every(i => Math.abs(positions[i*3]-x) < 0.033 &&
      Math.hypot(positions[i*3+1]-y, positions[i*3+2]-z) < 0.077)) continue;
    // The brake carrier and its fasteners sit behind the axle; the rotor,
    // spokes and hub bolts belong to the spinning assembly.
    const fixed = part.every(i => positions[i*3+2] < z - 0.010);
    group = (fixed ? 'caliper_' : 'wheel_') + name;
    break;
  }
  for (const index of part) groups[group].push(index);
}

// Only the outer tread needs rounding; retain the molded sidewalls, rims,
// original normals and UVs. Work per unique vertex, not per incident triangle.
for (const [name, [,y,z]] of Object.entries(centers)) {
  const {radius} = doc.asset.extras.wheels[name];
  for (const i of new Set(groups['wheel_' + name])) {
    const offset = 3 * i, dy = positions[offset + 1] - y, dz = positions[offset + 2] - z;
    const r = Math.hypot(dy, dz);
    if (r < 0.070) continue;
    positions[offset + 1] = y + dy * radius / r;
    positions[offset + 2] = z + dz * radius / r;
  }
}
for (let axis = 0; axis < 3; axis++) {
  let min = Infinity, max = -Infinity;
  for (let i = axis; i < positions.length; i += 3) {
    min = Math.min(min, positions[i]); max = Math.max(max, positions[i]);
  }
  xyz.min[axis] = min; xyz.max[axis] = max;
}

// Reuse the texture and normal/UV streams byte-for-byte. Replace all
// old index sets, including the unused source copy, to avoid shipping it twice.
const primitive = meshes[0].primitives[0];
let offset = bufferViews[original.bufferView].byteOffset;
const chunks = [bin.subarray(0, offset)];
accessors.length = 3;
bufferViews.length = original.bufferView;
meshes.length = 0;
nodes.length = 1;
nodes[0].children = [];
for (const [name, group] of Object.entries(groups)) {
  assert(group.length > 0, 'Missing GT86 part: ' + name);
  const bytes = Buffer.alloc(group.length * 4);
  group.forEach((index, i) => bytes.writeUInt32LE(index, i * 4));
  chunks.push(bytes);
  const bufferView = bufferViews.push({buffer: 0, byteOffset: offset, byteLength: bytes.length, target: 34963}) - 1;
  const indices = accessors.push({bufferView, componentType: 5125, count: group.length, type: 'SCALAR'}) - 1;
  const mesh = meshes.push({name, primitives: [{...primitive, indices}]}) - 1;
  nodes[0].children.push(nodes.push({name, mesh}) - 1);
  offset += bytes.length;
}
doc.buffers[0].byteLength = offset;
const json = Buffer.from(JSON.stringify(doc));
const padded = (json.length + 3) & ~3;
const header = Buffer.alloc(20 + padded + 8, 0x20);
glb.copy(header, 0, 0, 20);
header.writeUInt32LE(header.length + offset, 8);
header.writeUInt32LE(padded, 12);
json.copy(header, 20);
header.writeUInt32LE(offset, 20 + padded);
header.writeUInt32LE(0x004e4942, 24 + padded);
asset.glb = Buffer.concat([header, ...chunks]).toString('base64');
writeFileSync('dist/gt86.json', JSON.stringify(asset));
