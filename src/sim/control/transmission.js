import { abs, min, max, sqrt } from '../dmath.js';

// Ignore partial pedal holds from the previous transmission mode.
export function setAutomaticTransmission(car, enabled) {
    if (car.auto !== enabled) car._revTimer = 0;
    car.auto = enabled;
}

export function autoGearbox(dt) {
    this._atCool = max(0, (this._atCool || 0) - dt);
    if (!this.auto || this.shiftTimer > 0) return;
    const inp = this.input;
    const rw = this.inputShaft();
    const vfw = this.vLocal.z;
    const vl = this.vLocal.x;
    const nearStop = sqrt(vfw*vfw + vl*vl) < 0.6 && this.speed < 0.6;
    if (!nearStop) this._revTimer = 0;
    if (this.gear >= 1) {
      // decide on the engine speed the wheels impose in each gear (engine rpm lags right after a shift while the
      // clutch re-engages, which made the box cascade through every gear), plus a minimum interval between shifts
      const toRpm = (g) => rw * this.gearRatio(g) * 30 / Math.PI;
      const rpmW = toRpm(this.gear), red = this.spec.redline;
      // sliding / wheelspin: the driven wheels no longer tell the road speed. A drift is held in its gear (the
      // revs are supposed to rise with the spinning tyres); shifts are judged on the speed over the ground and only
      // happen when the engine would really run out of revs (stuck on the limiter) or bog down
      const beta = vfw > 3 ? abs(Math.atan2(this.vLocal.x, vfw)) : 0;
      let spin = 0; for (const w of this.wheels) if (w.driven) spin = max(spin, w.kappa || 0);
      const vG = max(1, this.speed), toRpmG = (g) => vG / this.spec.wheelRadius * this.gearRatio(g) * 30 / Math.PI;
      if (beta > 0.1 || spin > 0.18) this._slideHold = 0.6; else this._slideHold = max(0, (this._slideHold || 0) - dt);
      if (this._slideHold > 0) {
        this._limT = this.limiterCut || this.rpm > red ? (this._limT || 0) + dt : 0;
        if (this._atCool === 0 && this.gear < this.spec.gears.length && inp.throttle > 0.3 && this._limT > 1.5 && toRpmG(this.gear + 1) > 5000) { this.shift(1); this._atCool = 0.8; this._limT = 0; return; }
        // down a gear when the slide has bled the speed off (keep the engine in its power band for the exit), or on
        // the brakes into the corner as usual - judged on ground speed, never on the spinning wheels
        const keepLow = inp.brake > 0.1 ? red - 900 : red - 1500;
        if (this._atCool === 0 && this.gear > 1 && (this.gear > 2 || this.speed < 6) && toRpmG(this.gear) < (inp.brake > 0.1 ? 4600 : 3000) && toRpmG(this.gear - 1) < keepLow) { this.shift(-1); this._atCool = 0.5; return; }   // never into 1st mid-slide
        return;
      }
      // shift point follows the pedal: flat out it holds to the redline, on part throttle it changes up early like a
      // road-car automatic (cruising at 80 km/h in 1st at 6800 rpm was not an automatic, it was a stuck gear)
      const idle = this.spec.idleRpm, thrF = min(1, this._thrAT = (this._thrAT ?? inp.throttle) + (inp.throttle - (this._thrAT ?? inp.throttle)) * min(1, dt * 3));
      const upAt = thrF > 0.85 ? red - 150 : idle + (red - 150 - idle) * (0.42 + 0.58 * Math.pow(thrF / 0.85, 1.3));
      if (this._atCool === 0 && this.gear < this.spec.gears.length && (inp.throttle > 0.05 || rpmW > red - 400)
        && (rpmW > upAt || (this.rpm > red - 60 && rpmW > red - 1800))) { this.shift(1); this._atCool = 0.45; return; }
      if (this.gear > 1 && this._atCool === 0) {
        if (inp.brake > 0.05) {
          // braking: down a gear as soon as the lower one has room below the redline
          if (toRpm(this.gear - 1) < red - 900) { this.shift(-1); this._atCool = 0.3; return; }
        } else {
          // kickdown / lugging: down when the revs fall well under this pedal's shift point and the lower gear has room
          const lowerRpm = toRpm(this.gear - 1);
          if (rpmW < max(idle * 1.6, upAt * 0.6) && lowerRpm < upAt * 0.95) { this.shift(-1); this._atCool = 0.6; return; }
        }
      }
      // reverse request
      if (nearStop && inp.brake > 0.5 && inp.throttle < 0.05 && !this.noReverse) {
        this._revTimer = (this._revTimer || 0) + dt;
        if (this._revTimer > 0.45) { this.gear = -1; this._revTimer = 0; }
      } else this._revTimer = 0;
    } else if (this.gear === -1) {
      if (nearStop && inp.throttle > 0.5 && inp.brake < 0.05) {
        this._revTimer = (this._revTimer || 0) + dt;
        if (this._revTimer > 0.2) { this.gear = 1; this._revTimer = 0; }
      } else this._revTimer = 0;
    } else this.gear = 1;
}
