import { abs, clamp, sign, atan, sin, cos } from '../dmath.js';

export function updateSteering() {
    const sp = this.spec, inp = this.input;
    // --- steering geometry (Ackermann) ---
    const steerIn = clamp(inp.steer, -1, 1) * sp.maxSteer;
    const L = sp.wheelbase;
    let dl = steerIn, dr = steerIn;
    if (abs(steerIn) > 1e-4) {
      const Rt = L / (sin(steerIn) / cos(steerIn));
      const half = sp.trackF / 2;
      const inner = atan(L / (abs(Rt) - half)) * sign(steerIn);
      const outer = atan(L / (abs(Rt) + half)) * sign(steerIn);
      const ia = steerIn + (inner - steerIn) * sp.ackermann;
      const oa = steerIn + (outer - steerIn) * sp.ackermann;
      if (steerIn > 0) { dl = ia; dr = oa; } else { dl = oa; dr = ia; }
    }
    const W = this.wheels;
    // steering compliance: the front lateral force twists the rack/bushes and backs the wheels off a little
    // (real cars: ~1°/g) - the main source of a road car's understeer gradient and of the limit "going light"
    if (sp.steerComp) {
      const fyF = (W[0].fy || 0) + (W[1].fy || 0), wF = this.mTot * 9.81 * sp.frontWeight;
      const corr = clamp(sp.steerComp * fyF / wF, -0.04, 0.04);
      dl -= corr; dr -= corr;
    }
    // static toe + bump steer (toe-in positive): left wheel toe-in points right (negative steer)
    const bs = sp.bumpSteer || [0, 0];
    const toeIn = (w) => sp.toe[w.front ? 0 : 1] + bs[w.front ? 0 : 1] * w.compression;
    W[0].steer = dl - toeIn(W[0]); W[1].steer = dr + toeIn(W[1]);
    W[2].steer = -toeIn(W[2]); W[3].steer = toeIn(W[3]);

}
