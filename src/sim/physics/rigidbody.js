import { G, tmpA, tmpB } from './scratch.js';

export function integrateBody(dt) {
    // --- integrate body (anisotropic mass: sprung along up, total in-plane) ---
    // gravity on sprung body (unsprung gravity handled in wheel DOF, its in-plane part here)
    const gUp = -G * this.up.y; // g · up
    // in-plane gravity on total mass, along-up gravity on sprung mass
    this.force.x += this.mTot * (0 - gUp * this.up.x) + this.mSpr * gUp * this.up.x;
    this.force.y += this.mTot * (-G - gUp * this.up.y) + this.mSpr * gUp * this.up.y;
    this.force.z += this.mTot * (0 - gUp * this.up.z) + this.mSpr * gUp * this.up.z;
    const Fu = this.force.dot(this.up);
    const ax = (this.force.x - Fu * this.up.x) / this.mTot + Fu * this.up.x / this.mSpr;
    const ay = (this.force.y - Fu * this.up.y) / this.mTot + Fu * this.up.y / this.mSpr;
    const az = (this.force.z - Fu * this.up.z) / this.mTot + Fu * this.up.z / this.mSpr;
    this.prevVel.copy(this.vel);
    this.vel.x += ax * dt; this.vel.y += ay * dt; this.vel.z += az * dt;
    this.acc.set(ax, ay + G, az); // proper acceleration (for G meter)
    this.pos.addScaled(this.vel, dt);
    // angular: Euler's equations in body frame
    const tb = this.q.irotate(this.torque, tmpA);
    const wb = this.q.irotate(this.angVel, tmpB);
    const I = this.I;
    const Lx = I.x * wb.x, Ly = I.y * wb.y, Lz = I.z * wb.z;
    const cx = wb.y * Lz - wb.z * Ly, cy = wb.z * Lx - wb.x * Lz, cz = wb.x * Ly - wb.y * Lx;
    wb.x += (tb.x - cx) / I.x * dt;
    wb.y += (tb.y - cy) / I.y * dt;
    wb.z += (tb.z - cz) / I.z * dt;
    this.q.rotate(wb, this.angVel);
    this.q.integrate(this.angVel, dt);
}
