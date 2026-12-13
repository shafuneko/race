// Ground-fitting helpers for scene.js (plain math, no three.js, so node tests can check them).
// The terrain is a coarse grid (12-15 m cells) drawn under fine road / runoff / verge ribbons. Without care its
// triangles poke up through the ribbons, and anything placed with the analytic height floats or sinks, because the
// grid only interpolates that height linearly between its vertices.

// Sampler over a THREE.PlaneGeometry position array after rotateX(-PI/2) (+ translate): (nx+1) x (nz+1) vertices,
// row-major, x and z increasing, faces (a,b,d),(b,c,d) as three.js builds them.
export function gridOf(arr, nx, nz) {
  const W = nx + 1;
  const x0 = arr[0], z0 = arr[2];
  const dx = (arr[nx * 3] - x0) / nx, dz = (arr[nz * W * 3 + 2] - z0) / nz;
  const cellOf = (x, z) => {
    const fx = (x - x0) / dx, fz = (z - z0) / dz;
    const ix = Math.min(nx - 1, Math.max(0, Math.floor(fx))), iz = Math.min(nz - 1, Math.max(0, Math.floor(fz)));
    return [ix, iz, fx - ix, fz - iz];
  };
  const Y = (ix, iz) => arr[(iz * W + ix) * 3 + 1];
  return {
    dx, dz,
    // height of the drawn surface (the actual triangle) at x, z
    at(x, z) {
      const [ix, iz, u, v] = cellOf(x, z);
      const A = Y(ix, iz), B = Y(ix, iz + 1), C = Y(ix + 1, iz + 1), D = Y(ix + 1, iz);
      return u + v <= 1 ? A + (D - A) * u + (B - A) * v : C + (B - C) * (1 - u) + (D - C) * (1 - v);
    },
    // Each terrain triangle interpolates its vertices. The lowest corner of any cell touching
    // this rectangle is a conservative lower bound, including troughs between sample points.
    minUnder(x, z, rx, rz) {
      const [ix0, iz0] = cellOf(x - rx, z - rz), [ix1, iz1] = cellOf(x + rx, z + rz);
      let lo = Infinity;
      for (let j = iz0; j <= iz1 + 1; j++) for (let i = ix0; i <= ix1 + 1; i++) lo = Math.min(lo, Y(i, j));
      return lo;
    },
    // make the drawn triangle at (x, z) no higher than y. Corners are lowered nearest first, each by the least that
    // does it and never below y, so the grid dips under a ribbon without hollowing out the ground beyond its edge.
    // Corners only ever go down, so a point already fixed stays fixed.
    cap(x, z, y) {
      const fx = (x - x0) / dx, fz = (z - z0) / dz;
      if (fx < 0 || fz < 0 || fx > nx || fz > nz) return;
      const [ix, iz, u, v] = cellOf(x, z);
      // corners (array index) and barycentric weights of the containing face: (a,b,d) or (b,c,d)
      const t = (u + v <= 1
        ? [[ix, iz, 1 - u - v], [ix, iz + 1, v], [ix + 1, iz, u]]
        : [[ix + 1, iz + 1, u + v - 1], [ix, iz + 1, 1 - u], [ix + 1, iz, 1 - v]]).map(([a, b, w]) => [(b * W + a) * 3 + 1, w]);
      t.sort((p, q) => q[1] - p[1]);
      let h = 0;
      for (const [k, w] of t) h += arr[k] * w;
      for (const [k, w] of t) {
        if (h <= y) return;
        if (w <= 0 || arr[k] <= y) continue;
        const nv = Math.max(y, arr[k] - (h - y) / w);
        h -= (arr[k] - nv) * w; arr[k] = nv;
      }
    },
  };
}

// Lower the grid under a ribbon band: for every drawn track sample i and both sides, walk outward from the centre to
// dMax(i, side) and cap the grid `margin` below surf(i, d), every 1 m along and ~2 m across.
export function sinkUnderBand(grid, track, hidden, dMax, surf, margin) {
  const step = Math.min(grid.dx, grid.dz) * 0.15;
  for (let i = 0; i < track.N; i++) {
    if (hidden[i]) continue;
    for (const side of [1, -1]) {
      const dm = dMax(i, side), n = Math.max(1, Math.ceil(dm / step));
      for (let k = 0; k <= n; k++) {
        const d = side * dm * k / n;
        grid.cap(track.x[i] + track.lx[i] * d, track.z[i] + track.lz[i] * d, surf(i, d) - margin);
      }
    }
  }
}

// Ground under a box prop. pose {x, z, yaw}; the prop is turned to yaw + PI/2 (local +Z faces the track), local x in
// [-halfX, halfX], local z in [z0, z1]. groundAt(x, z) -> {y, onTrack}. Returns the lowest / highest ground and
// whether any part reaches inside a barrier.
export function footprint(pose, halfX, z0, z1, groundAt) {
  const a = pose.yaw + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  let lo = Infinity, hi = -Infinity, blocked = false;
  for (let u = 0; u <= 6; u++) for (let v = 0; v <= 3; v++) {
    const lx = -halfX + 2 * halfX * u / 6, lz = z0 + (z1 - z0) * v / 3;
    const g = groundAt(pose.x + lx * c + lz * s, pose.z - lx * s + lz * c);
    lo = Math.min(lo, g.y); hi = Math.max(hi, g.y); if (g.onTrack) blocked = true;
  }
  return { lo, hi, blocked };
}

// Level the grid under a box prop (same footprint as above, grown by `pad`) so it stands flat at height y.
export function flatten(grid, pose, halfX, z0, z1, y, pad = 3) {
  const a = pose.yaw + Math.PI / 2, c = Math.cos(a), s = Math.sin(a), step = Math.min(grid.dx, grid.dz) * 0.3;
  const nx = Math.ceil((2 * halfX + 2 * pad) / step), nz = Math.ceil((z1 - z0 + 2 * pad) / step);
  for (let u = 0; u <= nx; u++) for (let v = 0; v <= nz; v++) {
    const lx = -halfX - pad + (2 * halfX + 2 * pad) * u / nx, lz = z0 - pad + (z1 - z0 + 2 * pad) * v / nz;
    grid.cap(pose.x + lx * c + lz * s, pose.z - lx * s + lz * c, y);
  }
}

// Grade every building before sizing its concrete footing: lowering one pad can also lower a
// neighbour's edge. The poses here use the actual mesh yaw, independent of the pit-lane side.
export function fitPaddock(grid, pads) {
  for (const p of pads) {
    flatten(grid, { x: p.x, z: p.z, yaw: p.yaw - Math.PI / 2 }, p.width / 2, -p.depth / 2, p.depth / 2, p.y - 0.12);
  }
  return pads.map((p) => {
    const c = Math.abs(Math.cos(p.yaw)), s = Math.abs(Math.sin(p.yaw));
    const rx = (c * p.width + s * p.depth) / 2, rz = (s * p.width + c * p.depth) / 2;
    return grid.minUnder(p.x, p.z, rx, rz) - 0.1;
  });
}
