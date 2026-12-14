// Device precedence intentionally unchanged: keyboard -> gamepad -> touch.
import { bindKeyboard, readKeyboard } from './keyboard.js';
import { readGamepads } from './gamepad.js';
import { bindTilt, readTouch } from './touch.js';
export { pads, padVal } from './gamepad.js';
export { requestTilt } from './touch.js';

export function bindDevices() {
    bindKeyboard.call(this);
    bindTilt.call(this);
}

export function pollDevices() {
    const k = this.keys, r = this.raw, S = this.settings, B = this.B;
    const keyboard = readKeyboard(k, B);
    const gamepad = readGamepads.call(this, keyboard, S, B);
    const { steer, thr, brk, hb, clutch, analog, look } = readTouch.call(this, gamepad, S);
    this.lookHeld = look;
    this.viewStick = this.touch.active ? null : gamepad.viewStick;
    r.steer = steer; r.throttle = thr; r.brake = brk; r.handbrake = hb; r.clutch = clutch; r.analog = analog;
}
