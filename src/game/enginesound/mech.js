/*! Parts marked [FO] are adapted from firing-order (https://github.com/Meenic/firing-order)
 * MIT License, Copyright (c) 2026 Meenic
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 * THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// Mechanism-faithful engine sound ("機構版"). Selected in settings; the classic model stays in worklet.js.
//   gas cycle per chamber (slider-crank or Wankel volume, Wiebe heat release, compressible valve/port flow)
//   -> the exhaust valve's volume velocity drives a pipe network built like the real exhaust:
//      primaries -> collectors -> (turbine / wastegate) -> crossover (H/X) -> muffler chamber -> tailpipe(s)
//      every pipe is a two-way delay line at the hot-gas speed of sound; junctions scatter by cross-section area
//   -> each tailpipe radiates (dU/dt) to its own side of a stereo microphone
//   turbo: Greitzer surge model of compressor + charge-air plenum; blow-off valve opens on pressure, not on pedal speed
// Self-contained: stringified and loaded from a Blob, so nothing outside this function may be referenced.
export function mechWorkletMain() {
  const TAU = Math.PI * 2, D2R = Math.PI / 180;
  const R = 287, CV = 718, CP = 1005, G1 = 0.4, PATM = 101325, TATM = 300;
  const RAND_MOD = 2147483647;
  const randomStream = (start) => {
    let seed = start;
    return {
      reset() { seed = start; },
      next() { seed = (seed * 16807) % RAND_MOD; return seed / RAND_MOD; },
    };
  };
  // Exponentiate the same multiplier at 1/3-period intervals once (the
  // constants below); modular multiplication uses chunks safe in Number.
  const seedProduct = (seed, factor) =>
    (((seed >>> 16) * factor % RAND_MOD) * 65536 + (seed & 65535) * factor) % RAND_MOD;
  const gauss = (rnd) => (rnd() + rnd() + rnd() - 1.5) * 1.15;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  // root of an increasing g on [lo, hi] with g(lo) <= 0 <= g(hi): Illinois (regula falsi) — same answer as bisection in ~1/4 of the evaluations
  const root = (g, lo, hi, glo, ghi, tol, work) => {
    let side = 0, m = hi;
    for (let it = 0; it < 40; it++) {
      m = ghi - glo > 0 ? (lo * ghi - hi * glo) / (ghi - glo) : 0.5 * (lo + hi);
      if (!(m > lo && m < hi)) m = 0.5 * (lo + hi);
      const gm = g(m, work);
      if (Math.abs(gm) < tol || hi - lo < tol) break;
      if (gm > 0) { hi = m; ghi = gm; if (side === 1) glo *= 0.5; side = 1; } else { lo = m; glo = gm; if (side === -1) ghi *= 0.5; side = -1; }
    }
    return m;
  };
  // turbulent flow noise of a jet through a gap (valve, throttle plate): broadband, peak at the Strouhal frequency
  //   f_peak = St v / D (St ~ 0.2),  p' ~ Cf * (rho v^2 / 2) * (v / c)^0.5  (sound power ~ v^5: measured duct flow-noise laws give v^4.5..v^5.5)
  const turb = (st, v, D, rho, c, sr, Cf, rnd, receiverSpeed) => {
    if (!(v > 0.5)) return 0;
    const fc = clamp(0.2 * v / Math.max(1e-3, D), 150, 0.4 * sr), Q = 0.7;
    const g = Math.tan(Math.PI * fc / sr), k = 1 / Q, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const x = (rnd() * 2 - 1) * 1.732, v3 = x - st.i2, v1 = a1 * st.i1 + a2 * v3, v2 = st.i2 + a2 * st.i1 + a3 * v3;
    st.i1 = 2 * v1 - st.i1; st.i2 = 2 * v2 - st.i2;
    // At a compact valve, scale the force by transported momentum
    // (rho * |U| * v) and the pressure by receiver area. Other paths
    // keep their original pressure law, including throttle/tail noise.
    return k * v1 / Math.sqrt(Math.PI * fc / (Q * sr)) * Cf * 0.5 * rho * v * (receiverSpeed ?? v) * Math.sqrt(Math.min(1, v / c));
  };

  class Delay {
    constructor(maxLen) { let n = 16; while (n < maxLen + 4) n *= 2; this.n = n; this.mask = n - 1; this.b = new Float32Array(n); this.w = 0; this.d = 2; }
    setD(d) { this.d = clamp(d, 1.5, this.n - 3); }
    read() { const p = this.w - this.d, i = Math.floor(p), b = this.b, m = this.mask, x = b[i & m]; return x + (b[(i + 1) & m] - x) * (p - i); }
    write(x) { this.b[this.w & this.mask] = x; if (++this.w > 1e9) this.w = (this.w & this.mask) + this.n; }
  }
  // Finite-amplitude wave line [FO: loud peaks travel faster]. A crest runs ahead of a trough by the simple-wave speed
  // 1 + (g+1)/(g-1) ((1 + p/P0)^((g-1)/2g) - 1), so fronts steepen into shocks: the rasp of a loud exhaust. Every sample is
  // written at its own arrival time; where samples overtake each other, the upper branch of the running integral of p is
  // the weak-shock (equal area) solution. Reading takes the mean over one sample, so the line never amplifies.
  // test/mech-shock.mjs compares it with the exact solution.
  class ShockLine {
    constructor(maxLen) {
      let n = 16; while (n < maxLen * 1.8 + 8) n *= 2;
      this.b = new Float64Array(n).fill(-Infinity); this.b[0] = this.b[1] = 0; this.mask = n - 1; this.max = n - 4;
      this.w = 0; this.d = 2; this.t0 = 1; this.p0 = 0; this.M = 0; this.last = 0;
    }
    setD(d) { this.d = d; }
    read() {
      const i = this.w & this.mask, v = this.b[i];
      if (v === -Infinity) return 0;
      const y = v - this.last; this.last = v; this.b[i] = -Infinity; return y;
    }
    write(p) {
      let x = p / PATM; if (x < -0.45) x = -0.45; else if (x > 4) x = 4;
      let d = this.d * (1 + 0.435 * x) / (1 + 1.305 * x); if (d < 2) d = 2; else if (d > this.max) d = this.max;   // the speed law above as a quotient, g = 1.35
      const t0 = this.t0, t1 = this.w + d - 0.5, dt = t1 - t0, p0 = this.p0, k2 = dt === 0 ? 0 : 0.5 * (p - p0) / dt, M0 = this.M, b = this.b, m = this.mask;
      if (dt > 0) for (let k = Math.floor(t0) + 1; k <= t1; k++) { const a = k - t0, v = M0 + a * (p0 + k2 * a), i = k & m; if (v > b[i]) b[i] = v; }
      else for (let k = Math.ceil(t0) - 1; k >= t1; k--) { const a = k - t0, v = M0 + a * (p0 + k2 * a), i = k & m; if (v > b[i]) b[i] = v; }
      this.M = M0 + dt * 0.5 * (p0 + p); this.t0 = t1; this.p0 = p; this.w++;
      if (this.w > 1e9 || this.M > 1e13 || this.M < -1e13) {   // keep both counters small: shift time and integral
        const k = this.w & ~this.mask, M = this.M; for (let i = 0; i <= m; i++) b[i] -= M;
        this.w -= k; this.t0 -= k; this.last -= M; this.M = 0;
      }
    }
  }
  class Biquad {
    constructor(type, f, q, sr) { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q, sr); }
    set(type, f, q, sr) {
      const w = TAU * Math.min(f, sr * 0.45) / sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
      let b0, b1, b2;
      if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = a; b1 = 0; b2 = -a; }
      const a0 = 1 + a; this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - a) / a0;
    }
    run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
  }
  const gas = (V, p = PATM, T = TATM) => ({ V, m: p * V / (R * T), E: p * V / G1 });
  const pres = (g) => G1 * g.E / g.V;
  const temp = (g) => g.E / (g.m * CV);
  // Compressible nozzle: (mass flow / area)^2 = p_up * rho_up * nozzle(x),  x = 1 - p_down / p_up, gamma = 1.4 as in the chambers
  //   exact: 2g/(g-1) * (r^(2/g) - r^((g+1)/g)), r = 1 - x, up to the critical drop XCRIT; a sonic throat passes no more beyond it
  //   Quartic with the exact first two series terms, and the exact value and zero slope at XCRIT: flow within 0.01 % of the exact law, no pow.
  const XCRIT = 0.47171821228282584, NZ1 = -1.0714285714285714, NZ2 = -0.005867267384910171, NZ3 = 0.035110140363908915;
  const nozzle = (x) => { if (x > XCRIT) x = XCRIT; return 2 * x * (1 + x * (NZ1 + x * (NZ2 + x * NZ3))); };
  function flow(a, b, A, dt, resA, resB) {
    if (A <= 0) return 0;
    const pa = resA ? resA.p : pres(a), pb = resB ? resB.p : pres(b);
    const dp = pa - pb; if (dp === 0) return 0;
    const pu = dp > 0 ? pa : pb, Tu = dp > 0 ? (resA ? resA.T : temp(a)) : (resB ? resB.T : temp(b));
    let dm = 0.62 * A * pu * Math.sqrt(nozzle(Math.abs(dp) / pu) / (R * Tu)) * dt * Math.sign(dp);
    const ka = resA ? 0 : pa / a.m, kb = resB ? 0 : pb / b.m;
    const lim = 0.45 * Math.abs(dp) / Math.max(1e-9, ka + kb);
    if (Math.abs(dm) > lim) dm = Math.sign(dm) * lim;
    const e = dm * CP * Tu;
    if (!resA) { a.m -= dm; a.E -= e; }
    if (!resB) { b.m += dm; b.E += e; }
    return dm;
  }
  const floorGas = (g) => { if (g.m < 1e-7) g.m = 1e-7; if (g.E < g.m * CV * 150) g.E = g.m * CV * 150; };

  // A valve solve can evaluate a pressure many times, but the chamber gas
  // and opening do not change until the final mass commits. Snapshot only
  // open rows, in original chamber order, into preset-owned scratch.
  const valveWork = (N) => ({
    count: 0, area: 0, base: 0, T: 0, s: 0, pin2: 0, Z: 0, sr: 0, dt: 0,
    rows: Array.from({ length: N }, () => ({ cy: null, pc: 0, flux: 0, cap: 0, area: 0 })),
  });
  // Set w.T (gas on the pipe side) before staging.
  const stageValves = (w, chambers, intake) => {
    let n = 0, A = 0;
    w.s = 1 / Math.sqrt(R * w.T);
    for (const cy of chambers) {
      const a = intake ? cy.aIn : cy.Aex;
      if (!(a > 0)) {
        if (intake) cy.dmi = 0; else cy.dm = 0;
        continue;
      }
      const x = w.rows[n++], g = cy.g;
      const pc = pres(g);
      x.cy = cy; x.pc = pc; x.area = 0.62 * a; x.flux = x.area * pc / Math.sqrt(R * temp(g));
      x.cap = pc / g.m; A += a;
    }
    w.count = n; w.area = A;
  };
  const exhaustValveU = (p, w, store) => {
    const pp = w.base + p, r = pp / (R * w.T);
    let u = 0;
    for (let k = 0; k < w.count; k++) {
      const x = w.rows[k], dp = x.pc - pp;
      let m = dp >= 0
        ? x.flux * Math.sqrt(nozzle(dp / x.pc))
        : -x.area * pp * w.s * Math.sqrt(nozzle(-dp / pp));
      const lim = 0.45 * Math.abs(dp) / x.cap * w.sr;
      if (Math.abs(m) > lim) m = Math.sign(m) * lim;
      if (store) x.cy.dm = m * w.dt;
      u += m / r;
    }
    return u;
  };
  const intakeValveM = (p, w, store) => {
    const pr = Math.max(0.05 * PATM, w.base + p);
    let m = 0;
    for (let k = 0; k < w.count; k++) {
      const x = w.rows[k], dp = pr - x.pc;
      let mm = dp >= 0
        ? x.area * pr * w.s * Math.sqrt(nozzle(dp / pr))
        : -x.flux * Math.sqrt(nozzle(-dp / x.pc));
      const lim = 0.45 * Math.abs(dp) / x.cap * w.sr;
      if (Math.abs(mm) > lim) mm = Math.sign(mm) * lim;
      if (store) x.cy.dmi = mm * w.dt;
      m += mm;
    }
    return m;
  };
  const exhaustValveResidual = (p, w) => p - w.pin2 - w.Z * exhaustValveU(p, w, false);
  const intakeValveResidual = (p, w) => p - w.pin2 + w.Z * intakeValveM(p, w, false) / (Math.max(0.05 * PATM, w.base + p) / (R * w.T));

  // ---- pipe: forward (a->b) and backward (b->a) travelling pressure waves
  class Pipe {
    constructor(spec, sr) {
      this.L = spec.L; this.d = spec.d; this.A = Math.PI * spec.d * spec.d / 4; this.zone = spec.zone || 'p';
      const maxD = spec.L / 190 * sr + 4, Line = spec.shock && (this.zone === 't' ? spec.L >= 0.9 : spec.L >= 0.12) ? ShockLine : Delay;   // behind the silencer the waves are too weak to steepen
      this.f = new Line(maxD); this.b = new Line(maxD);
      this.g = Math.exp(-(spec.loss ?? 0.05) * spec.L);                 // wall friction per pass
      this.k = 1 - Math.exp(-TAU * (spec.fc ?? 6000) / sr);              // HF loss per pass (absorption in a muffler)
      this.lf = 0; this.lb = 0; this.inA = 0; this.inB = 0; this.mf = 0; this.mb = 0; this.u = 0;
      this.dyn = spec.throttle ? 'thr' : spec.valve || null; this.A0 = this.A;
    }
    // mean flow u convects the waves: forward travels at c+u, backward at c-u  (u from the mean of the travelling waves)
    setC(c, sr, rhoMean, convect) {
      this.c = c; this.u = convect ? clamp((this.mf - this.mb) / (rhoMean * c), -0.3 * c, 0.3 * c) : 0;
      this.f.setD(this.L / (c + this.u) * sr); this.b.setD(this.L / (c - this.u) * sr);
    }
    arrive(km) { this.lf += (this.f.read() - this.lf) * this.k; this.lb += (this.b.read() - this.lb) * this.k; this.inB = this.lf * this.g; this.inA = this.lb * this.g; this.mf += (this.lf - this.mf) * km; this.mb += (this.lb - this.mb) * km; }
  }

  // Fixed-temperature upstream observation path. A constant-delay ring
  // avoids the moving-delay calculation/modulo of the hot exhaust pipes.
  class InletTap {
    constructor(samples) {
      let capacity = 8;
      const last = Math.ceil(samples);
      while (capacity <= last) capacity *= 2;
      this.b = new Float32Array(capacity);
      this.mask = capacity - 1; this.cursor = 0;
      this.last = last; this.frac = last - samples;
    }
    read() {
      const i = this.cursor - this.last;
      const a = this.b[i & this.mask];
      return a + (this.b[(i + 1) & this.mask] - a) * this.frac;
    }
    write(x) {
      this.b[this.cursor] = x;
      this.cursor = (this.cursor + 1) & this.mask;
    }
  }
  class InletPipe {
    constructor(spec, sr) {
      const c = Math.sqrt(1.4 * R * TATM);
      this.A = Math.PI * spec.d * spec.d / 4;
      this.g = Math.exp(-(spec.loss ?? 0.05) * spec.L);
      this.k = 1 - Math.exp(-TAU * (spec.fc ?? 6000) / sr);
      const d = Math.max(1.5,spec.L / c * sr);
      this.f = new InletTap(d); this.b = new InletTap(d);
      this.lf = this.lb = this.inA = this.inB = 0;
    }
    arrive() {
      this.lf += (this.f.read() - this.lf) * this.k;
      this.lb += (this.b.read() - this.lb) * this.k;
      this.inB = this.lf * this.g; this.inA = this.lb * this.g;
    }
  }

  // The phased profiles using this helper have non-wrapping IVC/EVO in (0,720).
  // Compare against the previous edge too: a moving cam can otherwise
  // skip or repeat an event. A crank wrap cannot reach either edge in one tick.
  // A stationary crank before starter engagement crosses no edges, including at 0 degrees.
  const passed = (prev, th, a) => prev >= 0 && (prev < th ? prev < a && th >= a : prev > th && (prev < a || th >= a));
  const pin = (pe) => pe.end === 'a' ? pe.p.inA : pe.p.inB;
  const camCrossed = (prev, th, oldEdge, edge) => prev >= 0 && prev < oldEdge && th >= edge;

  // Resolve automatic cylinder-sourced afterfire positions from the exhaust
  // circuit only. A shared intake is not a path to the other tailpipe.
  // The original anchor remains the choice in any connected circuit.
  const bindAfterfire = (spec, nodes, valves, sharedIn, sharedOut) => {
    for (const n of valves) { n.afterfireIn = sharedIn || n; n.afterfireOut = sharedOut || n; }
    if (!spec.some(n => n.afterfireSite && !n.name)) return;
    const pipes = n => n.ports ?? (n.at ? [n.at] : [...n.up, n.down]);
    const parent = new Map();
    const component = id => {
      while (parent.has(id)) id = parent.get(id);
      return id;
    };
    for (const n of spec) {
      const ends = pipes(n), root = component(ends[0][0]);
      for (const [id] of ends) {
        const other = component(id);
        if (root !== other) parent.set(other, root);
      }
    }
    const anchors = new Map();
    for (let i = 0; i < spec.length; i++) {
      const n = spec[i], role = n.afterfireSite;
      if (!role && n.name !== 'mufIn' && n.name !== 'mufOut') continue;
      const root = component(pipes(n)[0][0]), entry = anchors.get(root) ?? {};
      const target = nodes[i];
      if (role === 'in' || n.name === 'mufIn') { if (!entry.in || target === sharedIn) entry.in = target; }
      if (role === 'out' || n.name === 'mufOut') { if (!entry.out || target === sharedOut) entry.out = target; }
      anchors.set(root, entry);
    }
    let v = 0;
    for (const n of spec) {
      if (n.t !== 'valve') continue;
      const valve = valves[v++], entry = anchors.get(component(n.at[0]));
      valve.afterfireIn = entry?.in ?? valve;
      valve.afterfireOut = entry?.out ?? valve;
    }
  };

  // Offset reduction starter on a cold engine [FO]: battery, armature, pinion slack and the crank it turns; it is heard through
  // the teeth of the ring gear, the reduction gear and the housings. litres / inertia of the engine set its size and pitch.
  class Starter {
    constructor(sr, litres, J, cr, idle) {
      this.sr = sr; this.dt = 1 / sr; this.J = J; this.idle = idle * TAU / 60;
      const each = litres / 4, compact = this.compact = clamp(3 - litres, 0, 1), heavy = this.heavy = clamp((litres - 3) / 3, 0, 1);
      this.ring = Math.round(114 * clamp(Math.pow(litres / 3, 0.2), 0.7, 1.6)); const pinion = Math.round(clamp(10 * Math.sqrt(0.5 / each), 8, 13));
      this.ratio = this.ring / pinion * 4.4 * (1 + 0.25 * compact); this.size = Math.pow(litres / 3, 0.67) * Math.sqrt(cr / 8.8) * (1 + 0.35 * compact);
      this.drag0 = 0.55e5 * litres * 1e-3 / (4 * Math.PI); this.need = 1.5 - 0.7 * compact;
      const f = clamp(Math.pow(0.2 / J, 0.42), 0.6, 1.4);
      this.block = new Biquad('bp', 550 * f, 9, sr); this.bell = new Biquad('bp', 1110 * f, 8, sr); this.cover = new Biquad('bp', 2600 * f, 3, sr); this.shell = new Biquad('bp', 330 * f, 4, sr);
      this.t = this.turns = this.w = this.cur = this.load = this.force = this.over = this.tap = this.knock = this.blow = this.song = this.wander = this.release = 0;
      this.twist = -0.002; this.hit = 0; this.om = 0; this.since = -1; this.on = true; this.takeover = 0;
      this.teeth = [{ ph: 0, d: 1 }, { ph: 0, d: 1 }];
    }
    mesh(k, hz, rnd) { const t = this.teeth[k]; t.ph += hz * this.dt; if (t.ph >= 1) { t.ph -= Math.floor(t.ph); t.d = 1 + 0.48 * (2 * rnd() - 1); } const e = Math.abs(t.ph - 0.5); return t.d * (Math.max(0, 1 - 13 * e) + 0.35 * Math.max(0, 1 - 16 * (0.5 - e))) - 0.099; }
    // gas torque in, crank speed [rad/s] out; since >= 0 from the first burn on
    turn(gasTorque) {
      const dt = this.dt, prev = this.t; this.t += dt;
      if (prev === 0) this.hit = 0.63; if (prev < 0.018 && this.t >= 0.018) this.hit = 1.75;
      const key = this.since < 0 || (this.since < 0.12 || this.om < 0.7 * this.idle), on = key && this.t >= 0.038;
      if (this.on && !on && this.t > 0.05) this.release = 0.037; this.on = on;
      if (this.release > 0 && (this.release -= dt) <= 0) this.hit = 0.14;
      const k = 0.011 * clamp(this.cur / (40 + this.cur) + 0.16, 0.2, 1), v = 12.6 - this.cur * 0.015;
      this.cur = Math.max(0, this.cur + ((on ? v - k * this.w : 0) - 0.014 * this.cur) * dt / 0.000032);
      const slip = this.w / this.ratio - this.om; this.over += ((on || this.release > 0 ? clamp(-slip / 30, 0, 1) : 0) - this.over) * dt * 250;
      this.twist = on ? Math.max(-0.002, this.twist + slip * dt) : -0.002;
      if (this.twist > 0 && this.load === 0 && slip > 0) this.tap = 0.83 * Math.min(2.5, slip);
      this.load = this.twist > 0 ? Math.max(0, 36000 * this.twist + 36 * slip) : 0;
      this.w = Math.max(0, this.w + (k * this.cur - 0.00028 * this.w - 0.045 - this.load / (0.84 * this.ratio * this.size)) * dt / (0.000123 * (1 + 0.8 * this.compact)));
      this.om = Math.max(0, this.om + (this.load + clamp(gasTorque, -400, 400) - this.drag0 * Math.min(1, this.om * 2)) / this.J * dt); this.turns += this.om * dt / TAU;
      if (this.since >= 0) this.since += dt; else if (this.turns > this.need) this.since = 0;
      return this.om;
    }
    sound(rnd, r96) {
      const n = () => (2 * rnd() - 1) * r96, dt = this.dt, tooth = this.mesh(0, this.om * this.ring / TAU, rnd), gear = this.mesh(1, this.w * 10 / TAU, rnd), strain = this.load / (100 * this.size), C = this.compact, H = this.heavy;
      this.force += (strain - this.force) * dt * (this.force < strain ? 1100 : 125 - 80 * H);
      const roll = this.w / 1200; this.tap -= this.tap * dt * 310; this.knock += (this.tap - this.knock) * dt * 1500; this.hit -= this.hit * dt * 71; this.blow += (this.hit - this.blow) * dt * 1500;
      const mesh = 1.05 * this.blow * (1 - 0.84 * C + 2.2 * H) * (n() + 0.15), hit = mesh + (0.6 - 0.5 * C) * this.knock * (n() + 0.42), rub = n() * (0.2 + Math.abs(tooth) + Math.abs(gear));
      const x = this.force * (0.52 * tooth + 0.69 * rub) + 0.15 * roll * n() + (0.29 * this.force + this.cur / 4500 + 0.06 * roll) * gear + this.over * 0.13 * (tooth + rub);
      this.wander += (n() - this.wander) * dt * 60; this.song += this.w * 10 / TAU * 0.535 * (1 + 0.025 * this.wander) * dt; this.song -= Math.floor(this.song);
      const a = TAU * this.song, u = clamp((this.w - 300) / 500, 0, 1), tone = (0.1 + this.force) * u * u * (3 - 2 * u) * (0.45 * Math.sin(2 * a) + 0.08 * Math.sin(3 * a + 1) + 0.35 * Math.sin(4 * a + 2));
      const y = (2.8 - 2 * C) * this.block.run(x + hit) + (2.3 + 5 * C) * this.bell.run(x + hit) + (1 + 1.8 * H - 0.5 * C) * this.cover.run(x + hit - 0.5 * mesh);
      const soft = 1 - (0.6 * C + 0.6 * H) * (1 - clamp((this.t - 0.03) / 0.1, 0, 1));
      return 0.05 * soft * (y + this.shell.run(x + 1.5 * hit) + 0.1 * mesh + (0.09 + 0.79 * C) * x + C * tone);
    }
  }

  class EngineDSP {
    constructor(sr, seed = 22222) {
      this.sr = sr; this.p = null; this.s = { rpm: 900, load: 0, thr: 0, cut: 0 }; this.theta = 0;
      // Independent draw schedules per engine, not independent physics:
      // pressure, charge and heat still interact through the existing state.
      if (!(Number.isInteger(seed) && seed > 0 && seed < RAND_MOD)) seed = 22222;
      this.combRandom = randomStream(seed);
      this.flowRandom = randomStream(seedProduct(seed, 634005911));
      this.popRandom = randomStream(seedProduct(seed, 1513477735));
      this.mechRandom = randomStream(seedProduct(seedProduct(seed, 634005911), 48271));
    }

    setPreset(P) {
      this.p = P; const sr = this.sr;
      this.combRandom.reset(); this.flowRandom.reset(); this.popRandom.reset(); this.mechRandom.reset();
      const rnd = this.combRandom.next;
      const N = P.cyl;                                // chambers (rotary: rotors x 3 faces)
      const cyc = P.cycle;
      this.fire = new Float32Array(N);
      if (P.fire) for (let k = 0; k < N; k++) this.fire[k] = P.fire[k];
      else P.order.forEach((c, j) => { this.fire[c - 1] = j * cyc / N; });
      if (P.rotary) { this.Vd = P.faceVol; this.Vc = P.faceVol / (P.cr - 1); }
      else { this.Ap = Math.PI * P.bore * P.bore / 4; this.crk = P.stroke / 2; this.rod = P.rod || P.stroke * 1.65; this.Vd = this.Ap * P.stroke; this.Vc = this.Vd / (P.cr - 1); }
      // pipes and nodes
      // no two primaries or runners come out equally long [FO]
      const off = (id, sp, tol) => ({ ...sp, L: sp.L * (1 + tol * (2 * this.mechRandom.next() - 1)) });
      this.pipes = {}; for (const [id, sp] of Object.entries(P.topo.pipes)) this.pipes[id] = new Pipe({ shock: P.shock !== 0, ...(/^h\d/.test(id) ? off(id, sp, 0.004) : sp) }, sr);
      // intake side (optional): runners -> plenum -> throttle / airbox duct, open end radiates into the dry layer
      const it = P.itopo, ipre = (pe) => ['i_' + pe[0], pe[1]];
      if (it) for (const [id, sp] of Object.entries(it.pipes)) this.pipes['i_' + id] = new Pipe({ ...(/^r\d/.test(id) ? off(id, sp, 0.008) : sp), zone: 'i' }, sr);
      const allNodes = [...P.topo.nodes, ...(it ? it.nodes.map((n) => ({ ...n, intake: true, t: n.t === 'valve' ? 'ivalve' : n.t,
        at: n.at && ipre(n.at), ports: n.ports && n.ports.map(ipre) })) : [])];
      this.plist = Object.values(this.pipes);
      const pe = ([id, end]) => {
        const p = this.pipes[id];
        return { p, end, A: p.A, out: end === 'a' ? p.f : p.b };
      };
      this.compressorInlet = null;
      this.isgPlenum = null;
      this.mufIn = this.mufOut = null;
      this.nodes = allNodes.map((n) => {
        const o = { t: n.t, inj: 0 };
        if (n.t === 'valve' || n.t === 'ivalve') { o.port = pe(n.at); o.invReceiverArea = 1 / o.port.A; o.last = 0; o.pac = 0; o.rho = 0.4; o.c = 600; o.u = 0; o.tz = { i1: 0, i2: 0 }; }
        else if (n.t === 'junc') { o.ports = n.ports.map(pe); o.runners = !!n.plenum; }
        else if (n.t === 'turbine') { o.ups = n.up.map(pe); o.down = pe(n.down); o.pv = 0; o.At = n.At ?? 6e-4; o.Awg = n.Awg ?? 4.5e-4; o.Vv = n.Vv ?? 5e-4; o.gate = n.gate || null; o.q = 0; }
        else if (n.t === 'closed') o.port = pe(n.at);
        else if (n.t === 'open') { o.intake = !!n.intake; o.port = pe(n.at); o.pan = n.pan || 0; o.uPrev = 0; o.lr = 0; o.u = 0; o.dist = n.dist || 0; o.fl = o.h1 = o.h2 = o.h3 = 0; o.hissA = 0.022 * 2 * TAU * 0.18 * 575 / Math.sqrt(o.port.A / Math.PI); }
        if (n.name) this[n.name] = o;
        return o;
      });
      this.valves = this.nodes.filter((n) => n.t === 'valve');
      bindAfterfire(P.topo.nodes, this.nodes, this.valves, this.mufIn, this.mufOut);
      this.opens = this.nodes.filter((n) => n.t === 'open' && !n.intake);
      this.iopens = this.nodes.filter((n) => n.t === 'open' && n.intake);
      this.ivalves = this.nodes.filter((n) => n.t === 'ivalve');
      this.turbines = this.nodes.filter((n) => n.t === 'turbine');
      // Freeze routing, not gas state. Each pipe end has exactly one writer.
      // All incoming waves are latched before scatter, so node types can be
      // dispatched in groups without changing the sample or feedback order.
      this.scatterValves = [...this.valves, ...this.ivalves];
      this.junctions = this.nodes.filter((n) => n.t === 'junc');
      this.closedEnds = this.nodes.filter((n) => n.t === 'closed');
      this.openEnds = [...this.opens, ...this.iopens];
      this.dynPipes = this.plist.filter((pp) => pp.dyn); this.thrPipes = this.dynPipes.filter((pp) => pp.dyn === 'thr'); for (const pp of this.thrPipes) pp.tz = { i1: 0, i2: 0 };
      this.J = P.J ?? (0.05 + 0.06 * (this.Vd * N / (P.rotary ? 2 : 1)) * 1e3);   // crank + flywheel + clutch inertia [kg m^2] (estimate from displacement)
      this.dw = 0; this.Tld = 0; this.Wt = 0; this.inFlowLast = 0;
      this.mv = 0; this.egcv = 0; this.egcvCmd = 0; this.vvtOff = 0; this.Qex = 0;
      // chamber -> port node
      const portOf = new Int32Array(N); P.topo.ports.forEach((list, j) => list.forEach((c) => { portOf[c - 1] = j; }));
      // Every chamber starts with half a charge of fresh air (what mTrap below burns first): ambient at mid-stroke, moved
      // adiabatically to its own crank position, because the first step must not jump to another volume.
      const start = (V) => { const q = (this.Vc + this.Vd * 0.5) / V, h = Math.pow(q, G1); return gas(V, PATM * q * h, TATM * h); };
      const V0 = Float64Array.from(this.fire, (f) => this.volumeAt(((this.theta - f) % cyc + cyc) % cyc));
      this.cyl = Array.from({ length: N }, (_, k) => ({
        g: start(V0[k]), port: this.valves[portOf[k]], prevTh: -1, Q: 0, pendingQ: 0, xb: 0, burnStart: 0, burnDur: P.burnDur, mTrap: this.Vd * 0.4 * 1.2,
        scale: 1 + (rnd() - 0.5) * (P.cylVar ?? 0.08), lastV: V0[k], mb: 0, burnF: 1, unb: 0, nFire: 0, nWeak: 0, dil: 0,
      }));
      const camSet = (c) => ({ ivo: c.ivo, ivc: c.ivc, evo: c.evo, evc: c.evc, inA: c.inValveArea, exA: c.exValveArea, ivo2: c.ivo2, ivc2: c.ivc2, inA2: c.inValveArea2 || 0 });
      this.camLo = camSet(P.vtec ? { ...P, ...P.vtec.low } : P); this.camHi = P.vtec ? camSet({ ...P, ...P.vtec.high }) : null;
      this.vt = { cmd: 0, oil: 0, nSw: 0 }; this.ssvO = 0;
      if (it) { const iport = new Int32Array(N); it.ports.forEach((l, j) => l.forEach((c) => { iport[c - 1] = j; })); this.cyl.forEach((cy, k) => { cy.iv = this.ivalves[iport[k]]; }); }
      for (const cy of this.cyl) { cy.ci = this.camLo; cy.ce = this.camLo; cy.dmi = 0; }
      this.valveWork = valveWork(N);
      this.man = { p: PATM * 0.35, T: 310 };
      this.heat = 0.3; this.ovT = this.stockCoastT = 0; this.voices = [];
      this.ov = Object.assign({ mode: 'crackle', time: 0.8, rate: 0.6, cool: 1.0, crack: 0.6, bang: 0.4, soft: 0.4, retard: 50, bov: 'atm' }, P.ov || {});
      this.inLP = new Biquad('lp', 900, 0.707, sr); this.inHP = new Biquad('hp', 60, 0.707, sr);
      this.inNz = new Biquad('bp', 1400, 0.7, sr);
      // [FO] wall heat grows with gas pressure and piston speed; plenum volume; hiss at the pipe ends; what the block adds
      const Ap = P.rotary ? Math.PI * Math.pow(4 * this.Vd / Math.PI, 2 / 3) / 4 : this.Ap;
      this.hWall = P.wallLoss === 0 ? 0 : 0.33 / 0.4 * 2.2 * 1500 * Ap * (P.walls ?? 1);
      this.Vpl = P.plenumVol ?? 3e-3; this.Vswept = this.Vd * N / (P.rotary ? 3 : 1); this.perRev = P.rotary ? 1 / 60 : 1 / 120;
      const lp1 = (f) => 1 - Math.exp(-TAU * f / sr), red0 = P.redline || 9000;
      this.kHiss = [lp1(1200), lp1(3200), lp1(260), lp1(3500), lp1(1600)]; this.r96 = Math.sqrt(sr / 96000);
      this.QexRef = this.Vswept * 0.7 * red0 * this.perRev * 1100 / 330 * (P.turbo ? 1.6 : 0.95); this.pull = 0; this.calm = 0.44; this.warm = P.warm ?? 1;
      const bk = P.block || [850, 1900, 3600];
      this.res = [new Biquad('bp', bk[0], 2.2, sr), new Biquad('bp', bk[1], 3, sr), new Biquad('bp', bk[2], 3, sr)];
      this.kKnock = lp1(700); this.kTick = lp1(5500); this.kMech = lp1(9000); this.knockLP = this.tickLP = this.mechLP = this.tick0 = this.clunk = 0;
      this.tw = this.tv = 0; this.boot = null; this.dead = false; this.born = 0; this.hush = 1;
      this.jet = [new Biquad('bp', 1500, 0.7, sr), new Biquad('bp', 1500, 0.7, sr)];
      this.outLP = [new Biquad('lp', 8000, 0.707, sr), new Biquad('lp', 8000, 0.707, sr)];
      this.micD = [new Delay(0.004 * sr), new Delay(0.004 * sr)];
      // turbo(s): Greitzer compressor/plenum, wheel speed, wastegate, blow-off valve
      this.referenceFlow = !!P.comp?.referenceFlow;
      // Fixed units for this model: phi = axial velocity / U_ref;
      // psi = gauge pressure / (rho_inlet * U_ref^2 / 2). Neither
      // conversion factor changes when the modeled shaft slows.
      this.chargeHeadPa = this.referenceFlow ? 0.5 * PATM / (R * TATM) * P.comp.Utip ** 2 : PATM;
      if (P.turbo && P.comp) {   // Helmholtz frequency of compressor duct + charge-air volume, Greitzer B from tip speed
        const C = P.comp, cA = Math.sqrt(1.4 * R * 330), Ac = Math.PI * C.d * C.d / 4;
        // Series flow inertance sums L/A; the downstream volumes provide
        // charge compliance. These are equivalent network dimensions,
        // not measurements of a fitted intercooler or the actual car.
        const area = (p) => Math.PI * p.d * p.d / 4;
        const pipes = C.useChargeGeometry && it?.pipes;
        const L = pipes ? [pipes.cm, pipes.ic, pipes.cp].reduce((n, p) => n + p.L * Ac / area(p), 0) : C.L;
        const V = pipes ? [pipes.ic, pipes.cp].reduce((n, p) => n + p.L * area(p), 0) : C.V;
        this.wH = cA * Math.sqrt(Ac / (V * L)); this.B0 = C.Utip / (2 * this.wH * L);
      } else { this.wH = TAU * (P.helmholtz ?? 11); this.B0 = P.greitzerB ?? 1.5; }
      const inletBuild = P.comp?.inletBuild;
      const areaIn = this.compressorInlet?.ports.reduce((a, p) => a + p.p.A, 0);
      const inducerArea = P.comp ? Math.PI * P.comp.d * P.comp.d / 4 : 0;
      const sourceAdmittance = inletBuild && areaIn ? areaIn / (PATM / (R * TATM) * Math.sqrt(1.4 * R * TATM)) : 0;
      // A separate linear observer of the same upstream tract. The
      // one-way linearization prevents the acoustic estimate from driving
      // the nonlinear cylinder model; compressor dynamics remain coupled
      // through their own signed flow and plenum state.
      // The inlet radiation is strongly low passed; use a 22–24 kHz
      // observer for both modes without reducing the gas/exhaust sample rate.
      const rate = sr >= 32000 ? sr / 2 : sr, divided = rate !== sr;
      this.inletProbe = sourceAdmittance ? {
        pipes: ['tb', 'ab', 'sn'].map(k => new InletPipe(it.pipes[k],rate)),
        lr: 0, u: 0, prevU: 0, dc: 0, body: 0, tail: 0, tailSamples: Math.ceil(rate * 0.15), rate, divided, phase: 0, pending: 0, rendered: 0, previous: 0,
      } : null;
      if (this.inletProbe) {
        const c = Math.sqrt(1.4 * R * TATM), rho = PATM / (R * TATM);
        const [tb,ab,sn] = this.inletProbe.pipes;
        this.inletProbe.area1 = 2 / (tb.A + ab.A);
        this.inletProbe.area2 = 2 / (ab.A + sn.A);
        this.inletProbe.z = rho * c / sn.A;
        this.inletProbe.endK = 1 - Math.exp(-0.35 * c / (Math.sqrt(sn.A / Math.PI) * rate));
        this.inletProbe.bodyK = 1 - Math.exp(-TAU * (P.intakeLP ?? 5000) / rate);
      }
      const startU = 0.3;
      this.tc = P.turbo ? { phi: this.referenceFlow ? 0.3 * startU : 0.3,
        psi: this.referenceFlow ? 0.3 * startU * startU : 0.3, U: startU, bov: 0, wg: 0, wh: 0, charge: 0, surgeAir: 0, reliefAir: 0, sourceAdmittance, inducerFlowUnit: inducerArea * (P.comp?.Utip ?? 400), qAcMean: 0, pathFlow: 0, pathPressure: 0, plate: 0, plateIir: P.comp?.plateTau ? 1 - Math.exp(-1 / (P.comp.plateTau * sr)) : 0, nzBP: new Biquad('bp', 3200, 0.6, sr), bovBP: new Biquad('bp', 2600, 0.5, sr), surgeBP: new Biquad('bp', 1250, 0.54, sr), revLP: 0, revAir: 0, revAtk: 1 - Math.exp(-1 / (0.0035 * sr)), revRel: 1 - Math.exp(-1 / (0.011 * sr)) } : null;
      // Coefficients constant for this engine preset and audio sample rate.
      this.kGas = 1 - Math.exp(-TAU * 3 / sr);
      this.kPipe = 1 - Math.exp(-TAU * 4 / sr);
      this.kThrottleFlow = 1 - Math.exp(-TAU * 50 / sr);
      this.kIntakeBody = P.intakeLP ? 1 - Math.exp(-TAU * P.intakeLP / sr) : 0;
      this.cTick = 0; this.lg = 1; this.ms = 0.01; this.bad = 0;
      this.out = [0, 0]; this.dryOut = this.inletOut = this.isgOut = this.isgPressure = 0;
      this.updC(1);
    }
    updC(heat) {
      const P = this.p, sr = this.sr, h = clamp(heat, 0, 1.2);
      const Tp = (P.Tex ?? 1) * (620 + 480 * h), Ts = 0.82 * Tp, Tt = 380 + 260 * h * (P.Tex ?? 1);
      this.T = { p: Tp, s: Ts, t: Tt, i: 320 };
      for (const pp of this.plist) { const Tz = this.T[pp.zone]; pp.setC(Math.sqrt(1.4 * R * Tz), sr, PATM / (R * Tz) * (pp.zone === 's' || pp.zone === 't' ? Tp / Tz : 1), P.convect !== false); }   // waves carry volume velocity; the cooled gas downstream moves slower (mass is conserved)
      this.cP = Math.sqrt(1.4 * R * Tp);
      // Terminal impedance uses the port's preset area (not the moving
      // pipe area). Only the thermal update changes its coefficients.
      for (const n of this.opens) this.updateOutlet(n);
      for (const n of this.iopens) this.updateOutlet(n);
    }
    updateOutlet(n) {
      const Tn = n.intake ? this.T.i : this.T.t, A = n.port.A, sr = this.sr;
      n.openK = 1 - Math.exp(-TAU * (0.35 * Tn / 300 * 343 / (TAU * Math.sqrt(A / Math.PI))) / sr);
      n.openZ = (PATM / (R * Tn)) * Math.sqrt(1.4 * R * Tn) / A;
    }
    volumeAt(th) {
      if (this.p.rotary) return this.Vc + this.Vd * 0.5 * (1 - Math.cos(TAU * th / 540));   // Wankel face: smooth, no con-rod
      const a = (this.p.cycle === 720 ? th : th * 2) * D2R, r = this.crk, l = this.rod, co = Math.cos(a);
      return this.Vc + this.Ap * (r * (1 - co) + l - Math.sqrt(l * l - r * r * (1 - co * co)));
    }
    // port/valve open fraction: poppet valve (fuller than sin^2: a cam holds the valve open longer [FO]) or Wankel port (the apex seal uncovers it: fast ramp, flat top)
    open(th, o, c) {
      const cyc = this.p.cycle; let u = th - o, d = c - o; if (u < 0) u += cyc; if (d < 0) d += cyc;
      if (u >= d) return 0;
      if (this.p.rotary) { const r = this.p.portRamp || 18; return Math.min(1, u / r, (d - u) / r); }
      const q = Math.pow(Math.sin(Math.PI * u / d), 2);
      return q * (1.35 - 0.35 * q);
    }
    pop(st) { if (this.p) this.afterfire(this.mufIn || this.valves[0], st, 1); }   // request from the game (e.g. a shift)
    afterfire(node, st, type) {
      if (this.onPop && (type === 1 || st > 0.75) && !(this.popGate > 0)) { this.onPop(Math.min(1, st)); this.popGate = 0.06 * this.sr; }
      const T = (type === 0 ? 0.0010 : type === 1 ? 0.0022 : 0.0034) * (0.75 + 0.5 * this.popRandom.next()) * this.sr;
      // fuel that went out unburnt before this bang makes it bigger, and burns up in it [FO]
      const bank = this.valves.find((n) => n === node || n.afterfireIn === node || n.afterfireOut === node), f = bank ? Math.min(4, bank.afterfireIn.fuel || 0) : 0;
      if (bank) bank.afterfireIn.fuel = f * 0.35;
      if (this.voices.length < 16) this.voices.push({ node, A: st * (0.85 + 0.12 * f), T, t: 0, type, env: 1, tail: 1, rise: 0, ke: Math.exp(-1 / T), kt: Math.exp(-0.25 / T), kr: Math.exp(-1 / (0.00012 * this.sr)) });
    }

    // From a standstill [FO]: the starter turns the engine against its own compression, a few turns later the first cylinders
    // fire, the revs flare up and settle; then (or as soon as the driver revs it) the game's own speed takes over.
    start() {
      const P = this.p;
      if (!P) return;
      this.boot = new Starter(this.sr, this.Vswept * 1e3, Math.max(0.08, this.J), P.cr, P.idle || 900);
      this.warm = this.born = this.Wt = this.dw = this.Tld = this.tw = this.tv = 0;
      this.dead = true; this.s.rpm = 0;
      for (const c of this.cyl) { c.Q = c.pendingQ = c.unb = 0; c.armed = false; }
    }
    startUp(tg, dt) {
      const b = this.boot, s = this.s, P = this.p, idle = P.idle || 900, w = b.turn(this.Wt * this.sr / Math.max(4, s.rpm / 60 * TAU + this.dw));
      // The physics can already be launching while the starter is still turning.
      // Hand off smoothly, even if the driver lifts again during that transition.
      if (tg.rpm > idle * 1.4 || b.takeover > 0) {
        b.takeover = Math.min(1, b.takeover + dt / 0.1);
        if (b.since < 0) b.since = 0;
      }
      if (b.since < 0) { s.rpm = w * 60 / TAU; s.thr = s.load = 0.02; return; }
      this.dead = false;
      const t = b.since, u = clamp(t / 0.14, 0, 1), goal = idle * (0.85 + 0.15 * u) * (1.18 + (P.startFlare ?? 0.35) * Math.exp(-Math.max(0, t - 0.28) / 0.55));
      const mix = Math.max(b.takeover, clamp((t - 0.7) / 0.9, 0, 1));
      if (b.rev === undefined) b.rev = s.rpm = w * 60 / TAU;
      b.rev += (Math.max(goal, tg.rpm > idle * 1.4 ? tg.rpm : 0) - b.rev) * dt * 9; b.om = Math.max(b.om, b.rev * TAU / 60);
      s.rpm = b.rev + (tg.rpm - b.rev) * mix * mix * (3 - 2 * mix); s.load = Math.max(s.load, 0.35 * (1 - clamp(t / 0.6, 0, 1))); s.thr = Math.max(s.thr, 0.12 * (1 - clamp(t / 0.6, 0, 1)));
      if (t > 1.7 || b.takeover === 1) this.boot = null;
    }

    phaseCams(v, rpmN, load, dt) {
      // Two independent first-order actuators shared across the banks.
      // Warm idle/light: little overlap. Mid load: earlier intake, later
      // exhaust. High rpm AND high load: reduce overlap again. Thresholds
      // and actuator lags are acoustic estimates, not calibration data.
      const mid = clamp((load - 0.15) / 0.35, 0, 1);
      const high = clamp((load - 0.65) / 0.35, 0, 1) * clamp((rpmN - 0.6) / 0.3, 0, 1);
      const ia = v.inAdvance * mid - v.highInRetard * high;
      const er = v.exRetard * mid - v.highExAdvance * high;
      const p = this.p, cam = this.camLo;
      cam.ivc += (p.ivc - ia - cam.ivc) * dt / 0.30;
      cam.ivo = p.ivo + (cam.ivc - p.ivc);
      cam.evo += (p.evo + er - cam.evo) * dt / 0.20;
      cam.evc = p.evc + (cam.evo - p.evo);
    }

    tick(tg) {
      const P = this.p, sr = this.sr, s = this.s, dt = 1 / sr;
      const rnd = this.combRandom.next, rndFlow = this.flowRandom.next, rndPop = this.popRandom.next, rndMech = this.mechRandom.next;
      if (this.popGate > 0) this.popGate--;
      const red = P.redline || 9000;
      if (!(tg.rpm < red * 1.35)) tg.rpm = red * 1.35;
      const rate = 48000 / sr, k = 0.006 * rate;
      s.rpm += (tg.rpm - s.rpm) * k; s.load += (tg.load - s.load) * k; s.thr += (tg.thr - s.thr) * k; s.cut = tg.cut;
      if (this.boot) this.startUp(tg, dt);
      const N = P.cyl, cyc = P.cycle, rpmN = Math.min(1.3, s.rpm / red);
      // crank speed is not constant: the gas torque of each firing accelerates the crank + flywheel (J), the car takes the mean
      // The game locks crank and wheels rigidly together; a real driveline is a spring, so the revs swing after a gear goes
      // in, on tip-in and on lift-off [FO: 3.6 + 0.9 gear Hz, damping 0.24].
      if (tg.gear > 0 && P.peakT) {
        const wn = TAU * (3.6 + 0.9 * tg.gear), T = P.peakT * (s.load - 0.12 * (1 - s.thr));
        this.tv += (T / this.J - wn * wn * this.tw - 0.48 * wn * this.tv) * dt; this.tw += this.tv * dt;
      } else { this.tw = 0; this.tv -= this.tv * Math.min(1, 40 * dt); }
      const w0 = Math.max(0, s.rpm / 60 * TAU + clamp(0.6 * this.tv, -0.035 * s.rpm / 9.55, 0.035 * s.rpm / 9.55));
      if (P.crankFluct !== false && w0 > 10) {
        const Tg = this.Wt * sr / (w0 + this.dw); this.Wt = 0;          // gas torque from p dV of all chambers this sample
        this.Tld += (Tg - this.Tld) * this.kGas;   // load torque = mean gas torque (speed set by the car)
        this.dw += ((Tg - this.Tld) / this.J - this.dw * 4) * dt;       // slow pull back to the commanded speed
        this.dw = clamp(this.dw, -0.25 * w0, 0.25 * w0);
      } else { this.dw = 0; this.Wt = 0; }
      const degPerS = (w0 + this.dw) / TAU * 360;                       // crank / eccentric-shaft deg per second
      this.theta = (this.theta + degPerS * dt) % cyc;
      // ---- turbo: wheel speed, compressor surge model, wastegate, BOV  (all from pressure state)
      const tc = this.tc; let boostG = 0;
      if (tc) {
        const b = tg.boost || 0, Ut = 0.3 + 0.7 * b;
        // The compressor map has a low-speed numerical floor, even when
        // the simulation has no stored boost. Gate transient energy with
        // real charge, allowing a short tail after the throttle closes.
        tc.charge += (clamp(b, 0, 1.5) - tc.charge) * dt / (b > tc.charge ? 0.055 : 0.14);
        tc.U += (Ut - tc.U) * dt / (Ut > tc.U ? 0.08 : (P.turboTau ?? 1.3));
        // In fixed reference coordinates wH*B0 = U_ref/(2 L);
        // wH/B0 = 2 a_charge^2 A/(U_ref V). Instantaneous shaft speed
        // shapes the map, not the length/area inertia or the gas volume.
        const U = Math.max(0.12, tc.U), B = this.referenceFlow ? this.B0 : this.B0 * U, wH = this.wH;
        const u2 = U * U;
        // Re-express the legacy constant-proxy operating curves in fixed
        // units: phi_ref = U*phi_old, psi_ref = U^2*psi_old. This preserves
        // settled orbits (including stability), but when U moves we now evolve
        // physical flow and head, rather than silently re-scaling the states.
        // For the map only, U^2 is the effective shaft fraction; neither U
        // nor U^2 is a measured turbo speed. The dry whine is still artistic.
        const mapSpeed = this.referenceFlow ? u2 : U;
        const W = 0.25, psi0 = 0.25, H = 0.36, x = tc.phi / (mapSpeed * W) - 1;
        const psiC = mapSpeed * mapSpeed * (psi0 + H * (1 + 1.5 * x - 0.5 * x * x * x));
        // Only the compressor sees the finite effective plate response.
        // Do not delay combustion, simulation throttle, or the intake valves.
        tc.plate += (s.thr - tc.plate) * tc.plateIir;
        const plate = tc.plateIir ? tc.plate : s.thr;
        const gThr = 0.04 + Math.pow(plate, 1.2) * (0.3 + 0.7 * rpmN);
        // The electric stock valve responds to a modeled lift/charge command,
        // not a manifold-vacuum diaphragm. Thresholds are not an OEM ECU map.
        let bovT = 0;
        if (P.ov && P.ov.bov !== 'flutter' && tc.psi > 0.12) {
          if (P.comp?.reliefControl === 'electric') {
            bovT = s.thr < 0.30 && tc.charge > 0.08 ? 1 : 0;
          } else {
            const dpB = tc.psi / (U * U * 0.9 + 1e-3) * 0.6 + (1 - plate) * 0.8;
            bovT = dpB > 0.75 ? 1 : 0;
          }
        }
        tc.bov += (bovT - tc.bov) * dt / (bovT ? 0.012 : 0.05);
        const gBov = 0.9 * tc.bov;
        const psiP = Math.max(0, tc.psi), phiT = (gThr + gBov) * Math.sqrt(psiP);
        tc.phi += dt * wH * B * (psiC - tc.psi);
        tc.psi += dt * wH / B * (tc.phi - phiT);
        // Original bounds expressed in the corresponding fixed units.
        // These are numerical guards, not a pressure cap used by the map.
        const fLim = this.referenceFlow ? U : 1, pLim = this.referenceFlow ? u2 : 1;
        tc.phi = clamp(tc.phi, -1.5 * fLim, 2 * fLim); tc.psi = clamp(tc.psi, -0.2 * pLim, 2 * pLim);
        tc.bovFlow = gBov * Math.sqrt(psiP);
        // Continue feeding the existing game heuristics their legacy input;
        // downstream acoustic source pressure uses the physical scale instead.
        const psiLegacy = this.referenceFlow ? tc.psi / u2 : tc.psi;
        boostG = Math.max(0, psiLegacy - 0.12 * U * U) * 1.1;
        tc.wg += ((psiLegacy > (P.wgOpen ?? 0.75) ? 1 : 0) - tc.wg) * dt / 0.08;
      }
      // manifold (behind the throttle plate)
      // [FO] the plenum fills through the plate and is emptied by the engine: slow at idle, quick at high revs; the faster the
      // engine turns against a shut plate, the deeper the vacuum
      const shut = 0.28 * clamp(Math.pow((P.idle || 900) / Math.max(300, s.rpm), 0.6), 0.65, 1.1);
      const pTarget = PATM * (shut + (0.98 - shut) * Math.pow(Math.max(s.thr, s.load * 0.9), 0.75)) * (1 + boostG * Math.min(1, s.thr * 1.5));
      this.man.p += (pTarget - this.man.p) * Math.min(1, dt * (3 + 0.85 * this.Vswept * s.rpm * this.perRev / this.Vpl + 130 * s.thr * s.thr));
      // overrun / exhaust heat
      const O = this.ov, ovOn = s.thr < 0.03 && s.rpm > (P.idle || 1200) * 1.6;
      this.ovT = ovOn ? this.ovT + dt : 0;
      // The stock warm-engine approximation commits to fuel cut after the
      // existing lift transient, but only at sustained, fully released
      // effective throttle. The input edge is separate from smoothed throttle
      // and the independent shift/limiter flag.
      let stockFuelOff = false;
      if (P.stockCoastFuelCut) {
        // Audio keeps rendering while the simulation is frozen. A hold
        // preserves the exact timer and its latched state, not the old DSP.
        if (!(tg.coastRelease < 0)) {
          if (!ovOn || !(tg.coastRelease > 0.5)) this.stockCoastT = 0;
          else if (s.cut <= 0.5 && this.stockCoastT < O.time) this.stockCoastT += dt;
        }
        stockFuelOff = this.stockCoastT >= O.time;
      }
      const fuelW = ovOn ? Math.exp(-this.ovT / (O.mode === 'cut' ? 0.12 : O.time)) : 0;
      const hT = s.cut > 0.5 ? this.heat : ovOn ? (O.mode === 'burble' ? 0.55 * fuelW : 0) : 0.2 + 0.8 * s.load * Math.min(1, 0.3 + rpmN);
      this.heat += (hT - this.heat) * dt / (hT > this.heat ? 0.8 : O.cool);
      if (++this.cTick >= 64) {
        this.cTick = 0; this.updC(this.heat);
        for (const n of this.valves) {   // unburnt mixture lying in the hot exhaust lights at a time of its own [FO]
          const f = n.afterfireIn === n || !n.afterfireIn.fuel ? 0 : n.afterfireIn.fuel; if (!f || n !== this.valves.find((q) => q.afterfireIn === n.afterfireIn)) continue;
          n.afterfireIn.fuel = f < 1e-4 ? 0 : f * (1 - 64 * dt * 1.6);
          if (f > 0.15 && this.heat > 0.12 && rndPop() < 64 * dt * Math.min(f, 6) * 7 * O.rate * (0.15 + (P.crackle ?? 0)) * 0.35) this.afterfire(n.afterfireIn, (0.45 + 0.55 * rndPop()) * (0.4 + 0.6 * this.heat), 1);
        }
      }
      const pBack = PATM * (1 + 0.04 * s.load + (tc && !P.turbPhys ? 0.9 * boostG * (1 - 0.5 * tc.wg) : 0));
      // spark map: idle timing is retarded (~0.4x), full advance from about a third of the rev range
      const sparkAt = (cyc - P.spark * (0.4 + 0.6 * Math.min(1, s.rpm / (0.35 * red)))) % cyc;
      if (P.vtec) { const V = P.vtec, vt = this.vt;
        if (!vt.cmd && s.rpm > V.on && s.load > V.minLoad) vt.cmd = 1; else if (vt.cmd && (s.rpm < V.off || s.load < V.minLoad * 0.6)) vt.cmd = 0;
        vt.oil += (vt.cmd - vt.oil) * dt / (V.tau ?? 0.06); }
      if (P.ssv) this.ssvO += (((s.load > P.ssv.load && s.rpm > P.ssv.rpm) ? 1 : 0) - this.ssvO) * dt / 0.15; else this.ssvO = 1;
      if (P.mvalve) { const V = P.mvalve, want = (s.rpm > V.rpm || (V.thr != null && s.thr > V.thr && s.rpm > (V.minRpm ?? 0))) ? 1 : 0; this.mv += (want - this.mv) * dt / 0.25; }   // muffler bypass valve (vacuum/servo actuator)
      if (P.egcv) { const V = P.egcv; if (!this.egcvCmd && s.rpm > V.on && s.load > V.minLoad) this.egcvCmd = 1; else if (this.egcvCmd && (s.rpm < V.off || s.load < V.minLoad * 0.6)) this.egcvCmd = 0;
        this.egcv += (this.egcvCmd - this.egcv) * dt / 0.12; }
      const dual = P.dualVvt, prevIvc = this.camLo.ivc, prevEvo = this.camLo.evo;
      const trackIvc = P.trackMovingIntakeClose === true, prevIntakePhase = this.vvtOff;
      // Slow the hydraulic actuators at cranking speeds; stop with the shaft.
      if (dual) this.phaseCams(dual, rpmN, s.load, dt * clamp(degPerS / 600, 0, 1));
      else if (P.vvt) this.vvtOff += ((P.vvt.idleRetard * (1 - Math.min(1, s.load / 0.5))) - this.vvtOff) * dt / 0.3;   // intake cam phaser: retarded (little overlap) at light load
      for (const pp of this.dynPipes) {
        if (pp.dyn === 'thr') { pp.A = pp.A0 * (0.02 + 0.98 * Math.pow(s.thr, 1.5)); pp.g = 0.08 + 0.92 * Math.sqrt(s.thr); }   // throttle plate = constriction; a nearly shut plate chokes the pulses
        else if (pp.dyn === 'mv') { pp.A = pp.A0 * (0.01 + 0.99 * this.mv); pp.g = Math.exp(-0.05 * pp.L) * (0.05 + 0.95 * this.mv); }
      }   // a nearly shut plate chokes: pulses do not get through   // throttle plate = a constriction whose area follows the pedal
      // ---- 1. waves arriving at every pipe end
      for (const pp of this.plist) pp.arrive(this.kPipe);
      for (const n of this.valves) n.pin = n.port.end === 'a' ? n.port.p.inA : n.port.p.inB;
      // ---- 2. chambers: gas cycle, flow through their exhaust port into the pipe
      let inFlow = 0, dP = 0;
      const hWall = this.hWall * (0.4 + w0 * 2.2e-3), armAt = (sparkAt - 18 + cyc) % cyc, vary = P.burnVary ?? (P.rotary ? 0 : 1), nTick = 0.25 + rpmN;
      for (let c = 0; c < N; c++) {
        const cy = this.cyl[c], g = cy.g, nd = cy.port, pOld = pres(g);
        let th = this.theta - this.fire[c]; if (th < 0) th += cyc;
        const last = cy.prevTh;
        if (P.vtec) {   // the lock pins can only slide while that rocker sits on the base circle of both lobes
          const lo = this.camLo, hi = this.camHi, want = this.vt.oil > 0.5 ? hi : lo;
          if (cy.ci !== want && this.open(th, lo.ivo, lo.ivc) === 0 && this.open(th, hi.ivo, hi.ivc) === 0) { cy.ci = want; this.vt.nSw++; }
          if (cy.ce !== want && this.open(th, lo.evo, lo.evc) === 0 && this.open(th, hi.evo, hi.evc) === 0) cy.ce = want;
        }
        const V = this.volumeAt(th);
        { // work p dV with the mean of the pressures at both ends of the step (trapezoid, solved for the new energy):
          //   the start pressure alone loses 1-3 % of the charge pressure per compression + expansion at high rpm
          const E0 = g.E, h = 0.5 * G1 * (V - cy.lastV);
          g.E = E0 * (1 - h / cy.lastV) / (1 + h / V);
          const w = E0 - g.E; cy.work = (cy.work || 0) + w; this.Wt += w; } g.V = V; cy.lastV = V;
        const io = this.vvtOff;
        if (dual ? camCrossed(cy.prevTh, th, prevIvc, cy.ci.ivc) : trackIvc
          ? camCrossed(cy.prevTh, th, cy.ci.ivc + prevIntakePhase, cy.ci.ivc + io)
          : passed(last, th, (cy.ci.ivc + io) % cyc)) { cy.mTrap = g.m; if (!P.rotary) this.tick0 += nTick * (1 + 0.2 * nTick) * (0.7 + 0.5 * rndMech()); }   // the valve lands on its seat [FO]
        if (!P.rotary && passed(last, th, cy.ce.evc % cyc)) this.tick0 += nTick * (1 + 0.2 * nTick) * (0.5 + 0.5 * rndMech());
        // A burn under power is decided 18 deg before its nominal spark, because a strong one starts early and a weak one late.
        const early = !ovOn && s.cut <= 0.5 && !this.dead && passed(last, th, armAt);
        let due = early;
        if (!early && passed(last, th, sparkAt)) { due = !cy.armed; cy.armed = false; }
        if (due) {
          const dfco = ovOn; cy.armed = early;
          let burn = s.cut > 0.5 || this.dead ? 0 : 1, retard = 0;
          const lost = burn > 0 && tg.tc > 0.08 && rnd() < tg.tc * 0.5; if (lost) burn = 0;   // traction control drops single sparks [FO]
          if (s.cut <= 0.5 && dfco) {
            if (O.mode === 'burble' && rnd() < 0.8 * fuelW) { burn = 0.08 + 0.3 * rnd(); retard = Math.max(0, O.retard) * (0.6 + 0.8 * rnd()); }
            else if (O.mode === 'crackle' && rnd() < 0.45 * (P.crackle ?? 0) * Math.max(0, 1 - this.ovT) * Math.min(1, 7 * this.ovT)) { burn = 0.95; retard = 48 + 25 * rnd(); }   // a crackle map fires a few very late, into the exhaust [FO]
            else burn = rnd() < 0.04 ? 0.2 : 0;
          }
          // exhaust gas that flowed back in during valve overlap dilutes the next charge: slow, partial, missed burns
          // burnt-gas fraction of the trapped charge (residual + exhaust pulled back in during valve/port overlap)
          const dil = clamp(cy.mb / Math.max(1e-9, g.m), 0, 1); cy.dil = dil;
          if (burn > 0 && dil > (P.dilTol ?? 0.36)) { const q = clamp((dil - (P.dilTol ?? 0.36)) / 0.5, 0, 0.85); if (rnd() < q) burn *= 0.05 + 0.4 * rnd(); }
          cy.nFire++; if (burn < 0.5) cy.nWeak++;
          // No two burns are alike: 14 % in strength at any load, and a weak burn is also a late one (7 deg) [FO].
          const luck = clamp(gauss(rnd) / 0.575, -2.5, 2.5), cv = Math.max(P.cycleVar === 0 ? 0 : 0.14 * vary, 0.575 * P.cycleVar * (1 + (1 - Math.min(1, s.load * 2)) * 1.5)) + 0.16 * Math.min(1, dil);
          // Keep the existing draw order and residual-exhaust heuristic,
          // but don't put fresh fuel heat or burned gas in a cut cylinder.
          const firing = stockFuelOff ? 0 : burn;
          const q = firing * cy.mTrap * (1 - dil) / 15.5 * 44e6 * (P.qHeat ?? 0.7) * cy.scale * clamp(1 + cv * luck, 0.1, 1.35);
          cy.burnDur = P.burnDur * (1 + 0.14 * (P.cycleVar === 0 ? 0 : 1 - 0.65 * Math.min(1, this.man.p / PATM)) * gauss(rnd)) * (retard ? 1.6 : 1) * (1 + Math.min(1, dil)); cy.burnStart = (sparkAt + retard - (early && P.cycleVar !== 0 ? 7 * vary * luck : 0) + cyc) % cyc; cy.xb = 0;
          // The overrun map can delay this spark, not advance an event already
          // decided at sparkAt. Never read a future start as a cycle-old burn.
          const wait = early || retard > 0;
          cy.pendingQ = wait ? q : 0;
          cy.Q = wait ? 0 : q;
          if (!cy.pendingQ) cy.mb = g.m * Math.max(dil, Math.min(1, firing));
          cy.burnF = firing;
          cy.unb = this.dead ? 0 : s.cut > 0.5 || lost ? 1 : dfco ? (1 - burn) * (O.mode === 'cut' ? fuelW : Math.max(fuelW, 0.15)) : 0;
          if (cy.unb > 0 && !stockFuelOff && nd.afterfireIn !== nd) nd.afterfireIn.fuel = Math.min(6, (nd.afterfireIn.fuel || 0) + cy.mTrap / (1.2 * this.Vd) * (dfco ? 0.6 * (P.crackle ?? 0) * fuelW : 0.25 + (P.crackle ?? 0)));   // it goes out unburnt
        }
        if (cy.pendingQ > 0) {
          // A shift/limiter cut before ignition cancels only the queued burn.
          // A started flame keeps releasing heat. Check this sample too: both
          // edges can lie in one step, including across firing TDC.
          if (s.cut > 0.5) {
            cy.pendingQ = 0; cy.burnF = 0; cy.unb = 1;
          } else if (passed(last, th, cy.burnStart)) {
            cy.Q = cy.pendingQ; cy.pendingQ = 0;
            cy.mb = g.m * Math.max(cy.dil, Math.min(1, cy.burnF));
          }
        }
        if (cy.Q > 0) {
          const u = ((th - cy.burnStart + cyc) % cyc) / cy.burnDur;
          if (u < 1.2) { const xb = 1 - Math.exp(-6.9 * Math.pow(Math.min(1, u), 3)); g.E += cy.Q * (xb - cy.xb); cy.xb = xb; } else cy.Q = 0;
        }
        { const p = pres(g); g.E -= hWall * (0.25 + p * 4e-7) * (temp(g) - 460) * dt; dP += pres(g) - pOld; }   // heat to the walls; the pressure change also shakes the block
        { // intake runner keeps the burnt gas pushed back into it during overlap; the next charge pulls it in again
          const ci = cy.ci, aIn = ci.inA * this.open(th, ci.ivo + io, ci.ivc + io) + (ci.inA2 ? ci.inA2 * this.ssvO * this.open(th, ci.ivo2, ci.ivc2) : 0);
          cy.aIn = aIn; if (this.ivalves.length) { cy.dmi = 0; } else {   // with an intake pipe network, solved below with the runner wave
          const m0 = g.m, dmi = flow(null, g, aIn, dt, this.man, null); inFlow += dmi; cy.dmi = dmi;
          const mRun = this.man.p * (P.runnerVol ?? 4e-4) / (R * 330);
          if (dmi < 0) { const b = -dmi * cy.mb / Math.max(1e-9, m0); cy.mb = Math.max(0, cy.mb - b); cy.rb = Math.min(mRun, (cy.rb || 0) + b); }
          else if (dmi > 0 && cy.rb > 0) { const b = Math.min(cy.rb, dmi * cy.rb / mRun); cy.rb -= b; cy.mb += b; } } }
        // Afterfire eligibility and the blowdown area below use the same phased EVO.
        if (cy.unb > 0 && this.heat > 0.05 && (dual ? camCrossed(cy.prevTh, th, prevEvo, cy.ce.evo) : passed(last, th, cy.ce.evo))) {
          const pA = O.rate * cy.unb * this.heat * (s.cut > 0.5 ? 0.035 : 0.13) * (0.4 + rpmN);
          if (rndPop() < pA) {
            const w = O.crack + O.bang + O.soft || 1, r = rndPop() * w, type = r < O.crack ? 0 : r < O.crack + O.bang ? 1 : 2;
            const node = type === 0 ? nd : type === 1 ? nd.afterfireIn : nd.afterfireOut;
            this.afterfire(node, (0.45 + 0.55 * rndPop()) * (0.4 + 0.6 * this.heat), type);
          }
        }
        cy.Aex = cy.ce.exA * this.open(th, cy.ce.evo, cy.ce.evc);
        cy.prevTh = th;
      }
      // exhaust port <-> pipe, solved together: the port pressure p (acoustic, gauge over pBack) must satisfy
      //   p = 2*p_in + Zc*U(p)      (rigid end with a volume-velocity source)  and  U(p) = orifice flow out of the chambers
      const Tport = this.T.p, rhoB = pBack / (R * Tport), cP = this.cP;
      const vw = this.valveWork;
      vw.base = pBack; vw.T = Tport; vw.sr = sr; vw.dt = dt;
      for (const nd of this.valves) {
        const ch = nd.ch || (nd.ch = this.cyl.filter((c) => c.port === nd));
        stageValves(vw, ch, false);
        const Zc = rhoB * cP / nd.port.A;
        nd.Zc = Zc;
        vw.pin2 = 2 * nd.pin; vw.Z = Zc;
        if (!vw.count) { nd.p = vw.pin2; nd.u = 0; continue; }
        const lo = -0.7 * pBack, uLo = exhaustValveU(lo, vw, false);
        const glo = lo - vw.pin2 - Zc * uLo;
        let hi = lo;
        if (!(glo >= 0)) {
          hi = vw.pin2 + Zc * uLo;
          hi = root(exhaustValveResidual, lo, hi, glo, exhaustValveResidual(hi, vw), 0.02, vw);
        }
        nd.p = hi; nd.u = exhaustValveU(hi, vw, true);
        const A = vw.area, U = Math.abs(nd.u), v = Math.min(1.1 * cP, U / (0.62 * A));
        nd.inj += turb(nd.tz, v, Math.sqrt(4 * A / Math.PI), rhoB, cP, sr, P.flowNz ?? 0.02, rndFlow, U * nd.invReceiverArea);
      }
      { let q = 0; for (const nd of this.valves) q += nd.u; this.Qex += (q - this.Qex) * this.kGas; this.pull = clamp(this.Qex / this.QexRef, 0, 1); }
      if (this.ivalves.length) {   // intake valve <-> runner, solved together like the exhaust
        const TI = 320, pM = this.man.p, cI = Math.sqrt(1.4 * R * TI);
        const rhoI = pM / (R * TI);
        vw.base = pM; vw.T = TI;
        for (const nd of this.ivalves) {
          nd.pin = nd.port.end === 'a' ? nd.port.p.inA : nd.port.p.inB;
          const ch = nd.ich || (nd.ich = this.cyl.filter((c) => c.iv === nd)), Zc = rhoI * cI / nd.port.A;
          stageValves(vw, ch, true);
          vw.pin2 = 2 * nd.pin; vw.Z = Zc;
          if (!vw.count) { nd.p = vw.pin2; nd.u = 0; continue; }
          const lo = -0.9 * pM;
          let hi = 1.5 * pM;
          const flo = intakeValveResidual(lo, vw), fhi = intakeValveResidual(hi, vw);
          if (flo >= 0) hi = lo; else if (!(fhi <= 0)) hi = root(intakeValveResidual, lo, hi, flo, fhi, 0.02, vw);
          nd.p = hi; const mT = intakeValveM(hi, vw, true); nd.u = -mT / (Math.max(0.05 * PATM, pM + hi) / (R * TI));
          const A = vw.area, U = Math.abs(nd.u), v = Math.min(1.1 * cI, U / (0.62 * A));
          nd.inj += turb(nd.tz, v, Math.sqrt(4 * A / Math.PI), rhoI, cI, sr, P.flowNz ?? 0.02, rndFlow, U * nd.invReceiverArea);
        }
        for (const cy of this.cyl) { const dmi = cy.dmi; if (!dmi) continue; const g = cy.g, m0 = g.m; inFlow += dmi;
          if (dmi > 0) { g.m += dmi; g.E += dmi * CP * 320; } else { g.E += dmi * CP * temp(g); g.m += dmi; floorGas(g); }
          const mRun = this.man.p * (P.runnerVol ?? 4e-4) / (R * 330);
          if (dmi < 0) { const b = -dmi * cy.mb / Math.max(1e-9, m0); cy.mb = Math.max(0, cy.mb - b); cy.rb = Math.min(mRun, (cy.rb || 0) + b); }
          else if (cy.rb > 0) { const b = Math.min(cy.rb, dmi * cy.rb / mRun); cy.rb -= b; cy.mb += b; } }
      }
      if (this.thrPipes.length) {   // throttle plate: the air squeezing past the plate hisses (strong at part throttle, gone at WOT)
        this.inFlowLast += (inFlow * sr - this.inFlowLast) * this.kThrottleFlow;
        const rhoT = PATM / (R * 320), cT = Math.sqrt(1.4 * R * 320), nT = this.thrPipes.length;
        for (const pp of this.thrPipes) {
          const v = Math.min(1.1 * cT, Math.abs(this.inFlowLast) / nT / (rhoT * 0.62 * pp.A));
          const x = turb(pp.tz, v, Math.sqrt(4 * pp.A / Math.PI), rhoT, cT, sr, P.flowNz ?? 0.02, rndFlow) * 0.5;
          pp.inA += x; pp.inB -= x;                                      // force on the gas: dipole, opposite sign up- and downstream
        }
      }
      for (const cy of this.cyl) {
        const dm = cy.dm || 0; if (dm === 0) continue;
        const g = cy.g;
        if (dm > 0) { g.E -= dm * CP * temp(g); cy.mb = Math.max(0, cy.mb - dm * cy.mb / Math.max(1e-9, g.m)); } else { g.E -= dm * CP * Tport; cy.mb -= dm; }
        g.m -= dm; floorGas(g);
      }
      // ---- 3. scatter at every node, write the outgoing waves
      let activeVoices = 0;
      for (const v of this.voices) {                                     // afterfire: pressure wave where the mixture lights
        v.t++; v.env *= v.ke; v.tail *= v.kt; v.rise = 1 - (1 - v.rise) * v.kr;   // swells at once, then cools and shrinks: a crack, not a thud
        const nw = clamp(1.6 * (v.env - 0.25 * v.tail) * v.rise, -0.4, 1.2) * (1 + 0.5 * (2 * rndPop() - 1));
        v.node.inj += v.A * nw * (P.ovGain ?? 1) * 3800;
        if (v.t < 14 * v.T) this.voices[activeVoices++] = v;
      }
      this.voices.length = activeVoices;
      // A short acoustic pressure source on the low-pressure side of the
      // wheel. Scatter through the existing inlet duct, airbox and snorkel;
      // the charge-side wheel duct provides a separate, lossy return path.
      if (tc && this.compressorInlet && !this.inletProbe) this.compressorInlet.inj += tc.surgePa || 0;
      for (const n of this.scatterValves) {
        n.port.out.write(n.p - n.pin + n.inj);
        n.inj = 0;
      }
      for (const n of this.junctions) {
        let sA = 0, sP = 0; for (const pe of n.ports) { const A = pe.p.A; sA += A; sP += A * pin(pe); }
        const pJ = 2 * sP / sA + n.inj * 2 / n.ports.length;
        if (n === this.isgPlenum) this.isgPressure = pJ;
        if (n.runners) {   // air leaving a runner into the plenum loses its speed pressure, which stops the runners from ringing on [FO]
          const rho = this.man.p / (R * 320), Z0 = rho * 358.6;
          for (const pe of n.ports) {
            const x = pin(pe), push = 2 * x - pJ;
            if (push > 0 && pe.end === 'b') { const A = pe.p.A, Z = Z0 / A, k2 = 0.5 * rho / (A * A); pe.out.write(x - Z * (Math.sqrt(Z * Z + 4 * k2 * push) - Z) / (2 * k2)); } else pe.out.write(pJ - x);
          }
        } else for (const pe of n.ports) pe.out.write(pJ - pin(pe));
        n.inj = 0;
      }
      for (const n of this.turbines) {
        // radial turbine = volute volume + nozzle orifice (wastegate in parallel), solved implicitly with the pipes:
        //   dpv/dt = (gamma p / Vv) (sum q_in - q_out),  q_in = sum (2 p_in - pv)/Z_up,  orifice  pv - p_down = rho q|q| / (2 Aeff^2)
        const Tu = this.T.p, rU = pBack / (R * Tu), cU = Math.sqrt(1.4 * R * Tu), Td = this.T[n.down.p.zone], rD = pBack / (R * Td), cD = Math.sqrt(1.4 * R * Td);
        const gt = n.gate === 'egcv' ? 0.08 + 0.92 * this.egcv : 1;
        const Aeff = 0.7 * (n.At * gt + n.Awg * (tc ? tc.wg : 0)), a = 0.5 * rU / (Aeff * Aeff), Zd = rD * cD / n.down.p.A, pd2 = 2 * pin(n.down);
        let Y = 0, S = 0; for (const pe of n.ups) { const y = pe.p.A / (rU * cU); Y += y; S += 2 * pin(pe) * y; }
        const K = 1.4 * pBack / n.Vv * dt;
        // Eliminate the volute pressure: pv = (pv_old + K*S - K*q) / (1 + K*Y).
        // Inserting it in pv - 2*p_in = Zd*q + a*q*abs(q) gives a signed
        // quadratic for q. Its rationalized root avoids cancellation near zero
        // and replaces an iterative solve at every audio sample and every scroll.
        const D = 1 + K * Y, drive = (n.pv + K * S) / D;
        const B = Zd + K / D, C = drive - pd2;
        n.q = 2 * C / (B + Math.sqrt(B * B + 4 * a * Math.abs(C)));
        n.pv = drive - K * n.q / D;
        for (const pe of n.ups) pe.out.write(n.pv - pin(pe));
        n.down.out.write(pd2 + Zd * n.q - pin(n.down) + n.inj);
        n.inj = 0;
      }
      for (const n of this.closedEnds) {
        n.port.out.write(pin(n.port) + n.inj);   // rigid end (side-branch resonator)
        n.inj = 0;
      }
      for (const n of this.openEnds) {
        const pe = n.port, x = pin(pe);
        n.lr += (x - n.lr) * n.openK;
        const out = -(n.intake ? 0.96 : 0.88) * n.lr + n.inj; pe.out.write(out);   // the rim sheds vortices: part of a loud wave is lost there [FO]
        n.u = (x - out) / n.openZ;                                          // volume velocity leaving the tailpipe
        n.inj = 0;
      }
      // ---- 4. radiation: each tailpipe is a monopole p ~ dU/dt, plus jet turbulence ~ U^2
      let L = 0, Rr = 0;
      const pull = this.pull, least = 0.2 + 0.24 * this.warm, th18 = clamp(s.thr / 0.18, 0, 1), depth = 0.32 + 0.68 * th18 * th18 * (3 - 2 * th18);
      this.warm = Math.min(1, this.warm + dt / 2); this.calm += (least + (1 - least) * pull * pull - this.calm) * dt / 0.15;
      const rush = this.calm, burble = 1 + (1 - pull) * (1 - pull), deep = 1 - 0.467 * (1 - pull), gust = 0.8 * (1 - pull), kBright = this.kHiss[0] + (this.kHiss[1] - this.kHiss[0]) * rush;
      const hissA = rush * (1 - 0.31 * depth) * (P.hiss ?? 1.4) * Math.min(1, (P.jet ?? 400) / 400);
      for (let i = 0; i < this.opens.length; i++) {
        const n = this.opens[i];
        const du = (n.u - n.uPrev) * sr; n.uPrev = n.u;
        n.dc = (n.dc || 0) + (n.u - (n.dc || 0)) * (TAU * 25 / sr);   // mean exhaust flow is not sound
        // [FO] hiss of the gas leaving the pipe: it follows the flow, and at little flow it comes in puffs, one per pulse;
        // at low load the pulses themselves stand out more (burble) and the lowest notes stay inside
        const flow = Math.abs(n.u); n.fl += (flow - n.fl) * 6 * dt;
        n.h1 += ((rndFlow() * 2 - 1) * this.r96 - n.h1) * kBright; n.h2 += (n.h1 - n.h2) * this.kHiss[2];
        const o = clamp(0.5 + 0.5 * n.u / (n.fl + 1e-6), 0, 1), jet = (n.h1 - n.h2) * flow * (1 - gust + gust * Math.min(flow / (n.fl + 1e-9), 4)) * (0.63 + 0.37 * o * o * (3 - 2 * o));
        n.h3 += (jet - n.h3) * this.kHiss[4];
        const y = du * burble + TAU * (P.radLow ?? 120) * deep * (n.u - n.dc) + (0.72 * jet + 0.28 * n.h3) * hissA * n.hissA;   // monopole dU/dt, flattened below ~120 Hz (close mic, body/ground)
        const gl = Math.cos((n.pan + 1) * Math.PI / 4), gr = Math.sin((n.pan + 1) * Math.PI / 4);
        L += y * gl; Rr += y * gr;
      }
      // ---- 5. dry layer: induction (intake valve flow pulses + rush), turbo compressor
      let iRad = 0;
      for (const n of this.iopens) { const du = (n.u - (n.uPrev || 0)) * sr; n.uPrev = n.u; n.dc = (n.dc || 0) + (n.u - (n.dc || 0)) * (TAU * 25 / sr); iRad += du + TAU * 120 * (n.u - n.dc);
        n.h1 += ((rndFlow() * 2 - 1) * this.r96 - n.h1) * (this.kHiss[0] + (this.kHiss[3] - this.kHiss[0]) * rush);   // air rushing in [FO]
        iRad += n.h1 * Math.abs(n.u) * rush * (1 - 0.67 * depth) * n.hissA * 1.36 * Math.min(1, (P.flowNz ?? 0.02) / 0.02); }
      if (P.intakeLP) { this.iLP = (this.iLP || 0) + (iRad - (this.iLP || 0)) * this.kIntakeBody; iRad = this.iLP; }   // path through the body
      const intake = this.iopens.length ? iRad * (P.intakeRad ?? 1) : (this.inLP.run(this.inHP.run(inFlow * sr)) * 4e3 + this.inNz.run(rndFlow() * 2 - 1) * Math.abs(inFlow) * sr * 2e3) * (P.intake ?? 0.5);
      let dry = 0;
      if (tc) {
        const U = tc.U;
        // compressor: whine at wheel speed, flow rush ~ |flow|*U; surge = flow reversal through the wheel
        const phiDry = this.referenceFlow ? tc.phi / Math.max(0.12, U) : tc.phi;
        tc.wob = (tc.wob || 0) + (rndMech() * 2 - 1 - (tc.wob || 0)) * 0.0012 * rate;
        tc.wh += (2400 + 7200 * U) * (1 + 0.04 * phiDry + 0.05 * tc.wob) / sr; tc.wh -= Math.floor(tc.wh);
        const air = rndFlow() * 2 - 1;
        const nz = tc.nzBP.run(air), reversingAir = tc.surgeBP.run(air);
        const rev = Math.max(0, -tc.phi);
        // The reverse-flow envelope follows compressor pressure cycles,
        // but the escaping air does not start and stop at each zero crossing.
        tc.revLP += (rev - tc.revLP) * tc.revAtk;
        tc.revAir += (tc.revLP - tc.revAir) * (tc.revLP > tc.revAir ? tc.revAtk : tc.revRel);
        const t = clamp((tc.charge - 0.08) / 0.72, 0, 1), excited = t * t * (3 - 2 * t);
        // The fixed-reference flow is already in units of U_ref. Applying
        // U here as well would change the emitted flow at the same phi.
        tc.surgeAir = tc.revAir * (this.referenceFlow ? 1 : U) * excited;
        tc.reliefAir = tc.bovFlow * excited;  // distinct pressure-relief outlet
        dry += (0.55 * Math.sin(TAU * tc.wh) + 0.30 * Math.sin(2 * TAU * tc.wh)) * (0.35 + 0.65 * s.thr) * 0.036 * U * U * Math.min(1, Math.abs(phiDry) * 2) + nz * (0.25 * Math.max(0, phiDry) * U * U);
        if (tc.sourceAdmittance) {
          // Upstream volume released by actual reverse flow, plus any returned
          // charge air in a recirculating configuration. One source volume
          // velocity scatters into the two acoustic ducts at their junction.
          const D = tc.inducerFlowUnit;
          const returnRatio = P.comp.returnD ? (P.comp.returnD / P.comp.d) ** 2 : 0;
          const q = D * (tc.surgeAir + returnRatio * tc.reliefAir);
          tc.qAcMean += (q - tc.qAcMean) * (TAU * 8 / sr);
          const pAc = (q - tc.qAcMean) / tc.sourceAdmittance;
          const area = tc.inducerFlowUnit / P.comp.Utip;
          const jetVelocity = q / area;
          // Bounded broad shear from the reverse jet; compressive source
          // pressure cannot exceed the reduced-order pressure head.
          const shear = 0.5 * (PATM / (R * TATM)) * jetVelocity * jetVelocity * reversingAir;
          // Limit the linear wave model to a 5% ambient perturbation, or
          // the available positive charge head if smaller. A soft bound
          // avoids generating clipping edges within the pipe source.
          const head = this.referenceFlow
            ? clamp(tc.psi * this.chargeHeadPa, 0, 0.05 * PATM)
            : PATM * clamp(tc.psi,0,0.05);
          tc.pathFlow = q;
          const wave = pAc + shear, ratio = head > 0 ? wave / head : 0;
          tc.pathPressure = head > 0 ? wave / Math.sqrt(1 + ratio * ratio) : 0;
          tc.surgePa = tc.pathPressure * (P.surgeSourceScale ?? 1);
        } else tc.surgePa = (P.surgePa ?? 1800) * tc.surgeAir * reversingAir;
        const bv = tc.bovBP.run(rndFlow() * 2 - 1) * tc.reliefAir;
        if (P.comp?.inletBuild !== 'factory-recirculating') dry += bv * (P.ov && P.ov.bov === 'recirc' ? 0.25 : 1.6);
      }
      // block noise [FO]: combustion knock, valves landing on their seats and gears going in, ringing in the engine's structure
      this.knockLP += (dP - this.knockLP) * this.kKnock;
      this.tickLP += (this.tick0 * (0.6 + rndMech() * 2 - 1) - this.tickLP) * this.kTick; this.tick0 -= this.tick0 * 2600 * dt;
      const shake = (dP - this.knockLP) * 2.2e-4 * sr / 96000 + 2 * this.tickLP + this.clunk * (0.7 + 0.6 * (rndMech() * 2 - 1)); this.clunk -= this.clunk * 420 * dt;
      this.mechLP += (1.2 * this.res[0].run(shake) + this.res[1].run(shake) + 0.8 * this.res[2].run(shake) - this.mechLP) * this.kMech;
      let block = this.mechLP * (P.mechGain ?? 0.0015) * this.lg;   // through the same level control as the exhaust
      if (this.boot) block += this.boot.sound(rndMech, this.r96) * (P.startLoud ?? 2.5) * 0.28 * (1 - this.boot.takeover);
      // ---- 6. microphone (behind the car), leveler
      const g0 = (P.norm || 1) * 1.2e-3;
      this.ldG = (this.ldG || 1) + ((0.6 + 0.4 * Math.sqrt(Math.max(s.load, s.thr))) - (this.ldG || 1)) * 0.0006 * rate;
      // an engine coasting with the gas shut is quiet [FO]: taken off before the level control, which would otherwise lift it again
      this.hush += ((ovOn ? 0.3 : 1) - this.hush) * dt * (s.thr > 0.05 ? 30 : 8);
      const trim = P.exTrim ?? 1, gx = g0 * trim * this.hush; let yl = L * gx, yr = Rr * gx;
      const pk = 0.5 * (yl * yl + yr * yr);
      if (!this.voices.length) this.ms += (pk - this.ms) * 0.0004 * rate;
      const gT = clamp(Math.sqrt(0.1 / Math.sqrt(Math.max(1e-10, this.ms))), 0.3, (P.levelMax || 8) / Math.sqrt(trim));
      this.lg += (gT - this.lg) * 0.0008 * rate;
      if (this.born < 1) { this.born = Math.min(1, this.born + dt / 0.06); yl *= this.born * this.born; yr *= this.born * this.born; }   // the very first pulses meet resting pipes: no thump
      yl = this.outLP[0].run(yl * this.lg * this.ldG); yr = this.outLP[1].run(yr * this.lg * this.ldG);
      const probe = this.inletProbe;
      let inletOnly = 0;
      // Below 0.01 Pa the source is negligible compared with the wave
      // budget. Keep reflections alive for several round trips, then stop
      // paying for a silent observer during sustained throttle or idle.
      let source = probe ? tc.surgePa : 0;
      if (probe?.divided) {
        probe.phase ^= 1;
        if (probe.phase) probe.pending = source;
        else source = 0.5 * (source + probe.pending);
      }
      if (probe && (!probe.divided || !probe.phase)) {
        probe.previous = probe.rendered;
        probe.rendered = 0;
        if (Math.abs(source) > 0.01) probe.tail = probe.tailSamples;
      }
      if (probe?.tail > 0 && (!probe.divided || !probe.phase)) {
        --probe.tail;
        const [tb,ab,sn] = probe.pipes;
        tb.arrive(); ab.arrive(); sn.arrive();
        // Matched source-side boundary, compact two-port area scattering.
        tb.f.write(source);
        const p1 = (tb.A * tb.inB + ab.A * ab.inA) * probe.area1;
        tb.b.write(p1 - tb.inB); ab.f.write(p1 - ab.inA);
        const p2 = (ab.A * ab.inB + sn.A * sn.inA) * probe.area2;
        ab.b.write(p2 - ab.inB); sn.f.write(p2 - sn.inA);
        probe.lr += (sn.inB - probe.lr) * probe.endK;
        const reflected = -0.97 * probe.lr;
        sn.b.write(reflected);
        probe.u = (sn.inB - reflected) / probe.z;
        probe.dc += (probe.u - probe.dc) * (TAU * 25 / probe.rate);
        const radiation = (probe.u - probe.prevU) * probe.rate + TAU * 120 * (probe.u - probe.dc);
        probe.prevU = probe.u;
        probe.body += (radiation - probe.body) * probe.bodyK;
        probe.rendered = probe.body;
      }
      if (probe) {
        const radiation = probe.divided && probe.phase ? 0.5 * (probe.previous + probe.rendered) : probe.rendered;
        inletOnly = radiation * (P.intakeRad ?? 1) * g0 * this.lg * 0.5;
      }
      this.inletOut = Math.abs(inletOnly) < 4 ? inletOnly : 0;
      this.dryOut = intake * g0 * this.lg * 0.5 + dry * 0.2 + block;
      // Separate manifold-side pressure stem, before free-air duct/boost noise.
      // The browser receiver models the cabin-only membrane and its hose.
      const rel = this.isgPressure / PATM;
      this.isgOut = this.isgPlenum && Math.abs(rel) < 4 ? rel : 0;
      if (!(Math.abs(this.dryOut) < 4)) this.dryOut = 0;
      if (!(Math.abs(yl) < 4 && Math.abs(yr) < 4)) { yl = yr = 0; if (++this.bad > 256) { this.setPreset(this.p); this.bad = 0; } } else if (this.bad > 0) this.bad--;
      this.out[0] = yl; this.out[1] = yr;
      return yl;
    }
  }
  if (typeof AudioWorkletProcessor !== 'undefined') {
    // Stereo wind [FO]: slow and fast gusts, low notes shared by both ears, upper ones not; louder and brighter with speed.
    class AirProc extends AudioWorkletProcessor {
      static get parameterDescriptors() { return [{ name: 'speed', defaultValue: 0, minValue: 0, maxValue: 200, automationRate: 'k-rate' }, { name: 'cabin', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }]; }
      constructor() {
        super(); this.rnd = randomStream(7919).next; this.k = [0.48, 3, 490, 38, 1.6, 350, 710, 1500].map((f) => 1 - Math.exp(-TAU * f / sampleRate));
        this.port.onmessage = ({ data }) => { if (data.type === 'stop') this.stopped = true; };
        this.g = new Float64Array(4); this.ears = [new Float64Array(8), new Float64Array(8)];
      }
      process(inputs, outputs, params) {
        if (this.stopped) return false;
        const out = outputs[0], v = params.speed[0], mic = params.cabin[0] > 0.5;
        if (!(v > 0.05)) { for (const c of out) c.fill(0); return true; }
        const [ks, kf, kSplit, kCut, kSway, kHigh, kE1, kE2] = this.k, g = this.g, rnd = this.rnd, w = TAU / sampleRate;
        for (let i = 0; i < out[0].length; i++) {
          g[0] += (rnd() * 2 - 1 - g[0]) * ks; g[1] += (g[0] - g[1]) * ks; g[2] += (rnd() * 2 - 1 - g[2]) * kf; g[3] += (g[2] - g[3]) * kf;
          const gust = clamp(1 + 0.087 * 440 * g[1] + 0.032 * 175 * g[3], 0.55, 1.55), u = v * 3.6 / 130 * (0.7 + 0.3 * gust), level = 0.174 * gust * u * u * (2 * u / (1 + u * u)) * (mic ? 1.07 : 0.8), tone = (mic ? 0.74 : 1.32) * (0.55 + 0.45 * u), core = rnd() * 2 - 1;
          for (let e = 0; e < out.length && e < 2; e++) {
            const a = this.ears[e], side = rnd() * 2 - 1; a[0] += (side - core - a[0]) * kSplit; a[1] += (rnd() * 2 - 1 - a[1]) * kSway;
            const x = side - a[0]; a[2] += (x - a[2]) * kCut; a[3] += (x - a[2] - a[3]) * Math.min(1, w * 125 * tone); a[4] += (a[3] - a[4]) * Math.min(1, w * 410 * tone);
            a[5] += (side - a[5]) * kHigh; a[6] += (side - a[5] - a[6]) * kE1; a[7] += (a[6] - a[7]) * kE2;
            out[e][i] = level * (a[4] + 0.1 * (mic ? 0.45 : 1) * tone * clamp(1 + 34 * a[1], 0.55, 1.55) * a[7]);
          }
        }
        return true;
      }
    }
    registerProcessor('air-flow', AirProc);
    // outputs: ch0/ch1 = exhaust left/right (each tailpipe panned to its side; through the exhaust IR), ch2 = intake + turbo (dry)
    class MechProc extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [
          { name: 'rpm', defaultValue: 900, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
          { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'coastRelease', defaultValue: 0, minValue: -65536, maxValue: 131071, automationRate: 'k-rate' },
          { name: 'cut', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'ext', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
          { name: 'boost', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
          { name: 'gear', defaultValue: 0, minValue: 0, maxValue: 12, automationRate: 'k-rate' },   // engaged forward gear, 0 = clutch open or unknown
          { name: 'tc', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
        ];
      }
      constructor(opt) {
        super();
        // light mode: the model runs at half rate and is upsampled 2x (half-band FIR, 8 taps per phase) -> about half the CPU
        const div = this.div = opt && opt.processorOptions && opt.processorOptions.div === 2 ? 2 : 1;
        this.dsp = new EngineDSP(sampleRate / div);
        this.coastEpoch = 0; this.next = null; this.fade = 1;
        if (div === 2) {
          const c = new Float32Array(8); let sum = 0;
          for (let j = 0; j < 8; j++) { const t = j - 3.5, u = t / 4.5, w = 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u); c[j] = Math.sin(Math.PI * t) / (Math.PI * t) * w; sum += c[j]; }
          for (let j = 0; j < 8; j++) c[j] /= sum;
          this.hc = c; this.hx = [new Float32Array(8), new Float32Array(8), new Float32Array(8), new Float32Array(8), new Float32Array(8)]; this.ph = 0; this.y = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]];
        }
        this.dsp.onPop = (st) => this.port.postMessage({ type: 'popped', s: st });
        this.port.onmessage = (e) => {
          const m = e.data;
          if (m.type === 'preset') { if (this.dsp.p) { this.next = m.p; this.nextStart = false; } else this.dsp.setPreset(m.p); }   // a running engine fades out first
          else if (m.type === 'start') { if (this.next) this.nextStart = true; else this.dsp.start(); }
          else if (m.type === 'clunk') this.dsp.clunk = Math.min(15, Math.max(0, m.s) || 0);
          else if (m.type === 'pop') this.dsp.pop(m.s);
          else if (m.type === 'stop') this.stopped = true;
        };
      }
      process(inputs, outputs, params) {
        const alive = this.render(inputs, outputs, params);
        if (alive && (this.next || this.fade < 1)) {
          const out = outputs[0], n = out[0].length, step = 1 / (0.03 * sampleRate); let f = this.fade;
          for (let i = 0; i < n; i++) { f = this.next ? Math.max(0, f - step) : Math.min(1, f + step); for (const c of out) c[i] *= f; }
          this.fade = f;
          if (this.next && f === 0) { this.dsp.setPreset(this.next); this.next = null; if (this.nextStart) this.dsp.start(); }
        }
        return alive;
      }
      render(inputs, outputs, params) {
        if (this.stopped) return false;
        const out = outputs[0], o0 = out[0], o1 = out[1], o2 = out[2], o3 = out[3], o4 = out[4];
        if (!this.dsp.p) { for (const c of out) c.fill(0); return true; }
        const d = this.dsp;
        let release = 0;
        if (d.p.stockCoastFuelCut) {
          const command = params.coastRelease?.[0] ?? 0;
          const epoch = command < 0 ? -1 - command : command >> 1;
          if (epoch !== this.coastEpoch) {
            this.coastEpoch = epoch;
            d.stockCoastT = 0;
          }
          release = command < 0 ? -1 : command & 1;
        }
        const tg = { rpm: params.rpm[0], load: params.load[0], thr: params.throttle[0], cut: params.cut[0], boost: params.boost[0], coastRelease: release, gear: params.gear?.[0] ?? 0, tc: params.tc?.[0] ?? 0 };
        if (this.div === 1) { for (let i = 0; i < o0.length; i++) { d.tick(tg); o0[i] = d.out[0]; if (o1) o1[i] = d.out[1]; if (o2) o2[i] = d.dryOut + (o3 ? 0 : d.inletOut); if (o3) o3[i] = d.inletOut; if (o4) o4[i] = d.isgOut; } return true; }
        const c = this.hc, H = this.hx, Y = this.y, hasInlet = !!(o3 && d.inletProbe), hasISG = !!(o4 && d.isgPlenum);
        for (let i = 0; i < o0.length; i++) {
          if (this.ph === 0) {   // one model step gives two output samples
            d.tick(tg);
            for (let ch = 0; ch < (hasISG ? 5 : hasInlet ? 4 : 3); ch++) { const h = H[ch]; h.copyWithin(1, 0, 7); h[0] = ch < 2 ? d.out[ch] : ch === 2 ? d.dryOut + (o3 ? 0 : d.inletOut) : ch === 3 ? d.inletOut : d.isgOut; let acc = 0; for (let j = 0; j < 8; j++) acc += c[j] * h[j]; Y[ch][0] = h[4]; Y[ch][1] = acc; }
          }
          const k = this.ph; o0[i] = Y[0][k]; if (o1) o1[i] = Y[1][k]; if (o2) o2[i] = Y[2][k]; if (o3) o3[i] = hasInlet ? Y[3][k] : 0; if (o4) o4[i] = hasISG ? Y[4][k] : 0; this.ph ^= 1;
        }
        return true;
      }
    }
    registerProcessor('engine-mech', MechProc);
  }
  return EngineDSP;
}
