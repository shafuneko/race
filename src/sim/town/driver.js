import { rackAligningMoment, stepRack } from '../../assist/drift-rack.js';

// Hands and feet of the person at the wheel: keys, sticks or pedals in, a road car's controls out.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
export const LEVERS = ['P', 'R', 'N', 'D'];
const BLINK = .7;          // one flash, 86 a minute

export class Driver {
  constructor(car) { this.car = car; this.reset(); }
  reset() { this.wheel = this.wheelRate = this.direction = 0; this.steeringActive = false; this.held = 0; this.gas = 0; this.foot = 0; this.footT = 0; this.side = 0; this.hazard = false; this.turned = false; this.beat = 0; this.lampOn = false; this.horn = false; this.easyT = 0; this.car.input.steer = this.car.input.throttle = this.car.input.brake = 0; }

  // Angles and rates at the road wheels, positive left. Only a physical
  // wheel or a finger on the rim commands a position.
  steer(dt, input, device, wheelTurn, touchAngle, sens, v) {
    const car = this.car, { maxSteer: limit, steerRatio } = car.spec;
    const dir = Math.sign(input);
    this.steeringActive = !!(wheelTurn || dir || touchAngle != null);
    this.held = dir && dir === this.direction ? this.held + dt : 0;
    this.direction = dir;
    if (wheelTurn || touchAngle != null) {
      const full = wheelTurn * Math.PI / 360 / steerRatio;
      const target = touchAngle != null ? touchAngle / steerRatio :
        input * full + Math.max(0, limit - full) * input ** 3;
      const a = clamp(target, -limit, limit);
      this.wheelRate = clamp((a - this.wheel) / dt, -1.3, 1.3);
      this.wheel = a;
    } else if (dir) {
      // Sustained effort builds angular velocity. Ease the gain at speed
      // without limiting the angle available in a tight turn.
      const effort = device === 'keyboard' ? .23 + .77 * smooth(this.held / .65) : Math.abs(input);
      const gain = sens / (1 + (v / 8) ** 2);
      const damping = dir * this.wheelRate < 0 ? 19 : 3;
      const rate = (this.wheelRate + dt * dir * effort * 4.8 * gain) / (1 + dt * damping);
      this.wheelRate = clamp(rate, -1, 1);
      this.wheel = clamp(this.wheel + dt * this.wheelRate, -limit, limit);
      if (Math.abs(this.wheel) >= limit) this.wheelRate = 0;
    } else {
      // Blend low-speed rolling resistance into the race rack's aligning
      // moment. At a standstill the contact patches hold the steering.
      const load = clamp((car.wheels[0].Fz + car.wheels[1].Fz) / 4500, 0, 1);
      const rolling = smooth(v / 1.6) * (1 - smooth((car.vLocal.z - 2) / 5));
      const moment = rackAligningMoment(car) - this.wheel * rolling * load * (car.vLocal.z < 0 ? 110 : 480);
      const rack = stepRack(this.wheel, this.wheelRate, moment, 145, limit, dt);
      this.wheel = rack.angle;
      this.wheelRate = rack.speed;
    }
  }

  step(dt, raw, { device = 'keyboard', wheelTurn = 0, touchAngle = null, sens = 1, easy = true } = {}) {
    const car = this.car, inp = car.input, v = Math.abs(car.vLocal.z), max = car.spec.maxSteer;
    this.steer(dt, raw.steer, device, wheelTurn, touchAngle, sens, v);
    inp.steer = clamp(this.wheel / max, -1, 1);
    // ---- pedals ----
    if (device === 'keyboard') {
      this.gas += raw.throttle ? (this.gas < .16 ? 2.5 : this.gas < .5 ? .5 : .8) * dt : -5 * dt; this.gas = clamp(this.gas, 0, 1);
      // A key held down brakes firmly, and after about a second as hard as the car can. Near walking pace it eases off for a smooth stop.
      this.footT = raw.brake ? this.footT + dt : 0; const to = !raw.brake ? 0 : this.footT > 1.25 && v > 7 ? 1 : v < 1.2 && v > .06 ? .2 : .4; this.foot += clamp(to - this.foot, (raw.brake ? -1.2 : -4.5) * dt, (this.foot < .18 ? 4 : to > .5 ? 1.7 : .55) * dt); this.foot = clamp(this.foot, 0, 1);
    } else { this.gas = raw.throttle; this.foot = raw.brake; }
    inp.throttle = this.gas ** .8; inp.brake = this.foot; inp.handbrake = raw.handbrake ? 1 : 0; inp.clutch = raw.clutch || 0;
    // Stepping on the accelerator in P or N selects D, unless the lever is worked by hand.
    if (easy && !car.manual && (car.lever === 'P' || car.lever === 'N') && raw.throttle > .2) { if ((this.easyT += dt) > .12) { car.select('D'); this.easyT = 0; } } else this.easyT = 0;
    // ---- lamps ----
    const s = this.side; if (s) { if (this.wheel * s > .12) this.turned = true; else if (this.turned && this.wheel * s < .035) this.signal(0); }
    if (s || this.hazard) { this.beat = (this.beat + dt) % BLINK; this.lampOn = this.beat < BLINK * .52; } else { this.beat = 0; this.lampOn = false; }
  }
  // 1 left, -1 right, 0 off. Asking for the same side again cancels it.
  signal(side) { this.side = side && side === this.side ? 0 : side; this.turned = false; if (!this.hazard) this.beat = 0; }
  // Moves the lever one place towards D (+1) or P (-1). False if the shift lock refuses.
  lever(step) { const c = this.car, i = LEVERS.indexOf(c.lever), j = clamp(i + step, 0, 3); if (j === i) return true; if (c.lever === 'P' && this.foot < .05) return false; return c.select(LEVERS[j]); }
  get left() { return this.lampOn && (this.hazard || this.side > 0) ? 1 : 0; }
  get right() { return this.lampOn && (this.hazard || this.side < 0) ? 1 : 0; }
}
