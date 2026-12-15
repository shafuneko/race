import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cullStaticBands } from '../src/game/ribbon-culling.js';

function frustum(camera, at, to) {
  camera.position.set(...at);
  camera.lookAt(...to);
  camera.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
const eye = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 180);
const light = new THREE.OrthographicCamera(-24, 24, 24, -24, 0.1, 280);
const views = [
  frustum(eye, [0, 8, 95], [0, 0, -70]),
  frustum(light, [36, 100, 35], [0, 0, 0]),
  frustum(eye, [0, 2, 0], [0, 40, 0]),
  frustum(eye, [0, 0, 0], [30, 0, 0]),
  frustum(eye, [-28, 4, -92], [0, 0, 10]),
];
let culled = 0, submitted = 0;
for (const [width, height, rows] of [[8, 413, 64], [26, 2497, 64], [235, 173, 8]]) {
  const geometry = new THREE.PlaneGeometry(width, height, width, height);
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setX(i, p.getX(i) + 41 * Math.sin(p.getZ(i) / 29));
    p.setY(i, 0.6 * Math.cos(p.getZ(i) / 11));
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(geometry, material);
  const index = geometry.index.array, saved = index.slice(), normals = geometry.attributes.normal.array.slice();
  cullStaticBands(mesh, width * rows);
  assert.equal(mesh.material[0], material);
  for (const transform of [false, true]) {
    if (transform) {
      mesh.rotation.y = 0.35;
      mesh.position.set(10, 0.8, -8);
      mesh.scale.set(0.85, 1.3, -1);
      mesh.updateMatrixWorld();
    }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const point = (v, i) => v.fromBufferAttribute(p, index[i]).applyMatrix4(mesh.matrixWorld);
    let snapshot = [], queued = [];
    for (const view of views) {
      const visible = mesh.intersectsFrustum(view);
      assert.deepEqual(queued, snapshot, 'shadow/next view mutated a queued draw');
      assert.equal(visible, geometry.groups.length > 0);
      queued = geometry.groups.slice();
      snapshot = queued.map(group => ({ ...group }));
      let end = -1;
      const kept = new Uint8Array(index.length / 3);
      for (const group of queued) {
        assert.equal(group.materialIndex, 0);
        assert.ok(group.start > end && group.count > 0); // ordered, disjoint and coalesced
        end = group.start + group.count;
        assert.ok(group.start % 6 === 0 && group.count % 6 === 0 && end <= index.length);
        kept.fill(1, group.start / 3, end / 3);
      }
      // Independent triangle-plane check, not a second box test. A rejected
      // triangle must be wholly outside at least one common clipping plane.
      for (let i = 0; i < index.length; i += 3) {
        if (kept[i / 3]) { submitted++; continue; }
        point(a, i); point(b, i + 1); point(c, i + 2);
        assert.ok(view.planes.some(q => q.distanceToPoint(a) < 0 &&
          q.distanceToPoint(b) < 0 && q.distanceToPoint(c) < 0), 'potentially visible triangle dropped');
        culled++;
      }
    }
  }
  assert.equal(geometry.index.array, index);
  assert.deepEqual(index, saved);
  assert.deepEqual(geometry.attributes.normal.array, normals);
}
// At the real camera's 8 km far plane, keep the immediately adjacent band
// for GPU rounding, cull the remote band, and never shift the source frustum.
const farGuard = new THREE.PlaneGeometry(4, 640, 1, 5).rotateX(-Math.PI / 2).translate(0, 0, -8000);
const track = cullStaticBands(new THREE.Mesh(farGuard), 1);
const farView = frustum(new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 8000), [0, 0, 0], [0, 0, -1]);
const savedView = farView.clone();
assert.equal(track.intersectsFrustum(farView), true);
assert.deepEqual(farGuard.groups, [{ start: 6, count: 24, materialIndex: 0 }]);
assert.deepEqual(farView, savedView);

const tiny = new THREE.Mesh(new THREE.PlaneGeometry(1, 1)), original = tiny.material;
assert.equal(cullStaticBands(tiny, 1), tiny);
assert.equal(tiny.material, original);
assert.equal(tiny.geometry.groups.length, 0);

assert.ok(culled && submitted);
console.log('Static track bands: %d culled triangles outside a common plane; %d submitted.', culled, submitted);
