import { DrivingInput } from '../../input/driving.js';
import { DRIVING_DEFAULTS, applyDrivingStyle, configureDriving } from '../control/driving-style.js';

const BLINK = .7;

export class Driver {
  constructor(car, controls = new DrivingInput()) {
    this.car = car;
    this.controls = controls;
    controls.settings = { ...DRIVING_DEFAULTS, ...controls.settings };
    applyDrivingStyle(controls.settings);
    configureDriving(car, controls.settings);
    this.reset();
  }
  reset(driving) {
    this.wheel = this.foot = this.side = this.beat = 0;
    this.steeringActive = this.hazard = this.turned = this.lampOn = this.horn = false;
    this.controls.resetDriving(this.car, driving);
  }
  snapshot() {
    const { wheel, steeringActive, foot, side, hazard, turned, beat, lampOn, controls } = this;
    return { wheel, steeringActive, foot, side, hazard, turned, beat, lampOn, driving: controls.snapshotDriving() };
  }
  restore({ driving, ...state }) {
    this.reset(driving);
    Object.assign(this, state);
  }
  step(dt, raw, how) {
    const c = this.controls, car = this.car;
    // Live input has already been polled. Simulations can supply a raw frame.
    if (how?.device) c.device = how.device;
    if (raw !== c.raw) Object.assign(c.raw, raw);
    c.apply(car, dt);
    this.wheel = car.input.steer * car.spec.maxSteer;
    this.steeringActive = !!(c.settings.wheelMode || c.raw.steer || c.steeringDebug.mode === 'gyro');
    this.foot = car.auto && car.gear < 0 ? car.input.throttle : car.input.brake;
    // ---- lamps ----
    const s = this.side; if (s) { if (this.wheel * s > .12) this.turned = true; else if (this.turned && this.wheel * s < .035) this.signal(0); }
    if (s || this.hazard) { this.beat = (this.beat + dt) % BLINK; this.lampOn = this.beat < BLINK * .52; } else { this.beat = 0; this.lampOn = false; }
  }
  // 1 left, -1 right, 0 off. Asking for the same side again cancels it.
  signal(side) { this.side = side && side === this.side ? 0 : side; this.turned = false; if (!this.hazard) this.beat = 0; }
  get left() { return this.lampOn && (this.hazard || this.side > 0) ? 1 : 0; }
  get right() { return this.lampOn && (this.hazard || this.side < 0) ? 1 : 0; }
}
