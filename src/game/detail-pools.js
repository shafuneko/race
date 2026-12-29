import * as THREE from 'three';

// Add detail to nearby static, world-space instances. Keep the base silhouette
// for shadows and reflections. Layer 2 is excluded from course probes.
export function detailPools(scene, level) {
  const pools = [];
  const eye = new THREE.Vector3(), last = new THREE.Vector3(Infinity, 0, 0);
  const before = scene.onBeforeRender;
  let dirty = true;
  if (level !== 'low') scene.onBeforeRender = function (renderer, world, camera, ...rest) {
    before.call(this, renderer, world, camera, ...rest);
    if (!camera.layers.isEnabled(2)) return;
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (!dirty && eye.distanceToSquared(last) < .25) return;
    last.copy(eye);
    dirty = false;
    for (const refresh of pools) refresh(eye);
  };
  return (geometry, material, range, limit) => {
    if (level === 'low') return () => {};
    if (level !== 'high') { range *= .68; limit = Math.ceil(limit / 2); }
    const mesh = new THREE.InstancedMesh(geometry, material, limit);
    mesh.layers.set(2);
    mesh.count = 0;
    mesh.receiveShadow = level === 'high';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color());
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    const sources = [], candidates = [], cache = [];
    pools.push(eye => {
      let n = 0;
      for (const src of sources) {
        if (src.boundingSphere.distanceToPoint(eye) > range + 2) continue;
        const a = src.instanceMatrix.array;
        for (let i = 0; i < src.count; i++) {
          const p = i * 16 + 12;
          const d = (a[p]-eye.x)**2 + (a[p+1]-eye.y)**2 + (a[p+2]-eye.z)**2;
          if (d >= range*range) continue;
          const item = cache[n] ??= {};
          item.src = src; item.i = i; item.d = d;
          candidates[n++] = item;
        }
      }
      candidates.length = n;
      if (n > limit) candidates.sort((a,b) => a.d - b.d);
      mesh.count = Math.min(n, limit);
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) return;
      for (let k = 0; k < mesh.count; k++) {
        const { src, i } = candidates[k];
        mesh.instanceMatrix.copyAt(k, src.instanceMatrix, i);
        mesh.instanceColor.copyAt(k, src.instanceColor, i);
      }
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
    return src => { sources.push(src); dirty = true; };
  };
}
