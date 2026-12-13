import assert from 'node:assert/strict';
import fs from 'node:fs';
const masks = JSON.parse(fs.readFileSync(new URL('../src/game/car-glass.json', import.meta.url)));
for (const [name, [vertices, mask]] of Object.entries(masks)) {
  const b = Buffer.from(JSON.parse(fs.readFileSync(new URL('../assets/'+name+'.json', import.meta.url))).glb, 'base64');
  const end = 20 + b.readUInt32LE(12);
  const j = JSON.parse(b.toString('utf8', 20, end));
  const primitive = j.meshes.find(m => m.name === 'body').primitives[0];
  assert.equal(vertices,j.accessors[primitive.attributes.POSITION].count);
  const a = j.accessors[primitive.indices], v = j.bufferViews[a.bufferView];
  const C = { 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  const indices = new C(b.buffer,b.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count);
  const painted = new Set();
  for(let i=0;i<indices.length;i+=3) painted.add(indices.subarray(i,i+3).join(','));
  assert.equal(mask.length%3,0);
  assert(mask.length > 300 && mask.length < indices.length * 0.025);
  for(let i=0;i<mask.length;i+=3) assert(painted.delete(mask.slice(i,i+3).join(',')), name+' stale or duplicate triangle');
  console.log(name, mask.length/3, 'glazing triangles');
}
