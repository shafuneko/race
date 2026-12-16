import { clamp, abs, sign } from '../sim/dmath.js';
import { cameraStick } from './camera-stick.js';
import { gamepadSlots } from './gamepad-access.js';

export function pads() { return Array.from(gamepadSlots()).filter((p) => p && p.connected); }

export function padVal(p, b) {
    if (!b) return 0;
    if (b.t === 'b') { const x = p.buttons[b.i]; return x ? (x.value || (x.pressed ? 1 : 0)) : 0; }
    const v = p.axes[b.i]; if (v == null) return 0;
    const rest = b.rest ?? -1, full = b.full ?? 1;
    return clamp((v - rest) / (full - rest || 1), 0, 1);
}

export function readGamepads(state, S, B) {
    let { steer, thr, brk, hb, clutch, analog, look } = state;
    let viewStick = null, viewMagnitude = 0;
    const dz = S.padDeadzone ?? 0.06, lin = S.padLinearity ?? 1.15, pedalDz = 0.04;
    const connected = this.pads();
    const ids = this._padIds ||= [];
    const previous = this._padPrev;
    for (const index of Object.keys(previous)) {
      if (!connected.some(p => p.index === Number(index))) { delete ids[index]; delete previous[index]; }
    }
    const priorDriver = this._drivePad;
    let primary, active = null, candidate, padAction = false;
    for (const p of connected) {
      if (ids[p.index] !== p.id) {
        delete previous[p.index];
        if (this._drivePad?.index === p.index) this._drivePad = null;
      }
      ids[p.index] = p.id;
      // binding capture: next button press or axis swing on any pad
      if (this.capture && this.capture.kind !== 'key') {
        const c = this.capture; c.base ||= {};
        if (!c.base[p.index]) c.base[p.index] = { axes: p.axes.map((v,i) => p.mapping === 'standard' && i < 4 && abs(v) > .15 ? null : v) };
        const base = c.base[p.index].axes;
        if (c.padType !== 'a') for (let i = 0; i < p.buttons.length; i++) if (p.buttons[i].pressed && !(this._padPrev[p.index] || [])[i]) { c.done({ kind: 'pad', b: { t: 'b', i } }); break; }
        if (this.capture && c.padType !== 'b') for (let i = 0; i < p.axes.length; i++) {
          // A standard stick must return to center before it can be captured.
          // Releasing a stick held when capture began is not a new binding.
          if (base[i] === null) {
            if (abs(p.axes[i]) <= .15) base[i] = p.axes[i];
            continue;
          }
          const d = p.axes[i] - base[i];
          if (abs(d) > 0.6) { c.done({ kind: 'pad', b: { t: 'a', i, rest: base[i], full: p.axes[i] > base[i] ? 1 : -1, inv: d > 0 } }); break; }
        }
        this._padPrev[p.index] = p.buttons.map((b) => b.pressed);
        continue;
      }
      if (!this.capture) {
        const view = cameraStick(p, S, B), magnitude = view ? Math.hypot(view.x, view.y) : 0;
        if (magnitude > viewMagnitude) { viewStick = view; viewMagnitude = magnitude; }
      }
      const sb = B.pad.steer;
      let ax = sb ? (p.axes[sb.i] || 0) : 0; if (sb && sb.inv) ax = -ax;
      // stick on a round gate: pushing up-and-across only gives x≈0.7 at the rim, so map the circle to a square
      // (full steer whenever the stick sits on the rim past ~45°) and add a small outer deadzone
      if (sb && !S.wheelMode && (sb.i === 0 || sb.i === 2) && p.axes.length > sb.i + 1) {
        const ay = p.axes[sb.i + 1] || 0, m = Math.hypot(ax, ay), big = Math.max(abs(ax), abs(ay));
        if (m > dz && big > 1e-3) ax = ax * Math.min(m, 1) / big;
      }
      ax = clamp(ax / 0.94, -1, 1);
      const sx = abs(ax) < dz ? 0 : sign(ax) * (abs(ax) - dz) / (1 - dz);
      const pt = this._padVal(p, B.pad.throttle), pb = this._padVal(p, B.pad.brake);
      const handbrake = this._padVal(p, B.pad.handbrake) > 0.5 ? 1 : 0;
      const clutchValue = this._padVal(p, B.pad.clutch);
      const driving = abs(sx) > 0.03 || pt > 0.08 || pb > 0.08 || handbrake > 0 || clutchValue > 0.08;
      const frame = { p, sx, pt, pb, handbrake, clutchValue, driving };
      primary ||= frame;
      if (this._drivePad?.index === p.index && this._drivePad.id === p.id) active = frame;
      if (driving) candidate ||= frame;
      for (const b of [].concat(B.pad.look || [])) if (b && b.t === 'b' && p.buttons[b.i] && p.buttons[b.i].pressed) look = true;
      const prev = this._padPrev[p.index] || [];
      const pressed = (b) => b && b.t === 'b' && p.buttons[b.i] && p.buttons[b.i].pressed && !prev[b.i];
      for (const act of ['shiftUp', 'shiftDown', 'camera', 'quick', 'reset', 'pause', 'restart']) {
        const list = B.pad[act]; if (!list) continue;
        for (const b of (Array.isArray(list) ? list : [list])) if (pressed(b)) { this.actions.push(act === 'shiftUp' ? 'padShiftUp' : act === 'shiftDown' ? 'padShiftDown' : act); this.device = 'gamepad'; padAction = true; break; }
      }
      this._padPrev[p.index] = p.buttons.map((b) => b.pressed);
    }
    // Keep the active driver while its controls are in use. A neutral pad must
    // never zero the controls produced by another pad earlier in the same poll.
    const driver = active?.driving ? active : candidate || active || primary;
    if (!driver?.driving && priorDriver && !active && this.device === 'gamepad' &&
        !padAction && (state.steer || state.thr || state.brk || state.hb || state.clutch)) {
      this.device = 'keyboard';
      this._drivePad = null;
    }
    if (driver?.driving) this.device = 'gamepad';
    if (driver && this.device === 'gamepad') {
      const {p, sx, pt, pb, handbrake, clutchValue} = driver;
      this._drivePad = { index:p.index, id:p.id };
      steer = -sign(sx) * Math.pow(abs(sx), S.wheelMode ? 1 : lin);
      thr = pt > pedalDz ? (pt - pedalDz) / (1 - pedalDz) : 0;
      brk = pb > pedalDz ? (pb - pedalDz) / (1 - pedalDz) : 0;
      hb = handbrake; clutch = clutchValue; analog = true;
    }
    return { steer, thr, brk, hb, clutch, analog, look, viewStick };
}
