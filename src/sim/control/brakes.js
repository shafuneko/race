import { r5AbsPressure } from './r5-abs.js';
import { sqrt, abs, min, max, clamp, sign, atan } from '../dmath.js';

export function updateBrakes(dt, throttle, brake, rollT) {
    const sp = this.spec, W = this.wheels;
    // brake torques
    const bT = brake * sp.brakeMaxTorque;
    const hb = this.input.handbrake * sp.handbrakeTorque;
    {
      const vz = this.vLocal.z, beta = vz > 3 ? atan(this.vLocal.x / vz) : 0, yr = this._angVelLocalY();
      this._overB = this.abs && brake > 0.05 && beta * yr < 0 ? (this.tcSport ? clamp((abs(beta) - 0.45) / 0.12, 0, 1) : clamp((abs(beta) - 0.035) / 0.08, 0, 1)) : 0;
    }
    // brake-based TC (electronic LSD): brake a driven wheel that spins well past its partner, which sends the
    // torque across the diff to the loaded outer wheel instead of cutting the engine mid-corner
    const btc = this.tc && !this.tcLegacy && this.gear > 0 && throttle > 0.05 && brake < 0.05 && this.speed > 2;
    for (const a of this.driveAxles) {
      const tm = a.w[0].front ? this.tireF : this.tireR;
      for (let k = 0; k < 2; k++) {
        const w = a.w[k], o = a.w[1 - k];
        let e = -1;
        if (btc && w.contact) e = min((w.kappa - (w._kT || tm.kPeak)) / tm.kPeak, (w.kappa - o.kappa) / tm.kPeak - 0.25);
        w.tcI = e > 0 ? min(1, (w.tcI || 0) + e * dt * 25) : max(0, (w.tcI || 0) - dt * 6);
        w.tcB = btc ? clamp(e * 1.5 + w.tcI, 0, 1) * min(sp.brakeMaxTorque * 0.25, 150 + max(0, a.T || 0) * 0.6) : 0;
      }
    }
    for (const w of W) {
      let t = bT * (w.front ? sp.brakeBias : 1 - sp.brakeBias) * 0.5;
      // ABS: per-wheel slip control against a combined-slip budget (braking slip allowed = what the tyre isn't
      // using sideways), smooth pressure modulation; rear runs a tighter target and backs off further if the
      // car starts to oversteer on the brakes (keeps trail-braking stable)
      if (this.previewTire === 'r5' && this.r5Abs === true) {
        const tm = w.front ? this.tireF : this.tireR;
        w.absP = this.abs && brake > 0.05 ? r5AbsPressure(w,tm,t,rollT(w),this.r5AbsConfig) : 1;
        w.absI = 0; w._kPrev = w._absDir = undefined;
      } else if (this.abs && brake > 0.05 && w.contact && abs(w.Vx) > 2) {
        const tm = w.front ? this.tireF : this.tireR;
        const latUse = min(1, abs(w.v / sp.relaxLat) / tm.aPeak);
        let kT = tm.kPeak * (w.front ? 0.95 : 0.8) * sqrt(max(0.06, 1 - latUse * latUse));
        if (!w.front && this._overB > 0) kT *= max(0.25, 1 - 0.75 * this._overB);
        // wheel-deceleration prediction (real ABS watches the wheel decelerate faster than the car can): a slip
        // that is running away is released before it passes the target, so a low-grip tyre never locks on the
        // first stab of the pedal
        const dir = sign(w.Vx), k = dir * w.kappa;
        const prev = w._absDir === dir ? (w._kPrev ?? k) : k;
        const dK = (k - prev) / dt; w._kPrev = k; w._absDir = dir;
        const e = (-k - kT) / tm.kPeak + max(0, -dK - 2) * 0.03;   // >0: too much braking slip
        w.absI = clamp((w.absI || 0) + e * dt * 30, 0, 0.85);
        w.absP = clamp(1 - (e * 1.6 + w.absI), 0.1, 1);
      } else { w.absP = 1; w.absI = max(0, (w.absI || 0) - dt * 8); w._kPrev = w._absDir = undefined; }
      w.brakeT = (t * w.absP + (w.front ? 0 : hb * 0.5) + (w.tcB || 0)) * w.brk.factor();
      w.brk.update(dt, w.brakeT * abs(w.omega), this.speed);
      // load torque on the wheel (tyre + rolling + brake as load)
      w._load = w.fx * w.Rl + rollT(w) + w.brakeT * sign(w.omega);
    }
}
