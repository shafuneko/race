// Quasi-steady-state lap-time simulation along the minimum-curvature line.
// Used for medal targets per layout (how fast a perfect driver could go).
export function idealLap(track, spec) {
  const N = track.N, ds = track.ds, rl = track.racingLine();
  const X = new Float64Array(N), Z = new Float64Array(N), Y = new Float64Array(N), K = new Float64Array(N);
  for (let i = 0; i < N; i++) { X[i] = track.x[i] + track.lx[i] * rl[i]; Z[i] = track.z[i] + track.lz[i] * rl[i]; Y[i] = track.y[i]; }
  for (let i = 0; i < N; i++) {
    const a = (i - 6 + N) % N, b = (i + 6) % N;
    const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i];
    const cr = ax * bz - az * bx;
    K[i] = Math.abs(2 * cr / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a])));
  }
  const g = 9.81, m = spec.mass, mu = spec.tire.mu0 * 0.9;
  const h = spec.cgHeight, L = spec.wheelbase, wf = spec.frontWeight;
  const tract = spec.drive === 'AWD' ? mu * g : spec.drive === 'RWD' ? mu * g * (1 - wf) / (1 - mu * h / L) : mu * g * wf / (1 + mu * h / L);
  let pk = 0; for (const [r, t] of (spec.torqueCurveFull || spec.torqueCurve)) pk = Math.max(pk, t * r * Math.PI / 30);
  const P = pk * spec.drivetrainEff * 0.88; // average usable power across the gear spread
  const drag = (v) => 0.5 * spec.rho * spec.CdA * v * v + 0.012 * m * g;
  const cDown = 0.5 * spec.rho * Math.max(0, -(spec.ClA[0] + spec.ClA[1])) / m; // downforce per v² per kg
  const grip = (v) => mu * (g + cDown * v * v); // available acceleration incl. aero
  const vmax = new Float64Array(N);
  for (let i = 0; i < N; i++) { const den = K[i] - mu * cDown; vmax[i] = den <= 1e-6 ? 90 : Math.min(90, Math.sqrt(mu * g / den)); }
  const v = Float64Array.from(vmax);
  // sprint: rolling start from the runway (the hidden connector and runway are not part of the run)
  const sp = track.sprint, q0 = sp ? Math.floor((track.layout.quickS || 0) / ds) : 0;
  if (sp) for (let i = 0; i < N; i++) if (track.hiddenI[i] || i <= q0) v[i] = Math.min(v[i], track.layout.quickV || 16);
  const latUse = (vv, i) => Math.min(1, vv * vv * K[i] / grip(vv));
  for (let pass = 0; pass < 2; pass++) {
    // forward (acceleration), friction-circle limited
    for (let k = 1; k < 2 * N; k++) {
      const i = k % N, p = (k - 1) % N;
      const vp = v[p];
      const f = Math.sqrt(Math.max(0, 1 - latUse(vp, p) ** 2));
      const slope = (Y[i] - Y[p]) / ds;
      const a = Math.min(tract * f * grip(vp) / (mu * g), P / (m * Math.max(vp, 3))) - drag(vp) / m - g * slope;
      v[i] = Math.min(v[i], Math.sqrt(Math.max(1, vp * vp + 2 * a * ds)));
    }
    // backward (braking)
    for (let k = 2 * N - 1; k > 0; k--) {
      const i = (k - 1) % N, n = k % N;
      const vn = v[n];
      const f = Math.sqrt(Math.max(0, 1 - latUse(vn, n) ** 2));
      const slope = (Y[n] - Y[i]) / ds;
      const a = grip(vn) * 0.97 * f + drag(vn) / m + g * slope;
      v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * a * ds));
    }
  }
  let t = 0;
  if (sp) { const a = Math.floor(track.layout.startS / ds), b = Math.floor(sp.finishS / ds); for (let i = a; i < b; i++) t += ds / v[i]; }
  else for (let i = 0; i < N; i++) t += ds / v[i];
  return { time: t, v };
}
export function medals(ideal) {
  return [['PLATINUM', ideal * 1.04], ['GOLD', ideal * 1.07], ['SILVER', ideal * 1.11], ['BRONZE', ideal * 1.17]];
}
