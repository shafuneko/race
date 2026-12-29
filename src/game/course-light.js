import * as THREE from 'three';

// One ground-plane field for the whole course. R: asphalt, G: barriers,
// B: canopy cover, A: canopy shade projected toward the ground.
export function courseLight(track, sun, size = 512) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < track.N; i++) {
    x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]);
    z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]);
  }
  x0 -= 100; z0 -= 100;
  const sx = size / (x1 + 100 - x0), sz = size / (z1 + 100 - z0);
  const data = new Uint8Array(size * size * 4);
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const uv = new THREE.Vector4(x0, z0, sx / size, sz / size);
  function stamp(x, z, radius, channel) {
    const u = (x - x0)*sx - .5, v = (z - z0)*sz - .5;
    const rx = radius*sx, rz = radius*sz;
    const endX = Math.min(size-1, u+rx), endZ = Math.min(size-1, v+rz);
    for (let j = Math.max(0, Math.ceil(v-rz)); j <= endZ; j++) {
      const row = 1 - ((j-v)/rz)**2;
      for (let i = Math.max(0, Math.ceil(u-rx)); i <= endX; i++) {
        const k = (j*size+i)*4 + channel;
        const weight = Math.max(0, row - ((i-u)/rx)**2);
        data[k] = Math.max(data[k], Math.round(255*weight*weight*(3-2*weight)));
      }
    }
  }
  for (let i = 0; i < track.N; i++) {
    if (track.hiddenI?.[i]) continue;
    const x = track.x[i], z = track.z[i];
    stamp(x, z, track.hw[i]*1.5 + 2, 0);
    for (const d of [track.wallL[i], -track.wallR[i]]) {
      stamp(x + track.lx[i]*d, z + track.lz[i]*d, 9, 1);
    }
  }
  function tree(x, z, height) {
    const reach = height*.56 / Math.max(.32, sun.y);
    stamp(x,z,Math.max(5,height*.88),2);
    stamp(x-sun.x*reach,z-sun.z*reach,Math.max(4,height*.55),3);
  }
  return { map, uv, tree };
}
