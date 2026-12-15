import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { buildStandSteps } from '../src/game/paddock-geometry.js';

// Compare material assignment, winding, normals and UVs with old box-per-step
// construction. Position rounding allows one float32 write vs mesh transform.
function faces(geometry, materialMap) {
  const { position, normal, uv } = geometry.attributes;
  return geometry.groups.flatMap(g => {
    const triangles = [];
    for (let j = g.start; j < g.start + g.count; j += 3) {
      const t = [materialMap[g.materialIndex]];
      for (let k = j; k < j + 3; k++) {
        const i = geometry.index.getX(k);
        t.push(position.getX(i), position.getY(i), position.getZ(i),
          normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i));
      }
      triangles.push(t.map(n => n.toFixed(5)).join(','));
    }
    return triangles;
  });
}

for (const [first, n] of [[0, 7], [7, 1]]) {
  const orig = Array.from({ length: n }, (_, i) => {
    const k = first + i;
    return new BoxGeometry(56, 0.9, 1.6).translate(0, 0.45 + k * 0.9, -k * 1.6);
  });
  const batched = buildStandSteps(first, n);
  assert.deepEqual(faces(batched, [0, 1]).sort(),
    orig.flatMap(g => faces(g, [0, 0, 1, 1, 0, 0])).sort());
  assert.equal(batched.groups.length, 2);
  assert.equal(batched.index.count, n * 36);
}
console.log('Paddock: identical indexed faces, UVs, normals and materials; 48 groups → 4 per stand');
