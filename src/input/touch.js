import { clamp } from '../sim/dmath.js';

export function bindTilt() {
    addEventListener('deviceorientation', (e) => {
      if (e.gamma == null) return;
      const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let tilt;
      if (ang === 90) tilt = e.beta; else if (ang === -90 || ang === 270) tilt = -e.beta; else tilt = e.gamma;
      this.tiltVal = clamp(-tilt / 28, -1, 1);
    }, { signal: this.signal });
}

export async function requestTilt() {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      try { return (await DeviceOrientationEvent.requestPermission()) === 'granted'; } catch { return false; }
    }
    return true;
}

export function readTouch(state, S) {
    let { steer, thr, brk, hb, clutch, analog, look } = state;
    if (this.touch.active) {
      this.device = 'touch';
      steer = S.tilt ? (this.tiltVal || 0) : this.touch.steer;
      thr = this.touch.throttle; brk = this.touch.brake; hb = this.touch.handbrake;
      analog = true;
    }
    return { steer, thr, brk, hb, clutch, analog, look };
}
