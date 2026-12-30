// Input: keyboard / gamepad / wheel / touch (+tilt). Produces raw driver intent from user-editable bindings;
// filtering + steering assist are applied per physics step in `Controls.apply()`.
import { defaultBindings, migratePadBindings } from '../input/bindings.js';
import { bindDevices, requestTilt, pads, padVal, pollDevices } from '../input/devices.js';
import { DrivingInput } from '../input/driving.js';
export { ACTIONS, defaultBindings, keyLabel, padLabel } from '../input/bindings.js';
export { ASSIST } from '../assist/steering.js';

export class Controls extends DrivingInput {
  constructor(signal) {
    super();
    this.signal = signal;
    signal?.addEventListener('abort', () => { void this.controllerGyro.close(); }, { once: true });
    this.keys = new Set();
    this.actions = [];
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
  take() { const a = this.actions; this.actions = []; return a; }
}
