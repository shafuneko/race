// Tire model: Pacejka Magic Formula (pure slip) + combined slip via normalized-slip similarity,
// load sensitivity, camber thrust, transient slip via relaxation length (handled in car.js).
import { atan, sin, sqrt, abs, max, min } from './dmath.js';

// Magic formula y = D sin(C atan(Bx - E(Bx - atan(Bx))))
export function mf(x, B, C, D, E) {
  const bx = B * x;
  return D * sin(C * atan(bx - E * (bx - atan(bx))));
}

export class TireModel {
  constructor(p) {
    Object.assign(this, {
      // longitudinal
      Bx: 13.0, Cx: 1.62, Ex: 0.2,
      // lateral (slip angle in rad)
      By: 10.5, Cy: 1.38, Ey: -0.6,
      mu0: 1.08, // peak friction at nominal load
      Fz0: 3800, // nominal load N
      loadSens: 0.11, // mu drop per +100% load
      muX: 1, // longitudinal / lateral peak friction (street tyres brake harder than they corner)
      // slip at peak (computed)
      camberStiff: 1.2, // lateral force per rad camber per N load (small)
      rollingResist: 0.012,
    }, p);
    this.kPeak = this._findPeak(this.Bx, this.Cx, this.Ex, 0.5);
    this.aPeak = this._findPeak(this.By, this.Cy, this.Ey, 0.6);
  }
  _findPeak(B, C, E, maxX) {
    let best = 0, bx = 0;
    for (let i = 1; i <= 2000; i++) {
      const x = (i / 2000) * maxX;
      const y = mf(x, B, C, 1, E);
      if (y > best) { best = y; bx = x; }
    }
    return bx;
  }
  mu(Fz, surfMu) {
    const dfz = (Fz - this.Fz0) / this.Fz0;
    return this.mu0 * surfMu * max(0.5, 1 - this.loadSens * dfz);
  }
  // kappa: long slip, tanA: tan(slip angle) (sign: +tanA -> +Fy), gamma: camber (rad)
  // returns into out {fx, fy, util}
  // mx/my: longitudinal/lateral peak-friction multipliers (temperature, pressure, camber)
  // kScale: carcass stiffness multiplier (pressure) -> peak slip moves inversely
  forces(kappa, tanA, Fz, surfMu, gamma, out, mx = 1, my = 1, kScale = 1) {
    if (Fz <= 0) { out.fx = 0; out.fy = 0; out.util = 0; return out; }
    const mu = this.mu(Fz, surfMu);
    const D = mu * Fz;
    const kP = this.kPeak / kScale, aP = this.aPeak / kScale;
    const sx = kappa / kP;
    const sy = tanA / aP;
    const s = sqrt(sx * sx + sy * sy);
    if (s < 1e-9) { out.fx = 0; out.fy = this.camberStiff * 0.25 * gamma * Fz; out.util = 0; return out; }
    // Pure-slip curves evaluated at combined normalized slip
    const fx0 = mf(s * this.kPeak, this.Bx, this.Cx, D * mx * this.muX, this.Ex);
    const fy0 = mf(s * this.aPeak, this.By, this.Cy, D * my, this.Ey);
    // (3) magnitude from the normalized slip, direction from the actual slip (= sliding velocity) vector
    const r = sqrt(kappa * kappa + tanA * tanA);
    let fx = fx0 * (kappa / r);
    let fy = fy0 * (tanA / r);
    // camber thrust (saturates with lateral usage)
    const camber = this.camberStiff * 0.25 * gamma * Fz * max(0, 1 - 0.6 * s);
    fy += camber;
    out.fx = fx; out.fy = fy; out.util = min(s, 3);
    return out;
  }
}
