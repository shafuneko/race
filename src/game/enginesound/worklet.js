// Physical engine sound, after the approach of AngeTheGreat's engine-sim (MIT, (c) 2022 Ange Yaghi):
//
//  1. thermodynamics per cylinder at audio rate: slider-crank volume, valve lift, Wiebe heat release,
//     compressible orifice flows  intake manifold ⇄ cylinder ⇄ exhaust runner ⇄ collector ⇄ atmosphere
//  2. the "microphone" is each exhaust runner's gauge pressure, delayed by its pipe length (L/343 s) and
//     attenuated by 1/L², summed per exhaust system
//  3. synthesis stage: band-limit (1.9 kHz), sampling-time jitter, DC removal, then
//        v = hf · dP/dt + (1 − hf) · P · (noise·n + (1 − noise))      (n = low-passed white noise)
//     i.e. the pressure pulses modulate turbulent flow noise rather than being heard as a pure waveform
//  4. the exhaust/muffler/environment colour is a convolution with an impulse response (ConvolverNode,
//     outside this worklet)
//
// Self-contained: stringified and loaded from a Blob, so nothing outside this function may be referenced.
export function engineWorkletMain() {
  const TAU = Math.PI * 2, D2R = Math.PI / 180;
  const R = 287, CV = 718, CP = 1005, G1 = 0.4, PATM = 101325, TATM = 300;
  let seed = 22222;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;

  class Delay {
    constructor(len) { this.d = Math.max(1, len); this.n = Math.ceil(this.d) + 4; this.b = new Float32Array(this.n); this.w = 0; }
    read() { const p = this.w - this.d; const i = Math.floor(p), f = p - i; const n = this.n; const a = this.b[((i % n) + n) % n], b = this.b[(((i + 1) % n) + n) % n]; return a + (b - a) * f; }
    write(x) { this.b[this.w % this.n] = x; this.w++; if (this.w > 1e9) this.w -= this.n * Math.floor(1e9 / this.n); }
  }
  class Biquad {
    constructor(type, f, q, sr) { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q, sr); }
    set(type, f, q, sr) {
      const w = TAU * Math.min(f, sr * 0.45) / sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
      let b0, b1, b2;
      if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
      const a0 = 1 + a; this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - a) / a0;
    }
    run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
  }

  // gas volume: mass m [kg], internal energy E [J], volume V [m3]
  const gas = (V, p = PATM, T = TATM) => ({ V, m: p * V / (R * T), E: p * V / G1 });
  const pres = (g) => G1 * g.E / g.V;
  const temp = (g) => g.E / (g.m * CV);
  // compressible orifice flow a -> b (negative = reverse) with choking and an equilibrium limiter.
  // resA / resB: infinite reservoirs {p, T} (intake manifold, atmosphere) in place of a gas volume.
  function flow(a, b, A, dt, resA, resB) {
    if (A <= 0) return 0;
    const pa = resA ? resA.p : pres(a), pb = resB ? resB.p : pres(b);
    const dp = pa - pb; if (dp === 0) return 0;
    const pu = dp > 0 ? pa : pb;
    const Tu = dp > 0 ? (resA ? resA.T : temp(a)) : (resB ? resB.T : temp(b));
    const rho = pu / (R * Tu);
    const v = Math.min(Math.sqrt(2 * Math.abs(dp) / rho), Math.sqrt(1.4 * R * Tu));
    let dm = 0.62 * A * rho * v * dt * Math.sign(dp);
    const ka = resA ? 0 : pa / a.m, kb = resB ? 0 : pb / b.m;
    const lim = 0.45 * Math.abs(dp) / Math.max(1e-9, ka + kb);
    if (Math.abs(dm) > lim) dm = Math.sign(dm) * lim;
    const e = dm * CP * Tu;
    if (!resA) { a.m -= dm; a.E -= e; }
    if (!resB) { b.m += dm; b.E += e; }
    return dm;
  }
  const floorGas = (g) => { if (g.m < 1e-7) g.m = 1e-7; if (g.E < g.m * CV * 150) g.E = g.m * CV * 150; };

  class EngineDSP {
    constructor(sr) { this.sr = sr; this.p = null; this.s = { rpm: 900, load: 0, thr: 0, cut: 0, ext: 1 }; this.popQ = 0; this.popE = 0; this.popT = 1e9; this.theta = 0; this.liftT = 0; }

    setPreset(P) {
      this.p = P; const sr = this.sr, N = P.cyl;
      const fire = new Float32Array(N);
      if (P.fire) for (let k = 0; k < N; k++) fire[k] = P.fire[k];
      else P.order.forEach((c, j) => { fire[c - 1] = j * P.cycle / N; });
      this.fire = fire;
      this.Ap = Math.PI * P.bore * P.bore / 4; this.cr = P.stroke / 2; this.rod = P.rod || P.stroke * 1.65;
      const Vd = this.Ap * P.stroke; this.Vc = Vd / (P.cr - 1);
      this.mRef = PATM * (Vd + this.Vc) / (R * 310) * 0.85;   // trapped charge at full load (for the blowdown floor)
      this.runnerA = Math.PI * Math.pow(P.primaryDia || 0.042, 2) / 4;
      this.cyl = Array.from({ length: N }, (_, k) => {
        const Lp = P.headers[k], Ltot = Lp + P.exhaustLen;
        return {
          g: gas(this.Vc + Vd * 0.5), r: gas(this.runnerA * Lp), bank: P.bank[k],
          prevTh: -1, Q: 0, xb: 0, burnStart: 0, burnDur: P.burnDur, mTrap: 0, scale: 1 + (rnd() - 0.5) * (P.cylVar ?? 0.16),
          delay: new Delay(Ltot / 343 * sr), att: 1 / (Ltot * Ltot), lastV: this.Vc + Vd * 0.5,
          amp: 0, tOff: (rnd() - 0.5) * 2 * (P.timingVar ?? 6), gain: 1 + (rnd() - 0.5) * (P.cylVar ?? 0.3),
        };
      });
      const attAvg = this.cyl.reduce((a, c) => a + c.att, 0) / N;
      for (const c of this.cyl) c.att /= attAvg;
      const nb = Math.max(...P.bank) + 1;
      this.banks = Array.from({ length: nb }, () => ({ g: gas(P.collectorArea * P.exhaustLen) }));
      // pipe resonators (Karplus-Strong): one per bank (primary round trip), one shared (tailpipe round trip)
      const ks = (len, g) => ({ d: new Delay(Math.max(8, 2 * len / 520 * sr)), g, lp: 0 });
      const avgH = P.headers.reduce((a, b) => a + b, 0) / N;
      this.ksBank = Array.from({ length: nb }, (_, b) => ks(avgH * (1 + b * 0.03), P.ksBank ?? 0.55));
      this.ksTail = ks(P.exhaustLen, P.ksTail ?? 0.45);
      this.nb1 = new Biquad('lp', 1400, 0.7, sr); this.nb1h = new Biquad('hp', 250, 0.7, sr);
      this.nb2 = new Biquad('lp', 5000, 0.7, sr); this.nb2h = new Biquad('hp', 1500, 0.7, sr);
      this.bankSum = new Float32Array(nb); this.bankEnv = new Float32Array(nb);
      this.aa = [new Biquad('lp', 1900, 0.707, sr), new Biquad('lp', 1900, 0.707, sr)];
      this.noiseLP = [new Biquad('lp', P.noiseCutoff || 2000, 0.707, sr), new Biquad('lp', P.noiseCutoff || 2000, 0.707, sr)];
      this.maxJ = 10; this.jHist = new Float32Array(this.maxJ); this.jOff = 0; this.jLP = 0;
      this.dcLP = 0; this.prevX = 0;
      this.inLP = new Biquad('lp', 1400, 0.707, sr); this.inHP = new Biquad('hp', 150, 0.707, sr);
      // overrun / afterfire profile (see presets.js `ov`)
      this.ov = Object.assign({ mode: 'crackle', time: 0.8, rate: 0.6, cool: 1.0, crack: 0.6, bang: 0.4, soft: 0.4, retard: 50, bov: 'atm' }, P.ov || {});
      this.voices = []; this.ovT = 0; this.heat = 0.3; this.popGate = 0; this.flPh = 0;
      this.crHP = new Biquad('hp', 2200, 0.7, sr); this.crLP = new Biquad('lp', 9000, 0.7, sr);
      this.sfLP = new Biquad('lp', P.turbo ? 380 : 650, 0.7, sr); this.sfHP = new Biquad('hp', 40, 0.7, sr);
      this.outLP = new Biquad('lp', 15000, 0.707, sr);
      this.man = { p: PATM * 0.35, T: 310 }; this.atm = { p: PATM, T: TATM };
      this.aTurb = 1 - Math.exp(-TAU * 1300 / sr);
      this.tbBP = new Biquad('lp', 6000, 0.7, sr); this.tbHP = new Biquad('hp', 2200, 0.7, sr);
      this.bovBP = new Biquad('lp', 5200, 0.9, sr); this.bovHP = new Biquad('hp', 1600, 0.8, sr);
      this.bovE = 0; this.prevThr = 0; this.dryOut = 0;
      this.norm = P.norm || 1;
    }
    pop(strength) { this.popQ = Math.max(this.popQ, strength); }
    // afterfire in the exhaust: unburnt charge meeting hot gas / pipe. Where it lights decides the sound:
    //   crack = in the hot header right behind the valve (sharp snap, often a few in a row)
    //   bang  = a slug of mixture lighting in the collector/muffler (pressure N-wave that rings the pipe)
    //   soft  = lean / partial burn further down (dull "pop", the burble of a rich overrun)
    afterfire(bank, st) {
      const O = this.ov, sr = this.sr, w = O.crack + O.bang + O.soft || 1, r = rnd() * w;
      const type = r < O.crack ? 0 : r < O.crack + O.bang ? 1 : 2;
      const T = (0.0018 + 0.0022 * rnd()) * (this.p.turbo ? 1.7 : 1) * sr;
      const n = type === 0 ? 1 + Math.floor(rnd() * rnd() * 4) : 1;
      for (let k = 0; k < n && this.voices.length < 14; k++)
        this.voices.push({ type, bank, A: st * (k ? 0.35 + 0.5 * rnd() : 1), T, t: 0, d: Math.floor((k ? 0.002 + 0.012 * rnd() * k : rnd() * 0.003) * sr) });
      if (this.onPop && (type === 1 || st > 0.75) && this.popGate <= 0) { this.onPop(Math.min(1, st)); this.popGate = 0.06 * sr; }
    }
    volumeAt(th) {
      const a = th * D2R, r = this.cr, l = this.rod, s = Math.sin(a);
      return this.Vc + this.Ap * (r * (1 - Math.cos(a)) + l - Math.sqrt(l * l - r * r * s * s));
    }

    tick(tg) {
      const P = this.p, sr = this.sr, s = this.s, dt = 1 / sr;
      this.bad = this.bad || 0;
      if (!(tg.rpm < (P.redline || 9000) * 1.35)) tg.rpm = (P.redline || 9000) * 1.35;
      const k = 0.006;
      s.rpm += (tg.rpm - s.rpm) * k; s.load += (tg.load - s.load) * k; s.thr += (tg.thr - s.thr) * k; s.ext += (tg.ext - s.ext) * 0.002;
      s.cut = tg.cut;
      const N = P.cyl, cyc = P.cycle;
      this.theta = (this.theta + s.rpm / 60 * 360 * dt) % cyc;
      this.liftT = s.load < 0.03 ? this.liftT + 1 : 0;
      // manifold pressure follows the throttle (idle ~0.3 atm, wide open ~0.98 atm)
      const pTarget = PATM * (0.28 + 0.7 * Math.pow(Math.max(s.thr, s.load * 0.9), 0.75));
      this.man.p += (pTarget - this.man.p) * 0.002;
      const red = P.redline || 9000, rpmN = Math.min(1.3, s.rpm / red);
      // overrun: time since the throttle closed, fuel the ECU still meters in (burble maps keep injecting with
      // retarded spark), exhaust heat (needed to light unburnt charge; builds under load, cools on the overrun)
      const O = this.ov, ovOn = s.thr < 0.03 && s.rpm > (P.idle || 1200) * 1.6;
      this.ovT = ovOn ? this.ovT + dt : 0;
      const fuelW = ovOn ? Math.exp(-this.ovT / (O.mode === 'cut' ? 0.12 : O.time)) : 0;
      const hT = s.cut > 0.5 ? this.heat : ovOn ? (O.mode === 'burble' ? 0.55 * fuelW : 0) : 0.2 + 0.8 * s.load * Math.min(1, 0.3 + rpmN);
      this.heat += (hT - this.heat) * dt / (hT > this.heat ? 0.8 : O.cool);
      if (this.popGate > 0) this.popGate--;
      let inFlow = 0;
      const lift = (th, o, c2) => { const u = (th - o + cyc) % cyc, d = (c2 - o + cyc) % cyc; return u < d ? Math.pow(Math.sin(Math.PI * u / d), 2) : 0; };
      const sparkAt = (cyc - P.spark) % cyc;
      // pulse shape: hotter gas under load -> stronger downward chirp; keep harmonics below Nyquist
      // fuel cut: cold exhaust gas -> no thermal chirp, duller (faster harmonic decay), irregular pulses
      this.dfco = s.thr < 0.03 && s.rpm > (P.idle || 1200) * 1.6;
      this.cold = (this.cold || 0) + ((this.dfco ? 1 : 0) - (this.cold || 0)) * 0.00015;
      this.atk = P.atk ?? 30; this.dec = (P.dec ?? 2.2) * (1 + 0.4 * this.cold);
      this.nu = (P.nu ?? 0.8) - 0.12 * s.load + (0.97 - (P.nu ?? 0.8)) * this.cold;
      const kmax = (0.4 * sr) / Math.max(5, s.rpm / 120 * (720 / cyc));
      this.rH = Math.exp(-0.5 * Math.max((P.lambda ?? 0.12) * (1 + 1.5 * this.cold), 2 * Math.log(1000) / kmax));
      for (let c = 0; c < N; c++) {
        const cy = this.cyl[c], g = cy.g;
        const th = ((this.theta - this.fire[c]) % cyc + cyc) % cyc;          // 0 = firing TDC
        const V = this.volumeAt(cyc === 720 ? th : th * 2);
        g.E -= pres(g) * (V - cy.lastV); g.V = V; cy.lastV = V;
        const crossed = (a) => cy.prevTh >= 0 && (cy.prevTh < th ? (cy.prevTh < a && th >= a) : (cy.prevTh < a || th >= a));
        if (crossed(P.ivc)) cy.mTrap = g.m;
        if (crossed(sparkAt)) {
          // ignition cut (limiter / shift) or deceleration fuel cut (lift-off above ~1.6x idle): no combustion
          const dfco = s.thr < 0.03 && s.rpm > (P.idle || 1200) * 1.6;
          let burn = s.cut > 0.5 ? 0 : 1, retard = 0;
          if (s.cut <= 0.5 && dfco) {
            // burble map: most cylinders still get a little fuel, lit very late -> weak, hot, irregular pulses
            if (O.mode === 'burble' && rnd() < 0.8 * fuelW) { burn = 0.08 + 0.3 * rnd(); retard = O.retard * (0.6 + 0.8 * rnd()); }
            else burn = rnd() < 0.04 ? 0.2 : 0;
          }
          const cv = P.cycleVar * (1 + (1 - Math.min(1, s.load * 2)) * 1.5);
          // fuel energy of the trapped charge (stoich ~15:1, ~32 % of it ends up as heat in the gas here)
          cy.Q = burn * cy.mTrap / 15.5 * 44e6 * 0.32 * cy.scale * Math.max(0.2, 1 + cv * gauss());
          cy.burnDur = P.burnDur * (1 + 0.25 * cv * gauss()) * (retard ? 1.6 : 1); cy.burnStart = (sparkAt + retard) % cyc; cy.xb = 0;
          cy.burnF = burn;
          cy.unb = s.cut > 0.5 ? 1 : dfco ? (1 - burn) * (O.mode === 'cut' ? fuelW : Math.max(fuelW, 0.15)) : 0; // unburnt charge leaving
        }
        if (cy.Q > 0) { // Wiebe heat release
          const u = ((th - cy.burnStart + cyc) % cyc) / cy.burnDur;
          if (u < 1.2) { const xb = 1 - Math.exp(-6.9 * Math.pow(Math.min(1, u), 3)); g.E += cy.Q * (xb - cy.xb); cy.xb = xb; }
          else cy.Q = 0;
        }
        g.E -= 60 * (temp(g) - 450) * dt;               // wall heat loss
        inFlow += Math.abs(flow(null, g, P.inValveArea * lift(th, P.ivo, P.ivc), dt, this.man, null));
        if (crossed(P.evo)) {
          const dpb = (pres(g) - pres(cy.r)) / PATM;   // blowdown pressure ratio drives the pulse
          cy.amp = dpb > 0 ? Math.pow(dpb, 0.7) : 0.18 * Math.pow(-dpb, 0.7);
          // the lumped pressure difference passes through zero at part load (the runner sits at the cylinder's
          // EVO pressure), but burnt gas still leaves as a pulse: floor it by the energy of the charge just burnt
          cy.amp = Math.max(cy.amp, (cy.burnF || 0) * Math.pow(Math.min(1.2, cy.mTrap / this.mRef), 0.7) * 0.8);
          cy.amp *= 1 + 0.08 * gauss();
          cy.tj = gauss() * (this.dfco ? 7 : 1.2);  // cold, unburnt pumping pulses wander; firing pulses are tight
          // the unburnt charge reaches hot gas: afterfire chance ∝ fuel × exhaust heat × rpm
          if (cy.unb > 0 && this.heat > 0.05) {
            const pA = O.rate * cy.unb * this.heat * (s.cut > 0.5 ? 0.035 : 0.13) * (0.4 + rpmN);
            if (rnd() < pA) this.afterfire(cy.bank, (0.45 + 0.55 * rnd()) * (0.4 + 0.6 * this.heat) * (s.cut > 0.5 ? 1.15 : 1));
          }
        }
        const exF = flow(g, cy.r, P.exValveArea * lift(th, P.evo, P.evc), dt, null, null) * sr; // kg/s through the valve
        floorGas(g);
        flow(cy.r, this.banks[cy.bank].g, this.runnerA * (P.primaryFlow || 0.35), dt, null, null);
        floorGas(cy.r);
        cy.prevTh = th;
        // ---- exhaust pulse (PTR-style): attack/decay envelope over the cylinder phase, bipolar impulsive carrier
        //      with exponentially decaying harmonics, phase-warped so each pulse chirps downward (hot gas)
        const phd = (th - P.evo - cy.tOff - (cy.tj || 0) + 1440) % cyc, ph = phd / cyc * TAU;
        const env = (1 - Math.exp(-this.atk * ph)) * Math.exp(-this.dec * ph);
        if (env > 1e-4) {
          const pw = TAU * Math.pow(ph / TAU, this.nu);
          const sn = Math.sin(pw), cs = Math.cos(pw), r = this.rH;
          const car = r * sn / (1 - 2 * r * cs + r * r) * (1 - r);
          const pv = cy.amp * cy.gain * env * car;
          cy.delay.write(pv);
          this.bankEnv[cy.bank] += env * cy.amp;
        } else cy.delay.write(0);
        this.bankSum[cy.bank] += cy.delay.read();
      }
      for (const b of this.banks) {
        b.g.E -= 3 * (temp(b.g) - 500) * dt * b.g.m * CV; // pipe walls
        flow(b.g, null, P.outletArea, dt, null, this.atm); floorGas(b.g);
      }
      // ---- per-bank: turbulence (stochastic AM gated by load) + pipe resonance, then shared tailpipe resonance
      const gThr = Math.pow(Math.max(s.load, 0.02), 0.7);
      const dfco = s.thr < 0.03 && s.rpm > (P.idle || 1200) * 1.6 ? 1 : 0;
      const n0 = rnd() * 2 - 1;
      const eta = this.nb1.run(this.nb1h.run(n0)) * 1.2 + this.nb2.run(this.nb2h.run(rnd() * 2 - 1)) * 0.6;
      let x = 0, vc = 0, vs = 0;
      const pa = (this.refA || 0) * (P.ov && P.ov.gain || 1) * 4;
      for (let i = this.voices.length - 1; i >= 0; i--) {
        const v = this.voices[i];
        if (v.d > 0) { v.d--; continue; }
        const t = v.t++;
        if (v.type === 0) vc += v.A * (Math.exp(-t / (0.0014 * sr)) * (rnd() * 2 - 1) * 2.4 + (t < 0.0003 * sr ? 2.2 : 0));
        else if (v.type === 1) {
          const T = v.T, nw = t < T ? Math.sin(Math.PI * t / T) : t < 2.4 * T ? -0.6 * Math.sin(Math.PI * (t - T) / (1.4 * T)) : 0;
          this.bankSum[v.bank] += v.A * nw * 2.6 * pa;
          vs += v.A * Math.exp(-t / (0.028 * sr)) * (rnd() * 2 - 1) * 0.9;
        } else vs += v.A * (Math.exp(-t / (0.016 * sr)) - Math.exp(-t / (0.0025 * sr))) * (rnd() * 2 - 1) * 2.2;
        if (t > 0.12 * sr) this.voices.splice(i, 1);
      }
      for (let b = 0; b < this.ksBank.length; b++) {
        let pb = this.bankSum[b];
        pb = pb * (1 + (P.turb ?? 0.9) * gThr * eta) + eta * (this.bankEnv[b] * gThr * (P.turbAdd ?? 0.25) + dfco * 0.05 * rpmN);
        const kb = this.ksBank[b]; const fb = kb.d.read(); kb.lp += (fb - kb.lp) * 0.5;
        const yb = pb + kb.g * kb.lp; kb.d.write(yb);
        x += yb; this.bankSum[b] = 0; this.bankEnv[b] = 0;
      }
      if (s.load > 0.5 && !this.voices.length) this.refA = (this.refA || 0) + (Math.abs(x) - (this.refA || 0)) * 0.0002;
      x += (this.crLP.run(this.crHP.run(vc)) * (P.turbo ? 0.45 : 1) + this.sfLP.run(this.sfHP.run(vs))) * pa;
      { const kt = this.ksTail; const fb = kt.d.read(); kt.lp += (fb - kt.lp) * 0.35; const yt = x + kt.g * kt.lp; kt.d.write(yt); x = yt; }
      // afterfire: an explosive burst in the pipe (noise burst + thump)
      if (this.popQ > 0) { this.popE = this.popQ; this.popT = 0; this.popQ = 0; }
      if (this.popT < sr * 0.08) { const e = Math.exp(-this.popT / (sr * 0.011)) - Math.exp(-this.popT / (sr * 0.0007)); x += this.popE * e * (0.9 * (rnd() * 2 - 1) + 0.6); this.popT++; }
      if (P.turbo) { this.tbLP = (this.tbLP || 0) + (x - (this.tbLP || 0)) * this.aTurb; x = this.tbLP * 0.75 + x * 0.25; }
      this.dcLP += (x - this.dcLP) * (TAU * 15 / sr);
      let v = (x - this.dcLP) * 1.6e5;
      // ---- dry layer (not convolved with the exhaust IR): intake flow, turbo, valvetrain
      const intake = this.inLP.run(this.inHP.run(inFlow * sr * (rnd() * 2 - 1))) * 6e4 * P.intake;
      let dry = 0;
      if (P.turbo) {
        const b = this.boostS = (this.boostS || 0) + ((tg.boost || 0) - (this.boostS || 0)) * 0.002;
        this.whPh = (this.whPh || 0) + (3200 + 9500 * b + rpmN * 600) / sr; this.whPh -= Math.floor(this.whPh);
        const whoosh = this.tbBP.run(this.tbHP.run(rnd() * 2 - 1));
        dry += Math.sin(TAU * this.whPh) * 0.05 * b * b + whoosh * 0.5 * b * (0.3 + 0.7 * s.thr);
        // blow-off valve: boost dumped when the throttle snaps shut
        if (this.prevThr - s.thr > 0.25 && b > 0.3 && this.bovE < 0.05) { this.bovE = b; this.flPh = 0; }
        this.prevThr += (s.thr - this.prevThr) * 0.004;
        if (this.bovE > 1e-3) {
          const nz = this.bovBP.run(this.bovHP.run(rnd() * 2 - 1));
          if (O.bov === 'flutter') {
            // no blow-off valve: compressor surge - air bounces back through the wheel ("chu-chu-chu"), slowing down
            // each surge: flow reverses through the compressor (sharp onset, quick decay), the wheel recovers, repeats;
            // the period stretches as the trapped boost bleeds away, the whistle wobbles down with it
            this.flPh += (6 + 16 * this.bovE) / sr; const fr = this.flPh - Math.floor(this.flPh);
            const am = (1 - Math.exp(-fr * 120)) * Math.exp(-fr * 7);
            this.flWh = (this.flWh || 0) + (2600 + 5200 * this.bovE) * (1 - 0.18 * am) / sr; this.flWh -= Math.floor(this.flWh);
            dry += (nz * 3.4 + Math.sin(TAU * this.flWh) * 0.7) * this.bovE * am; this.bovE *= 0.999975;
          } else if (O.bov === 'recirc') { dry += nz * this.bovE * 0.35; this.bovE *= 0.9998; }   // routed back to the intake
          else { dry += nz * this.bovE * 1.4; this.bovE *= 0.99988; }                             // vented to atmosphere
        }
      }
      // closed-throttle overrun sits a little below a full-load pull
      this.ldG = (this.ldG || 1) + ((0.82 + 0.18 * Math.sqrt(Math.max(s.load, s.thr))) - (this.ldG || 1)) * 0.0006;
      let y = v * 2.5e-6 * this.norm * this.ldG;
      // leveler: RMS compressor (2:1); detection frozen while an afterfire burst rings
      if (this.popT > sr * 0.09 && !this.voices.length) this.ms = (this.ms || 0.01) + (y * y - (this.ms || 0.01)) * 0.0004;
      const gT = Math.max(0.5, Math.min(P.levelMax || 8, Math.sqrt(0.1 / Math.sqrt(Math.max(1e-10, this.ms || 0.01)))));
      this.lg = (this.lg || 1) + (gT - (this.lg || 1)) * 0.0008;
      y = this.outLP.run(y * this.lg);
      this.dryOut = intake * 2.5e-6 * this.norm * this.lg + dry * 0.6;
      // never let a non-finite or runaway sample leave the worklet: one Inf/NaN poisons the convolver and the master
      // compressor downstream for good. A model that went bad re-initialises itself.
      if (!(Math.abs(this.dryOut) < 4)) this.dryOut = 0;
      if (!(Math.abs(y) < 4)) { y = 0; if (++this.bad > 256) { this.setPreset(this.p); this.bad = 0; } } else if (this.bad > 0) this.bad--;
      return y;
    }
  }

  if (typeof AudioWorkletProcessor !== 'undefined') {
    class EngineProc extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [
          { name: 'rpm', defaultValue: 900, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
          { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'cut', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'ext', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'boost', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
        ];
      }
      constructor() {
        super();
        this.dsp = new EngineDSP(sampleRate);
        this.dsp.onPop = (st) => this.port.postMessage({ type: 'popped', s: st });
        this.port.onmessage = (e) => {
          const m = e.data;
          if (m.type === 'preset') this.dsp.setPreset(m.p);
          else if (m.type === 'pop') this.dsp.pop(m.s);
          else if (m.type === 'stop') this.stopped = true;
        };
      }
      process(inputs, outputs, params) {
        if (this.stopped) return false;
        const o0 = outputs[0][0], o1 = outputs[0][1];
        if (!this.dsp.p) { o0.fill(0); if (o1) o1.fill(0); return true; }
        const tg = { rpm: params.rpm[0], load: params.load[0], thr: params.throttle[0], cut: params.cut[0], ext: params.ext[0], boost: params.boost[0] };
        for (let i = 0; i < o0.length; i++) { o0[i] = this.dsp.tick(tg); if (o1) o1[i] = this.dsp.dryOut; }
        return true;
      }
    }
    registerProcessor('engine-sim', EngineProc);
  }
  return EngineDSP;
}
