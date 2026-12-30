import { filterInput } from './filter.js';
import { applySteering } from '../assist/steering.js';
import { createControllerGyro } from './controller-gyro.js';

// Common state for live controls and headless driving. Advance once per physics tick.
export class DrivingInput {
  constructor() {
    this.controllerGyro = createControllerGyro();
    this.device = 'keyboard';
    this.raw = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };
    this.f = { steer: 0, throttle: 0, brake: 0 };
    this.settings = { steerAssist: true, tilt: false };
  }
  // Save only the simulation state. Live keys and device ownership stay current.
  snapshotDriving() {
    return { filtered: { ...this.f }, cmd: this._steerCmd, rack: this._reactionRack ? structuredClone(this._reactionRack) : null };
  }
  resetDriving(car, state) {
    Object.assign(this.f, state?.filtered ?? { steer: 0, throttle: 0, brake: 0 });
    this._steerCar = car;
    this._steerEpoch = car.controlEpoch;
    this._steerCmd = state?.cmd ?? 0;
    this._reactionRack = state?.rack ? structuredClone(state.rack) : null;
    Object.assign(car.input, {
      steer: this._steerCmd / car.spec.maxSteer, steerIntent: this.f.steer,
      throttle: this.f.throttle, brake: this.f.brake, handbrake: 0, clutch: 0,
    });
  }
  apply(car, dt) {
    filterInput.call(this, car, dt);
    const gyro = this.device === 'gamepad' && !this.menuOpen && !this.capture && !this.settings.wheelMode
      && this.controllerGyro.status() === 'ready' && this.controllerGyro.ownsPad(this.pads())
      ? this.controllerGyro.sample(this.raw.steer,this.settings.nsGyroWheelRatio,car.spec) : null;
    applySteering.call(this, car, dt, gyro);
  }
}
