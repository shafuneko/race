// Body collisions on the ground plane. Each car is an oriented box (its real length x width) around the
// axle midpoint; contacts act at the centre-of-mass height, so a hit turns and slows the car (yaw + linear)
// instead of flipping it. Car vs car: separating-axis test between the two boxes, then an impulse with
// restitution and friction, plus a position split so they never stay interlocked.
import { V3 } from './dmath.js';

// box frame of a car on the ground plane: centre, unit forward f and left l (xz), half sizes
export function carBox(car, out) {
  const [L, W] = car.spec.dims || [4.24, 1.78];
  let fx = car.fwd.x, fz = car.fwd.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const zc = car.spec.wheelbase * (0.5 - car.spec.frontWeight);
  out.cx = car.pos.x + fx * zc; out.cz = car.pos.z + fz * zc;
  out.fx = fx; out.fz = fz; out.lx = fz; out.lz = -fx;   // left = up x forward
  out.hz = L / 2; out.hx = W / 2;
  return out;
}

const A = {}, B = {};
const _pa = new V3(), _pb = new V3(), _va = new V3(), _vb = new V3();
const SG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], _cn = [[0, 0], [0, 0], [0, 0], [0, 0]];
const corners = (b) => { for (let k = 0; k < 4; k++) { const [sf, sl] = SG[k]; _cn[k][0] = b.cx + b.fx * b.hz * sf + b.lx * b.hx * sl; _cn[k][1] = b.cz + b.fz * b.hz * sf + b.lz * b.hx * sl; } return _cn; };
const rad = (b, nx, nz) => b.hz * Math.abs(b.fx * nx + b.fz * nz) + b.hx * Math.abs(b.lx * nx + b.lz * nz);

// resolve one pair; returns impact speed (m/s, 0 if no contact)
export function collideCars(ca, cb) {
  const dx0 = cb.pos.x - ca.pos.x, dz0 = cb.pos.z - ca.pos.z;
  if (dx0 * dx0 + dz0 * dz0 > 64) return 0;             // broad phase: centres > 8 m apart
  if (Math.abs(cb.pos.y - ca.pos.y) > 1.6) return 0;      // one car airborne over the other
  carBox(ca, A); carBox(cb, B);
  const dx = B.cx - A.cx, dz = B.cz - A.cz;
  let best = Infinity, nx = 0, nz = 0, owner = 0;
  for (let q = 0; q < 4; q++) {
    const ax = q === 0 ? A.fx : q === 1 ? A.lx : q === 2 ? B.fx : B.lx, az = q === 0 ? A.fz : q === 1 ? A.lz : q === 2 ? B.fz : B.lz, o = q < 2 ? 0 : 1;
    const dist = dx * ax + dz * az;
    const ov = rad(A, ax, az) + rad(B, ax, az) - Math.abs(dist);
    if (ov <= 0) return 0;                                 // separating axis found
    if (ov < best) { best = ov; const sg = dist >= 0 ? 1 : -1; nx = ax * sg; nz = az * sg; owner = o; }
  }
  // contact point: deepest corner of the other box along the normal (n points from A to B)
  let px = 0, pz = 0;
  if (owner === 0) { let m = Infinity; for (const c of corners(B)) { const v = c[0] * nx + c[1] * nz; if (v < m) { m = v; px = c[0]; pz = c[1]; } } }
  else { let m = -Infinity; for (const c of corners(A)) { const v = c[0] * nx + c[1] * nz; if (v > m) { m = v; px = c[0]; pz = c[1]; } } }
  const va = ca.pointVel(_pa.set(px, ca.pos.y, pz), _va), vb = cb.pointVel(_pb.set(px, cb.pos.y, pz), _vb);
  const rvx = vb.x - va.x, rvz = vb.z - va.z;
  const vn = rvx * nx + rvz * nz;
  const rax = px - ca.pos.x, raz = pz - ca.pos.z, rbx = px - cb.pos.x, rbz = pz - cb.pos.z;
  // contact assist: against a CPU car the player counts as heavier (is pushed about less, shoves a little more)
  const ka = ca.isPlayer && !cb.isPlayer ? 0.5 : 1, kb = cb.isPlayer && !ca.isPlayer ? 0.5 : 1;
  const ia = ka / ca.mTot, ib = kb / cb.mTot, Ia = ka / ca.I.y, Ib = kb / cb.I.y;
  // yaw-only rotational term: (r x n).y = rz*nx - rx*nz
  const crA = raz * nx - rax * nz, crB = rbz * nx - rbx * nz;
  let jn = 0;
  if (vn < 0) {
    const k = ia + ib + crA * crA * Ia + crB * crB * Ib;
    jn = -(1 + 0.25) * vn / k;
    // friction along the tangent (scrape), capped by Coulomb
    const tx = rvx - nx * vn, tz = rvz - nz * vn, tl = Math.hypot(tx, tz);
    let jtx = 0, jtz = 0;
    if (tl > 1e-3) {
      const ux = tx / tl, uz = tz / tl;
      const ctA = raz * ux - rax * uz, ctB = rbz * ux - rbx * uz;
      const kt = ia + ib + ctA * ctA * Ia + ctB * ctB * Ib;
      const jt = Math.min(0.15 * jn, tl / kt);           // low: rubbing cars slide past rather than drag each other
      jtx = -ux * jt; jtz = -uz * jt;
    }
    const ix = nx * jn + jtx, iz = nz * jn + jtz;          // impulse on B (A gets the opposite)
    applyImpulse(ca, -ix * ka, -iz * ka, rax, raz);
    applyImpulse(cb, ix * kb, iz * kb, rbx, rbz);
  }
  // positional split (by inverse mass) so the boxes separate even when resting against each other
  const push = Math.max(0, best - 0.005) * 0.8, wa = ia / (ia + ib), wb = ib / (ia + ib);
  ca.pos.x -= nx * push * wa; ca.pos.z -= nz * push * wa;
  cb.pos.x += nx * push * wb; cb.pos.z += nz * push * wb;
  const imp = Math.max(0, -vn);
  ca.touchT = 0.8; cb.touchT = 0.8; ca.touchBy = cb; cb.touchBy = ca;
  // Share a visual contact sample so two rendered cars emit one burst.
  if (imp > 2) ca.impactFx = cb.impactFx = { x: px, y: (ca.pos.y + cb.pos.y) * 0.5, z: pz, imp };
  if (imp > 1) { for (const c of [ca, cb]) { c.wallHit = Math.max(c.wallHit, Math.min(1, imp / 15)); c.lastWallImpact = Math.max(c.lastWallImpact || 0, imp); c.carHit = Math.max(c.carHit || 0, imp); } }
  return imp;
}

// impulse (ix, iz) applied at ground-plane offset (rx, rz) from the CG, at CG height -> linear + yaw only
export function applyImpulse(car, ix, iz, rx, rz) {
  if(car.forceTrace) car.forceTrace.record('impact','衝突',null,{x:car.pos.x+rx,y:car.pos.y,z:car.pos.z+rz},{x:ix,y:0,z:iz},1,'N·s');
  car.vel.x += ix / car.mTot; car.vel.z += iz / car.mTot;
  const ty = rz * ix - rx * iz;                           // (r x J).y
  // yaw axis in world = car up; the angular velocity change about it
  const dw = ty / car.I.y;
  car.angVel.x += car.up.x * dw; car.angVel.y += car.up.y * dw; car.angVel.z += car.up.z * dw;
}

export function collideAll(cars) {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collideCars(cars[i], cars[j]);
}
