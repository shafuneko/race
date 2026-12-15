import { abs, sign } from '../dmath.js';
import { G, tmpA, tmpB, tmpC } from './scratch.js';

export function updateSuspension(dt, comp) {
    const sp = this.spec, W = this.wheels;
    // --- spring/damper/ARB, wheel vertical DOF ---
    const arbF = [sp.arbK[0] * (comp[0] - comp[1]), sp.arbK[1] * (comp[2] - comp[3])];
    const dDown = tmpC.copy(this.up).scale(-1);
    for (const w of W) {
      const x = w.restLen - w.s; // spring compression from free length
      const spring = x > 0 ? w.k * x : 0;
      let Fs = spring;
      // damper: compression velocity = -sv
      const cv = -w.sv;
      const c = cv > 0 ? w.cb : w.cr;
      const knee = sp.damperKnee;
      const acv = abs(cv);
      const Fdmp = acv < knee ? c * cv : sign(cv) * (c * knee + c * sp.damperHighFactor * (acv - knee));
      Fs += Fdmp;
      // ARB
      const ai = w.front ? 0 : 1;
      const arb = (w.left ? 1 : -1) * arbF[ai];
      Fs += arb;
      // bump stop
      let bump = 0;
      if (w.s < w.sBump) { bump = sp.bumpStopK * (w.sBump - w.s) * (1 + 40 * (w.sBump - w.s)); Fs += bump; }
      w.Fs = Fs;
      // wheel along-axis dynamics: m s'' = Fs + Fd + m g·d  - m aH·d
      const gD = -G * dDown.y; // g vector (0,-G,0) · d
      const aHd = w.aH.dot(dDown);
      const acc = (Fs + w.Fd) / w.mu + gD - aHd;
      w.sv += acc * dt;
      w.s += w.sv * dt;
      if (w.s > w.sMax) { w.s = w.sMax; if (w.sv > 0) w.sv = 0; }
      if (w.s < w.sMin) { w.s = w.sMin; if (w.sv < 0) w.sv = 0; }
      w.compression = this.sStatic - w.s;
      // reaction on chassis at hardpoint: -d * Fs = up * Fs
      const H = this.q.rotate(w.hp, tmpA).add(this.pos);
      this.applyForceAt(tmpB.copy(this.up).scale(Fs), H);
      const trace = this.forceTrace;
      if (trace) {
        trace.record('spring', 'ばね',w.i,H,this.up,spring);
        trace.record('spring','ダンパー',w.i,H,this.up,Fdmp);
        trace.record('spring','スタビ',w.i,H,this.up,arb);
        trace.record('spring','バンプストップ',w.i,H,this.up,bump);
      }
    }
}
