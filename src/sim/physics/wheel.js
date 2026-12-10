import { V3 } from '../dmath.js';

export class Wheel {
  constructor(i, spec) {
    this.i = i;
    this.front = i < 2;
    this.left = i % 2 === 0;
    const track = this.front ? spec.trackF : spec.trackR;
    const a = spec.wheelbase * (1 - spec.frontWeight);
    const b = spec.wheelbase * spec.frontWeight;
    this.hp = new V3(this.left ? track / 2 : -track / 2, spec.hardpointY, this.front ? a : -b);
    this.mu = spec.unsprung[i];
    this.inertia = spec.wheelInertia[i];
    this.k = spec.springK[i];
    this.cb = spec.bumpC[i];
    this.cr = spec.reboundC[i];
    this.R = spec.wheelRadius;
    // state
    this.s = 0; this.sv = 0; // suspension length & rate along body-down
    this.omega = 0; this.angle = 0;
    this.u = 0; this.v = 0; // tire transient deflections
    this.steer = 0;
    this.prevHv = new V3(); this.aH = new V3();
    // outputs
    this.Fz = 0; this.fx = 0; this.fy = 0; this.kappa = 0; this.alpha = 0; this.util = 0;
    this.contact = false; this.surf = 0; this.slipVel = 0;
    this.cp = new V3(); this.n = new V3(0, 1, 0); this.wc = new V3();
    this.fwd = new V3(); this.lat = new V3();
    this.compression = 0; this.driveT = 0; this.brakeT = 0; this.absP = 1;
    this.hint = { i: -1 };
    this.camber = 0;
  }
}
