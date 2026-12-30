// Fingers instead of a wheel: a rotating wheel, pedals that answer to how high they are pressed, and buttons for the rest.
import { ARROW } from './style.js';

const ICON = { menu: '<svg viewBox="0 0 24 24"><path d="M3 5h18v3H3zM3 10.5h18v3H3zM3 16h18v3H3z"/></svg>', view: '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3v12H4zM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" fill-rule="evenodd"/></svg>', back: '<svg viewBox="0 0 24 24"><path d="M11 5v5l9-5v14l-9-5v5L2 12z"/></svg>', horn: '<svg viewBox="0 0 24 24"><path d="M3 10v4h4l8 5V5L7 10zM18 8.5l1.6-1.2a8 8 0 0 1 0 9.4L18 15.5a6 6 0 0 0 0-7z"/></svg>', hazard: '<svg viewBox="0 0 24 24"><path d="M12 2 L23 21 H1 Z M12 8 L6 18.4 H18 Z" fill-rule="evenodd"/></svg>' };

export class Touch {
  constructor(root, hands, { menu, act, signal }) {
    const T = hands.controls.touch, c = hands.controls, box = document.createElement('div'); box.className = 'tw-touch'; root.appendChild(box); c.device = 'touch'; this.lift = [];
    const make = (cls, html = '', style = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; e.style.cssText = style; box.appendChild(e); return e; }, on = (e, names, f) => { for (const n of names.split(' ')) e.addEventListener(n, f, { signal, passive: false }); }, live = () => { T.active = this.sid != null || T.throttle > 0 || T.brake > 0; if (T.active) c.device = 'touch'; };
    const zone = make('tw-steer', '<svg class="tw-track" viewBox="0 0 120 120"><circle cx="60" cy="60" r="53" fill="none" stroke="currentColor" stroke-width="9"/><path fill="currentColor" d="M6 52h108v9L77 69 66 112H54L43 69 6 61z"/><circle cx="60" cy="60" r="17" fill="#303641" stroke="currentColor" stroke-width="2"/><path d="M60 2v11" stroke="#ff593f" stroke-width="7"/></svg>');
    this.track = zone.firstChild;
    this.angle = 0;
    this.limit = 0;
    this.sid = null;
    let last = null;
    const turn = t => {
      const r = zone.getBoundingClientRect();
      const x = t.clientX - r.left - r.width / 2, y = t.clientY - r.top - r.height / 2;
      if (Math.hypot(x, y) < r.width * .12) { last = null; return; }
      const a = Math.atan2(y, x);
      if (last != null) {
        const delta = Math.atan2(Math.sin(a - last), Math.cos(a - last));
        T.wheelAngle = Math.min(this.limit, Math.max(-this.limit, T.wheelAngle - delta));
      }
      last = a;
    };
    const release = () => { this.sid = last = null; T.gripping = false; live(); };
    on(zone, 'touchstart', e => {
      e.preventDefault();
      if (this.sid != null) return;
      const t = e.changedTouches[0];
      this.sid = t.identifier;
      T.gripping = true;
      T.wheelAngle = this.angle;
      turn(t);
      live();
    });
    on(zone, 'touchmove', e => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this.sid) turn(t);
    });
    on(zone, 'touchend touchcancel', e => {
      for (const t of e.changedTouches) if (t.identifier === this.sid) release();
    });
    this.lift.push(release);
    for (const [key, cls, name, low] of [['throttle', 'tw-gas', 'アクセル', .18], ['brake', 'tw-brake', 'ブレーキ', .16]]) {
      const p = make('tw-t tw-pedal ' + cls, name), fingers = new Map(), apply = () => { T[key] = Math.max(0, ...fingers.values()); p.style.setProperty('--v', T[key]); live(); };
      on(p, 'touchstart touchmove touchend touchcancel', (e) => { e.preventDefault(); const r = p.getBoundingClientRect(); for (const t of e.changedTouches) { if (e.type === 'touchend' || e.type === 'touchcancel') { fingers.delete(t.identifier); continue; } if (e.type === 'touchmove' && !fingers.has(t.identifier)) continue; const inside = t.clientX > r.left - 26 && t.clientX < r.right + 26 && t.clientY > r.top - 60 && t.clientY < r.bottom + 26; fingers.set(t.identifier, inside ? Math.min(1, Math.max(low, 1.04 - (t.clientY - r.top) / r.height)) : 0); } apply(); }); this.lift.push(() => { fingers.clear(); apply(); });
    }
    const tap = (cls, html, style, f) => { const b = make('tw-t ' + cls, html, style); on(b, 'touchstart', (e) => { e.preventDefault(); c.device = 'touch'; b.classList.add('held'); f(); }); on(b, 'touchend touchcancel', (e) => { e.preventDefault(); b.classList.remove('held'); }); return b; }, hold = (cls, html, style, key) => { const b = tap(cls, html, style, () => { hands.press[key] = true; }), off = () => { hands.press[key] = false; b.classList.remove('held'); }; on(b, 'touchend touchcancel', off); this.lift.push(off); return b; };
    const low = (n) => `bottom:calc(${n}px + var(--sb,0px));`, L = (n) => `left:calc(${n}px + var(--sl,0px));`, R = (n) => `right:calc(${n}px + var(--sr,0px));`;
    const above = n => 'bottom:calc(var(--wheel) + ' + n + 'px + var(--sb,0px));';
    this.l = tap('tw-key', ARROW(-1), above(18) + L(24), () => act('signalL')); this.r = tap('tw-key', ARROW(1), above(18) + L(88), () => act('signalR')); this.h = tap('tw-key', ICON.hazard, above(18) + L(152), () => act('hazard')); hold('tw-top', ICON.horn, R(194), 'horn'); hold('tw-key', '左', above(71) + L(24), 'left'); hold('tw-key', '右', above(71) + L(88), 'right'); hold('tw-key', '後ろ', above(71) + L(152), 'back');
    this.d = tap('tw-key n', 'D', low(20) + R(234), () => act('leverD')); this.b = tap('tw-key n', 'R', low(20) + R(296), () => act('leverR')); tap('tw-top', ICON.menu, R(20), menu); tap('tw-top', ICON.view, R(78), () => act('camera')); tap('tw-top', ICON.back, R(136), () => act('rewind')); make('tw-turn', '端末を横向きにしてください');
    addEventListener('blur', () => this.release(), { signal }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); }, { signal });
  }
  release() { for (const f of this.lift) f(); }
  step(D, car) {
    this.angle = D.wheel * car.spec.steerRatio;
    this.limit = car.spec.maxSteer * car.spec.steerRatio;
    this.track.style.transform = 'rotate(' + (-this.angle) + 'rad)';
    this.l.classList.toggle('on', !!D.left); this.r.classList.toggle('on', !!D.right); this.h.classList.toggle('on', D.hazard); this.d.classList.toggle('on', car.lever === 'D'); this.b.classList.toggle('on', car.lever === 'R'); }
}
