import { sqrt, abs, min, max, clamp, atan } from '../dmath.js';

export function engineBraking(dt, Te) {
    const sp = this.spec, W = this.wheels;
    // engine-braking control (slipper clutch / EBC): if the driven wheels are dragged past their braking-slip
    // budget on lift-off or a downshift, ease the engine braking instead of letting the rear step out
    this._eb = 0;
    const sportB = this.tcSport && abs(atan(this.vLocal.x / max(3, this.vLocal.z))) < 0.5;
    if (this.tc && !this.tcLegacy && this.gear > 0 && this.vLocal.z > 4 && !sportB) {
      let exN = -1;
      for (const w of W) {
        if (!w.driven || !w.contact) continue;
        const tm = w.front ? this.tireF : this.tireR;
        const latUse = min(1, abs(w.v / sp.relaxLat) / tm.aPeak);
        const kTn = tm.kPeak * 0.55 * sqrt(max(0.04, 1 - latUse * latUse));
        exN = max(exN, (-w.kappa - kTn) / tm.kPeak);
      }
      this._ebI = clamp((this._ebI || 0) + exN * dt * 25, 0, 0.9);
      this._eb = clamp(exN * 2 + this._ebI, 0, 0.9);
      if (Te < 0) Te *= 1 - this._eb;
    }
    this.engineT = Te;
    return Te;
}
