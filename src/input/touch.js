import { clamp } from '../sim/dmath.js';

export function bindTilt() {
    const clearTilt = () => { this.tiltVal = undefined; };
    const options = { signal: this.signal };
    addEventListener('blur', clearTilt, options);
    addEventListener('orientationchange', clearTilt, options);
    globalThis.screen?.orientation?.addEventListener?.('change', clearTilt, options);
    globalThis.document?.addEventListener('visibilitychange', () => {
      if (document.hidden) clearTilt();
    }, options);
    addEventListener('deviceorientation', (e) => {
      if (globalThis.document?.hidden || e.gamma == null) return;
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
    // A held key must resume after touchend even without another keydown.
    if (!this.touch.active && this.device === 'touch' && this.keys.size) this.device = 'keyboard';
    const tilt = S.tilt && Number.isFinite(this.tiltVal);
    if (this.touch.active || (tilt && this.device === 'touch')) {
      this.device = 'touch';
      steer = tilt ? this.tiltVal : this.touch.steer;
      thr = this.touch.throttle; brk = this.touch.brake; hb = this.touch.handbrake;
      analog = true;
    }
    return { steer, thr, brk, hb, clutch, analog, look };
}
