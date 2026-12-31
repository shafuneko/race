import * as THREE from 'three';

// The instances of a source by squares of ground. The eye moves on with every frame,
// and only the few squares around it have to be gone through.
const SQUARE = 30;
function squares(src) {
  const a = src.instanceMatrix.array, all = new Map();
  for (let i = 0; i < src.count; i++) {
    const x = Math.round(a[i * 16 + 12] / SQUARE), z = Math.round(a[i * 16 + 14] / SQUARE), key = x + ',' + z;
    if (!all.has(key)) all.set(key, { x: x * SQUARE, z: z * SQUARE, list: [] });
    all.get(key).list.push(i);
  }
  return [...all.values()];
}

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
    const moved = eye.distanceTo(last);
    if (!dirty && moved < .5) return;
    last.copy(eye);
    dirty = false;
    for (const refresh of pools) refresh(eye, moved);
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
    let furthest = Infinity;
    pools.push((eye, moved) => {
      // The furthest instance that was shown is no further away now than it was plus the way the eye has come.
      const near = Math.min(range, furthest + moved + .01), reach = near + SQUARE * .71;
      let n = 0;
      for (const source of sources) {
        const { src } = source;
        if (src.boundingSphere.distanceToPoint(eye) > near + 2) continue;
        const a = src.instanceMatrix.array;
        for (const { x, z, list } of source.squares ??= squares(src)) if ((x-eye.x)**2 + (z-eye.z)**2 < reach*reach) for (const i of list) {
          const p = i * 16 + 12;
          const d = (a[p]-eye.x)**2 + (a[p+1]-eye.y)**2 + (a[p+2]-eye.z)**2;
          if (d >= near*near) continue;
          const item = cache[n] ??= {};
          item.src = src; item.i = i; item.d = d;
          candidates[n++] = item;
        }
      }
      candidates.length = n;
      if (n >= limit) candidates.sort((a,b) => a.d - b.d);
      furthest = n >= limit ? Math.sqrt(candidates[limit-1].d) : Infinity;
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
    return src => { sources.push({ src, squares: null }); dirty = true; };
  };
}
