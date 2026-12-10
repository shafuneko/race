import { clamp, smoothstep, abs, sign } from '../sim/dmath.js';

export function filterInput(car, dt) {
    const r = this.raw, f = this.f, S = this.settings;
    const digital = this.device === 'keyboard';
    const v = car.vLocal.z;
    if (digital) {
      // keyboard rack: quick first 35 % so taps land at once, then a steady sweep; faster back to centre
      const k = S.keySteerSpeed ?? 1;
      const base = (3.8 - 1.0 * smoothstep(10, 50, abs(v))) * k;
      const rate = r.steer === 0 ? 7 * k : (sign(r.steer) !== sign(f.steer) && f.steer !== 0 ? 10 * k : abs(f.steer) < 0.35 ? base * 2.4 : base);
      f.steer += clamp(r.steer - f.steer, -rate * dt, rate * dt);
      f.throttle += clamp(r.throttle - f.throttle, -10 * dt, 5 * dt);
      f.brake += clamp(r.brake - f.brake, -10 * dt, 4.5 * dt);
    } else {
      const rate = this.device === 'touch' ? 6 : S.wheelMode ? 80 : 16;
      f.steer += clamp(r.steer - f.steer, -rate * dt, rate * dt);
      f.throttle = r.throttle; f.brake = r.brake;
    }
    const inp = car.input;
    inp.throttle = f.throttle; inp.brake = f.brake; inp.handbrake = r.handbrake; inp.clutch = r.clutch;
}
