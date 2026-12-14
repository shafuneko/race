import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Q, V3 } from '../src/sim/dmath.js';
import { G } from '../src/sim/physics/scratch.js';
import { integrateBody } from '../src/sim/physics/rigidbody.js';

const h = 0.001;
const limbs = v => [v.x, v.y, v.z];
const quat = q => [q.x, q.y, q.z, q.w];
const vectorDiff = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const body = () => ({
  mTot: 1250, mSpr: 1080, I: new V3(1826, 2006, 468),
  force: new V3(80, 25, -5), torque: new V3(11, -17, 9), up: new V3(0, 1, 0),
  pos: new V3(1, 20, 2), vel: new V3(1, 2, 3), prevVel: new V3(), acc: new V3(),
  q: new Q(.16, -.12, .25, .93).norm(), angVel: new V3(2, 3, 4)
});
const snapshot = c => ({
  q: quat(c.q), angVel: limbs(c.angVel),
  ...Object.fromEntries(['force','torque','up','pos','vel','prevVel','acc','I'].map(k => [k, limbs(c[k])]))
});
function angular(c) {
  const q = new Q().copy(c.q);
  const w = q.irotate(c.angVel, new V3());
  const Lb = new V3(c.I.x * w.x, c.I.y * w.y, c.I.z * w.z);
  return { q, w, L: q.rotate(Lb, new V3()), E: w.dot(Lb) / 2 };
}
function assertFinite(s) {
  assert(Object.values(s).flat().every(Number.isFinite));
}
{
  const c = body(), old = angular(c);
  assert.equal(integrateBody.call(c, h), 0, 'ordinary full-step branch');
  const next = angular(c), m = old.w.clone().add(next.w).scale(.5);
  const work = h * old.q.rotate(m, new V3()).dot(c.torque);
  assert(Math.abs(work) > 1e-4, 'meaningful nonzero torque work');
  assert(next.L.clone().sub(old.L).addScaled(c.torque, -h).len() < 1e-8, 'world angular impulse');
  assert(Math.abs(next.E - old.E - work) < 1e-8, 'rotational work');
  assert(Math.abs(Math.hypot(...quat(c.q)) - 1) <= 1e-12, 'unit output quaternion');
  assertFinite(snapshot(c));
}

for (const [label, alter, dt, error] of [
  ['infinite dt', () => {}, Infinity, /invalid angular input/],
  ['zero quaternion', c => { c.q = new Q(0, 0, 0, 0); }, h, /invalid angular input/],
  ['finite input overflow', c => { c.angVel.set(1e308, 0, 0); }, h, /nonfinite angular setup/],
]) {
  const c = body();
  alter(c);
  const before = snapshot(c);
  assert.throws(() => integrateBody.call(c, dt), error, label);
  assert.deepEqual(snapshot(c), before, label + ': write before rejection');
}

// Scalar old equations; reuse only the pre-existing, unchanged vector/quaternion API.
function legacy(c) {
  const p = snapshot(c), q = c.q, w = q.irotate(c.angVel, new V3()), tb = q.irotate(c.torque, new V3());
  const [Ix,Iy,Iz] = p.I;
  const [x,y,z] = p.up;
  const gUp = -G * y;
  // Keep the old force += (sum) grouping.
  const F = new V3(
    p.force[0] + (c.mTot * (0 - gUp * x) + c.mSpr * gUp * x),
    p.force[1] + (c.mTot * (-G - gUp * y) + c.mSpr * gUp * y),
    p.force[2] + (c.mTot * (0 - gUp * z) + c.mSpr * gUp * z)
  );
  const fUp = F.dot(c.up);
  const acc = limbs(F).map((f, i) => (f - fUp * p.up[i]) / c.mTot + fUp * p.up[i] / c.mSpr);
  const vel = p.vel.map((v, i) => v + acc[i] * h);
  const Lx=Ix*w.x, Ly=Iy*w.y, Lz=Iz*w.z;
  const gyro=[w.y*Lz-w.z*Ly,w.z*Lx-w.x*Lz,w.x*Ly-w.y*Lx];
  const omega = q.rotate(new V3(...limbs(w).map((v,i)=>v+(limbs(tb)[i]-gyro[i])/p.I[i]*h)), new V3());
  return { ...p, force:limbs(F), pos:p.pos.map((v,i)=>v+vel[i]*h), vel, prevVel:p.vel,
    acc:[acc[0],acc[1]+G,acc[2]], q:quat(new Q().copy(q).integrate(omega,h)), angVel:limbs(omega) };
}
const moduleURL = new URL('../src/sim/physics/rigidbody.js', import.meta.url);
const source = await readFile(moduleURL, 'utf8');
function once(text, needle, replacement) {
  assert.equal(text.split(needle).length, 2, 'expected exactly one test seam: ' + needle);
  return text.replace(needle, replacement);
}
const faultKey = Symbol.for('test/r5-gyro late half');
assert(!Object.hasOwn(globalThis,faultKey), 'fault hook collision');
const seam = 'const solve=(q,w,h)=>{';
const scratch = "'./scratch.js'";
const absoluteScratch = JSON.stringify(new URL('./scratch.js', moduleURL).href);
const isolated = once(once(source, scratch, absoluteScratch), seam,
  seam + "\nif (globalThis[Symbol.for('test/r5-gyro late half')](q,w,h,this)) return null;");
const faulted = await import('data:text/javascript;base64,' + Buffer.from(isolated).toString('base64'));
const c = body();
c.q = new Q();
const orig = snapshot(c), expect = legacy(c), attempts = [];
try {
  globalThis[faultKey] = (q, w, dt, live) => {
    assert.deepEqual(snapshot(live), orig, 'no state commits during angular trial');
    attempts.push({ q:quat(q), w:limbs(w), dt });
    return attempts.length !== 2;
  };
  assert.equal(faulted.integrateBody.call(c,h),3,'late-half fallback route');
  assert.deepEqual(attempts.map(a=>a.dt),[h,h/2,h/2]);
  assert.deepEqual(attempts[0].q,orig.q); assert.deepEqual(attempts[0].w,orig.angVel);
  assert.deepEqual(attempts[1],{q:orig.q,w:orig.angVel,dt:h/2});
  assert(vectorDiff(attempts[2].q,orig.q)>0 && vectorDiff(attempts[2].w,orig.angVel)>0,'real first half advanced privately');
  assert.deepEqual(snapshot(c),expect,'single old step from original state, bit exact');
  assertFinite(snapshot(c));
} finally {
  delete globalThis[faultKey];
}
console.log('R5 gyro: full held-torque step, prewrite rejection, late-half rollback PASS');
