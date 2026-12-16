export function bindKeyboard() {
    addEventListener('keydown', (e) => {
      if (this.capture) {
        e.preventDefault();
        if (!e.repeat) {
          if (e.code === 'Escape') this.capture.done(null);
          else if (this.capture.kind !== 'pad') this.capture.done({ kind: 'key', code: e.code });
        }
        return;
      }
      if (this.menuOpen || e.repeat) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      this.keys.add(e.code);
      this.device = 'keyboard';
      for (const [act, codes] of Object.entries(this.B.key)) if (codes && codes.includes(e.code) && !['steerL', 'steerR', 'throttle', 'brake', 'handbrake', 'clutch', 'look'].includes(act)) this.actions.push(act);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace', 'Enter'].includes(e.code)) e.preventDefault();
    }, { signal: this.signal });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); }, { signal: this.signal });
    const releaseKeyboard = () => {
      this.keys.clear();
      // These edges have not reached the frame loop. Never apply an old
      // retry, shift or pause once the page gets control back.
      this.actions.length = 0;
    };
    addEventListener('blur', releaseKeyboard, { signal: this.signal });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseKeyboard();
    }, { signal: this.signal });
}

export function readKeyboard(k, B) {
    const kd = (act) => (B.key[act] || []).some((c) => k.has(c));
    let steer = (kd('steerL') ? 1 : 0) - (kd('steerR') ? 1 : 0);
    let thr = kd('throttle') ? 1 : 0, brk = kd('brake') ? 1 : 0, hb = kd('handbrake') ? 1 : 0, clutch = kd('clutch') ? 1 : 0;
    let analog = false, look = kd('look');
    return { steer, thr, brk, hb, clutch, analog, look };
}
