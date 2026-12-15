import { tmpA, tmpB, tmpD } from './scratch.js';

export function applyAero() {
    const sp = this.spec;
    // --- aero ---
    const v2 = this.vLocal.z * this.vLocal.z;
    const spd = this.speed;
    if (spd > 0.1) {
      // slipstream: in another car's wake the drag drops (and the wings see a little less clean air)
      const dr = this.draft || 0;
      const dragF = 0.5 * sp.rho * sp.CdA * spd * (1 - 0.32 * dr);
      this.force.addScaled(this.vel, -dragF);
      this.forceTrace?.record('aero','空気抵抗',null,this.pos,this.vel,-dragF);
      for (let ax = 0; ax < 2; ax++) {
        const lift = 0.5 * sp.rho * sp.ClA[ax] * v2 * (1 - 0.15 * dr);
        const p = tmpA.set(0, 0, ax === 0 ? sp.wheelbase * (1 - sp.frontWeight) : -sp.wheelbase * sp.frontWeight);
        this.q.rotate(p, tmpB).add(this.pos);
        this.applyForceAt(tmpD.copy(this.up).scale(lift), tmpB);
        this.forceTrace?.record('aero',ax===0?'前の空力':'後の空力',null,tmpB,tmpD);
      }
    }
}
