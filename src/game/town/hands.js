// The controls of an ordinary car on top of the game's own key, pad, wheel and touch input.
import { Controls } from '../input.js';

const HELD = { KeyZ: 'left', KeyX: 'right', KeyV: 'back' }, TAPS = { KeyF: 'signalL', KeyG: 'signalR', KeyB: 'hazard' };
// Pad buttons that racing leaves free, or uses for things a town car does not have.
const PAD = { 2: 'hazard', 12: 'leverD', 13: 'leverR' };

export class Hands {
  constructor(signal, shared = {}) {
    const c = this.controls = new Controls(signal); for (const k of ['bindings', 'wheelMode', 'steerSens', 'padDeadzone', 'padLinearity', 'tilt', 'rumble']) if (shared[k] !== undefined) c.settings[k] = shared[k];
    this.taps = []; this.prev = []; this.look = { left: false, right: false, back: false, x: 0, y: 0 }; this.horn = false; this.press = {}; this.lever = null;
    addEventListener('keydown', (e) => { if (c.menuOpen || c.capture || e.repeat || e.target?.tagName === 'INPUT') return; const t = TAPS[e.code]; if (t) this.taps.push(t); }, { signal });
  }
  // What the player asks for in this frame: a list of actions; steering and pedals are left in `raw`.
  poll() {
    const c = this.controls, k = c.keys, out = this.taps; this.taps = []; c.poll(); c.raw.clutch = 0; const L = this.look; L.left = k.has('KeyZ') || !!this.press.left; L.right = k.has('KeyX') || !!this.press.right; L.back = c.lookHeld || k.has('KeyV') || !!this.press.back; L.x = c.viewStick?.x || 0; L.y = c.viewStick?.y || 0; let horn = k.has('KeyH') || !!this.press.horn;
    if (!c.capture) for (const p of c.pads()) { const was = this.prev[p.index] || []; p.buttons.forEach((b, i) => { if (b.pressed && !was[i] && PAD[i] && !c.menuOpen) out.push(PAD[i]); }); if (p.buttons[10]?.pressed) horn = true; this.prev[p.index] = p.buttons.map((b) => b.pressed); } this.horn = horn;
    for (const a of c.take()) {
      if (a === 'padShiftDown') out.push('signalL'); else if (a === 'padShiftUp') out.push('signalR'); else if (a === 'shiftUp') out.push('lever+'); else if (a === 'shiftDown') out.push('lever-');
      else if (a === 'quick' || a === 'restart') { if (c.device !== 'gamepad') out.push('rewind'); } else if (a === 'reset') out.push(c.device === 'gamepad' ? 'rewind' : 'road'); else out.push(a);
    } return out;
  }
  // How the raw input is to be read by the driver.
  get how() { const c = this.controls, wheel = c.settings.wheelMode && c.device === 'gamepad'; const h = this._how ||= {}; h.device = c.device; h.touchAngle = c.touch.gripping ? c.touch.wheelAngle : null; h.wheelTurn = wheel ? c.settings.wheelTurn || 900 : 0; h.sens = c.settings.steerSens || 1; h.easy = true; return h; }
  get raw() { return this.controls.raw; }
}
