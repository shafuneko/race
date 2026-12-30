// Fingers instead of a wheel: a slide for steering, pedals that answer to how high they are pressed, and buttons for the rest.
import { bindTouchDriving } from '../../input/touch.js';
import { ARROW } from './style.js';

const ICON = { menu: '<svg viewBox="0 0 24 24"><path d="M3 5h18v3H3zM3 10.5h18v3H3zM3 16h18v3H3z"/></svg>', view: '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3v12H4zM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" fill-rule="evenodd"/></svg>', back: '<svg viewBox="0 0 24 24"><path d="M11 5v5l9-5v14l-9-5v5L2 12z"/></svg>', horn: '<svg viewBox="0 0 24 24"><path d="M3 10v4h4l8 5V5L7 10zM18 8.5l1.6-1.2a8 8 0 0 1 0 9.4L18 15.5a6 6 0 0 0 0-7z"/></svg>', hazard: '<svg viewBox="0 0 24 24"><path d="M12 2 L23 21 H1 Z M12 8 L6 18.4 H18 Z" fill-rule="evenodd"/></svg>' };

export class Touch {
  constructor(root, hands, { menu, act, signal }) {
    const c = hands.controls, box = document.createElement('div'); box.className = 'tw-touch'; root.appendChild(box); c.device = 'touch'; this.lift = [];
    const make = (cls, html = '', style = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; e.style.cssText = style; box.appendChild(e); return e; }, on = (e, names, f) => { for (const n of names.split(' ')) e.addEventListener(n, f, { signal, passive: false }); };
    const zone = make('tw-steer', '<div class="tw-track"><div class="tw-knob"></div></div>');
    const track = zone.firstChild, knob = track.firstChild;
    const throttle = make('tw-t tw-pedal tw-gas', 'アクセル');
    const brake = make('tw-t tw-pedal tw-brake', 'ブレーキ');
    this.lift.push(bindTouchDriving(c, on, { zone, track, knob, throttle, brake }));
    const tap = (cls, html, style, f) => { const b = make('tw-t ' + cls, html, style); on(b, 'touchstart', (e) => { e.preventDefault(); c.device = 'touch'; b.classList.add('held'); f(); }); on(b, 'touchend touchcancel', (e) => { e.preventDefault(); b.classList.remove('held'); }); return b; }, hold = (cls, html, style, key) => { const b = tap(cls, html, style, () => { hands.press[key] = true; }), off = () => { hands.press[key] = false; b.classList.remove('held'); }; on(b, 'touchend touchcancel', off); this.lift.push(off); return b; };
    const low = (n) => `bottom:calc(${n}px + var(--sb,0px));`, L = (n) => `left:calc(${n}px + var(--sl,0px));`, R = (n) => `right:calc(${n}px + var(--sr,0px));`;
    this.l = tap('tw-key', ARROW(-1), low(96) + L(24), () => act('signalL')); this.r = tap('tw-key', ARROW(1), low(96) + L(88), () => act('signalR')); this.h = tap('tw-key', ICON.hazard, low(96) + L(152), () => act('hazard')); hold('tw-top', ICON.horn, R(194), 'horn'); hold('tw-key', '左', low(152) + L(24), 'left'); hold('tw-key', '右', low(152) + L(88), 'right'); hold('tw-key', '後ろ', low(152) + L(152), 'back');
    this.up = tap('tw-key n', '＋', low(88) + R(242), () => act('shiftUp')); this.down = tap('tw-key n', '－', low(28) + R(242), () => act('shiftDown')); tap('tw-top', ICON.menu, R(20), menu); tap('tw-top', ICON.view, R(78), () => act('camera')); tap('tw-top', ICON.back, R(136), () => act('rewind')); make('tw-turn', '端末を横向きにしてください');
    addEventListener('blur', () => this.release(), { signal }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); }, { signal });
  }
  release() { for (const f of this.lift) f(); }
  step(D) {
    if (this.auto !== D.car.auto) {
      this.auto = D.car.auto;
      this.up.style.display = this.down.style.display = this.auto ? 'none' : '';
    }
    this.l.classList.toggle('on', !!D.left); this.r.classList.toggle('on', !!D.right); this.h.classList.toggle('on', D.hazard);
  }
}
