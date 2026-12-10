import { abs, clamp } from '../dmath.js';

export function distributeTorque(dt, Tin) {
    const sp = this.spec, W = this.wheels, DA = this.driveAxles;
    // centre differential (AWD): fixed split + limited-slip bias between axles
    if (DA.length === 2) {
      const [f, r] = DA;
      // viscous coupling: transfer grows with axle speed difference (tight corners barely couple,
      // wheelspin on one axle couples strongly); never more than what equalises speeds this step
      const Tb = ((f.om - r.om) / dt + (f.k * Tin - f.L) / f.I2 - (r.k * Tin - r.L) / r.I2) / (1 / f.I2 + 1 / r.I2);
      const visc = sp.center.preload + sp.center.visc * abs(f.om - r.om);
      const cb = clamp(Tb, -visc, visc);
      f.T = f.k * Tin - cb; r.T = r.k * Tin + cb;
      this.centerBias = cb;
    } else DA[0].T = Tin;
    for (const w of W) w.driveT = 0;
    // axle differentials (clutch LSD): implicit bias torque
    for (const a of DA) {
      const [L, R] = a.w;
      const ramp = a.T >= 0 ? a.lsd.powerRamp : a.lsd.coastRamp;
      const lockCap = a.lsd.preload + ramp * abs(a.T);
      const Iw = a.I2 * 0.5;
      const Tb = ((L.omega - R.omega) * Iw / dt + R._load - L._load) / 2;
      const bias = clamp(Tb, -lockCap, lockCap);
      L.driveT = a.T / 2 - bias;
      R.driveT = a.T / 2 + bias;
    }
}
