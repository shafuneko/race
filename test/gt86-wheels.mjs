// Run after bash build.sh. Check the exact GLB downloaded by CarView.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function load(path) {
  const data = Buffer.from(JSON.parse(readFileSync(path, 'utf8')).glb, 'base64');
  const end = 20 + data.readUInt32LE(12);
  const doc = JSON.parse(data.toString('utf8', 20, end));
  const offset = data.byteOffset + end + 8;
  assert.equal(data.readUInt32LE(8), data.length);
  assert.equal(doc.buffers[0].byteLength, data.length - end - 8);
  const read = (n) => {
    const a = doc.accessors[n], start = offset + doc.bufferViews[a.bufferView].byteOffset;
    return a.type === 'SCALAR' ? new Uint32Array(data.buffer, start, a.count)
      : new Float32Array(data.buffer, start, a.count * 3);
  };
  return {doc, read};
}

const src = load('assets/gt86.json'), built = load('dist/gt86.json');
const p = built.read(0), srcPositions = src.read(0);
const pieces = Object.fromEntries(built.doc.meshes.map(m => [m.name, built.read(m.primitives[0].indices)]));
const triangles = (ids) => {
  const result = [];
  for (let i = 0; i < ids.length; i += 3) result.push(ids[i] + ',' + ids[i+1] + ',' + ids[i+2]);
  return result;
};
assert.deepEqual(Object.values(pieces).flatMap(triangles).sort(), triangles(src.read(3)).sort(),
  'keep every triangle exactly once with original winding');
const owner = new Map();
for (const [part, ids] of Object.entries(pieces)) {
  for (const i of new Set(ids)) {
    assert(i * 3 + 2 < p.length);
    const key = [0,1,2].map(k => Math.round(srcPositions[i * 3 + k] * 1e6)).join(',');
    if (owner.has(key)) assert.equal(owner.get(key), part, 'a connected part split across objects');
    owner.set(key, part);
  }
}
for (const name of ['FL', 'FR', 'RL', 'RR']) {
  const {center: [x, y, z], radius} = built.doc.asset.extras.wheels[name];
  const ids = new Set(pieces['wheel_' + name]);
  assert(ids.size && pieces['caliper_' + name].length);
  const support = new Float64Array(360);
  for (const i of ids) {
    assert(Math.abs(p[3*i] - x) < 0.033, 'wrong side');
    const dy = p[3*i+1] - y, dz = p[3*i+2] - z;
    for (let a = 0; a < 360; a++) {
      const t = a * Math.PI / 180;
      support[a] = Math.max(support[a], (dy * Math.cos(t) + dz * Math.sin(t)) / radius);
    }
  }
  const min = Math.min(...support), max = Math.max(...support);
  assert(min > 0.994 && max < 1.001, name + ' tread must remain concentric at all angles');
  console.log(name, 'projected radius variation:', ((max - min) * 315).toFixed(2), 'mm');
}
