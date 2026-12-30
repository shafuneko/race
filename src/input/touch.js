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

// Shared by the race and town overlays. Each pedal owns its active fingers.
export function bindTouchDriving(controls, scoped, { zone, track, knob, throttle, brake }) {
  const T = controls.touch;
  let sid = null, x0 = 0;
  const update = () => {
    T.active = sid !== null || T.throttle > 0 || T.brake > 0;
    if (T.active) controls.device = 'touch';
  };
  const setK = (dx) => {
    const h = Math.max(1, track.getBoundingClientRect().width / 2 - 34);
    const c = Math.max(-h, Math.min(h, dx));
    knob.style.transform = `translateX(${c}px)`; T.steer = -c / h;
  };
  const center = () => { sid = null; T.steer = 0; knob.style.transform = ''; knob.classList.remove('drag'); update(); };
  scoped(zone, 'touchstart', (e) => {
    e.preventDefault();
    // An extra finger must not take over or recenter the active steering drag.
    if (sid !== null || !e.changedTouches.length) return;
    const t = e.changedTouches[0];
    sid = t.identifier; x0 = t.clientX; knob.classList.add('drag'); setK(0); update();
  }, { passive: false });
  scoped(zone, 'touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === sid) setK(t.clientX - x0); e.preventDefault(); }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === sid) center(); };
  scoped(zone, 'touchend', end); scoped(zone, 'touchcancel', end);
  // Track each pedal's own fingers: their hit margins overlap, but a release
  // is only delivered to the element where that finger started.
  const pedal = (el, key) => {
    const fingers = new Map();
    const apply = () => {
      T[key] = Math.max(0, ...fingers.values());
      el.style.setProperty('--v', T[key]);
      update();
    };
    const set = (e) => {
      const r = el.getBoundingClientRect();
      for (const t of e.changedTouches) {
        if (e.type === 'touchend' || e.type === 'touchcancel') { fingers.delete(t.identifier); continue; }
        if (e.type !== 'touchstart' && !fingers.has(t.identifier)) continue;
        const inside = r.height > 0 && t.clientX >= r.left - 24 && t.clientX <= r.right + 24 && t.clientY >= r.top - 40 && t.clientY <= r.bottom + 24;
        fingers.set(t.identifier, inside ? Math.min(1, Math.max(0.3, 1.1 - (t.clientY - r.top) / r.height)) : 0);
      }
      apply();
      if (e.cancelable) e.preventDefault();
    };
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) scoped(el, ev, set, { passive: false });
    return () => { fingers.clear(); apply(); };
  };
  const liftThrottle = pedal(throttle, 'throttle'), liftBrake = pedal(brake, 'brake');
  return () => { center(); liftThrottle(); liftBrake(); };
}
