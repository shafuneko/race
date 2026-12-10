import { min, max } from '../dmath.js';
import { tmpA, tmpB, tmpC, tmpD } from './scratch.js';
import { applyImpulse } from '../collide.js';

export function resolveWalls(dt) {
    const surf = this.surface;
    if (!surf.wallAt) return;
    // body box (real length x width, around the axle midpoint): corners, side quarter points, nose & tail.
    // Contacts act at CG height so a barrier strike slows and yaws the car rather than flipping it.
    const [Lb, Wb] = this.spec.dims || [4.24, 1.78];
    const hx = Wb / 2, hz = Lb / 2, zc = this.spec.wheelbase * (0.5 - this.spec.frontWeight);
    const pts = this._wallPts || (this._wallPts = []);
    if (pts.key !== Lb + ':' + Wb) {
      pts.length = 0; pts.key = Lb + ':' + Wb;
      for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0.5], [-1, 0.5], [1, 0], [-1, 0], [1, -0.5], [-1, -0.5], [0, 1], [0, -1]]) pts.push([x * hx, zc + z * hz]);
    }
    const p = tmpA, r = tmpB, N = tmpC, vp = tmpD;
    let push = 0, pnx = 0, pnz = 0;
    const fx = this.fwd.x, fz = this.fwd.z, fl = Math.hypot(fx, fz) || 1, ux = fx / fl, uz = fz / fl, lx = uz, lz = -ux;
    for (const [x, z] of pts) {
      p.set(this.pos.x + lx * x + ux * z, this.pos.y, this.pos.z + lz * x + uz * z);
      const hit = surf.wallAt(p.x, p.z, this.wheels[0].hint);
      if (!hit) continue;
      N.set(hit.nx, 0, hit.nz);
      const pen = hit.pen;
      this.pointVel(p, vp);
      const vn = vp.x * N.x + vp.z * N.z;
      const rx = p.x - this.pos.x, rz = p.z - this.pos.z;
      const crn = rz * N.x - rx * N.z;                     // (r x n).y
      const k = 1 / this.mTot + crn * crn / this.I.y;
      let j = 0;
      if (vn < 0) j = -(1.25) * vn / k;
      // depth is resolved by moving the body back (below); as a velocity impulse it would pump energy into the car
      // on a deep contact - only a small bias is kept so a resting contact stays separated
      j += Math.min(pen, 0.05) * 20 / k * dt;
      if (pen > push) { push = pen; pnx = N.x; pnz = N.z; }
      // friction (scrape along the barrier)
      let ix = N.x * j, iz = N.z * j;
      const tx = vp.x - N.x * vn, tz = vp.z - N.z * vn, tl = Math.hypot(tx, tz);
      if (tl > 1e-3 && j > 0) {
        const ex = tx / tl, ez = tz / tl, crt = rz * ex - rx * ez;
        const jt = Math.min(0.35 * j, tl / (1 / this.mTot + crt * crt / this.I.y));
        ix -= ex * jt; iz -= ez * jt;
      }
      applyImpulse(this, ix, iz, rx, rz);
      // contact for effects: point, outward normal, sliding speed along the barrier
      const wc = this.wallContact || (this.wallContact = { x: 0, y: 0, z: 0, nx: 0, nz: 0, vt: 0, t: 0 });
      wc.x = p.x; wc.y = this.pos.y - 0.25; wc.z = p.z; wc.nx = N.x; wc.nz = N.z; wc.vt = tl; wc.t = 0.06;
      if (vn < -1) this.wallHit = max(this.wallHit, min(1, -vn / 15));
      this.lastWallImpact = max(this.lastWallImpact || 0, -vn);
      void r;
    }
    if (push > 0.002) { const m = min(push, 3) * 0.9; this.pos.x += pnx * m; this.pos.z += pnz * m; }
}
