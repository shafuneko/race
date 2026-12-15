import * as THREE from 'three';

const identity = new THREE.Matrix4();

// Static, opaque, indexed track surfaces only. Keep the original mesh, material,
// normals, vertex/index buffers and draw order. Reject whole bands outside the
// view, then submit adjacent visible bands together in original index order.
export function cullStaticBands(mesh, quadsPerBand) {
  const g = mesh.geometry, index = g.index.array, position = g.getAttribute('position');
  const span = quadsPerBand * 6;
  if (index.length <= span) return mesh;

  const boxes = [], transformed = new THREE.Box3(), guarded = new THREE.Frustum();
  for (let i = 0; i < index.length; i += span) {
    // Each band references a contiguous range of the packed XYZ attribute.
    // A gap between ribbons can only enlarge this box, never hide a vertex.
    const end = Math.min(i + span, index.length);
    let lo = Infinity, hi = -1;
    for (let j = i; j < end; j++) {
      lo = Math.min(lo, index[j]);
      hi = Math.max(hi, index[j]);
    }
    const box = new THREE.Box3().setFromArray(position.array.subarray(3 * lo, 3 * (hi + 1)));
    boxes.push(box.expandByScalar(0.5));
  }
  mesh.material = [mesh.material];
  g.addGroup(0, index.length, 0);
  // Three r187 collects material groups immediately after this test for each
  // camera, cube face and shadow pass. Never mutate a group descriptor: the
  // main camera render list can still reference it while rendering shadows.
  mesh.intersectsFrustum = function (frustum) {
    // Keep the renderer’s original whole-mesh test. The 0.1–8000 m camera
    // loses depth precision near its far plane in float32. Leave an extra
    // 128 m there for clipping by the GPU, never changing the actual far clip.
    if (!frustum.intersectsObject(this)) { g.groups.length = 0; return false; }
    if (frustum.planes) {
      frustum = guarded.copy(frustum);
      frustum.planes[4].constant += 128;
    }
    const local = this.matrixWorld.equals(identity);
    let count = 0, start = -1;
    for (let i = 0; i <= boxes.length; i++) {
      if (i < boxes.length && frustum.intersectsBox(local ? boxes[i] : transformed.copy(boxes[i]).applyMatrix4(this.matrixWorld))) {
        if (start === -1) start = i * span;
      } else if (start !== -1) {
        const size = Math.min(i * span, index.length) - start;
        const old = g.groups[count];
        if (!old || old.start !== start || old.count !== size) {
          g.groups[count] = { start, count: size, materialIndex: 0 };
        }
        count++;
        start = -1;
      }
    }
    g.groups.length = count;
    return count > 0;
  };
  return mesh;
}
