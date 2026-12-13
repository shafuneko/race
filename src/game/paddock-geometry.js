import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';

export function buildStandSteps(first, count) {
  // Preserve all existing box faces, UVs and normals. Put the crowd faces
  // together in the index so each material needs at most one draw per mesh.
  const box = new BoxGeometry(56, 0.9, 1.6);
  const { position, normal, uv } = box.attributes;
  const n = position.count, buckets = [[], []];
  const xyz = new Float32Array(count * n * 3), normals = new Float32Array(count * n * 3);
  const uvs = new Float32Array(count * n * 2);
  for (let step = 0; step < count; step++) {
    const k = first + step, offset = step * n;
    for (let i = 0; i < n; i++) {
      const v = (offset + i) * 3;
      xyz[v] = position.getX(i);
      xyz[v + 1] = position.getY(i) + 0.45 + k * 0.9;
      xyz[v + 2] = position.getZ(i) - k * 1.6;
    }
    normals.set(normal.array, offset * 3);
    uvs.set(uv.array, offset * 2);
    for (const { start, count: size, materialIndex } of box.groups) {
      const bucket = buckets[materialIndex === 2 || materialIndex === 3 ? 1 : 0];
      for (let i = start; i < start + size; i++) bucket.push(offset + box.index.getX(i));
    }
  }
  box.dispose();
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(xyz, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(buckets.flat());
  geo.addGroup(0, buckets[0].length, 0);
  geo.addGroup(buckets[0].length, buckets[1].length, 1);
  return geo;
}
