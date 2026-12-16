// Input: keyboard / gamepad / wheel / touch (+tilt). Produces raw driver intent from user-editable bindings;
// filtering + steering assist are applied per physics step in `Controls.apply()`.
import { defaultBindings, migratePadBindings } from '../input/bindings.js';
import { bindDevices, requestTilt, pads, padVal, pollDevices } from '../input/devices.js';
import { createControllerGyro } from '../input/controller-gyro.js';
import { filterInput } from '../input/filter.js';
import { applySteering } from '../assist/steering.js';
export { ACTIONS, defaultBindings, keyLabel, padLabel } from '../input/bindings.js';
export { ASSIST } from '../assist/steering.js';

export class Controls {
  constructor(signal, { gateDriftRack = false } = {}) {
    this.signal = signal;
    this.gateDriftRack = gateDriftRack;
    this.controllerGyro = createControllerGyro();
    signal?.addEventListener('abort', () => { void this.controllerGyro.close(); }, { once: true });
    this.keys = new Set();
    this.device = 'keyboard'; // last used: keyboard | gamepad | touch
    this.raw = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };
    this.f = { steer: 0, throttle: 0, brake: 0 };
    this.actions = [];
    this.settings = { steerAssist: true, tilt: false };
    this.touch = { steer: 0, throttle: 0, brake: 0, active: false, handbrake: 0 };
    this._padPrev = [];
    this.capture = null; // binding capture: { kind: 'key'|'pad'|'any', action, done(cb) }
    this.betaS = 0;
    if (typeof addEventListener !== 'undefined') this._bind();
  }
  get B() { return migratePadBindings(this.settings.bindings ||= defaultBindings()); }

  _bind() { return bindDevices.call(this); }
  async requestTilt() { return requestTilt.call(this); }
  pads() { return pads.call(this); }
  _padVal(p, b) { return padVal.call(this, p, b); }
  poll() { return pollDevices.call(this); }
  apply(car, dt) {
    filterInput.call(this, car, dt);
    const gyro = this.device === 'gamepad' && !this.menuOpen && !this.capture && !this.settings.wheelMode
      && this.controllerGyro.status() === 'ready' && this.controllerGyro.ownsPad(this.pads())
      ? this.controllerGyro.sample(this.raw.steer,this.settings.nsGyroWheelRatio,car.spec) : null;
    applySteering.call(this, car, dt, gyro);
  }

  take() { const a = this.actions; this.actions = []; return a; }
}
