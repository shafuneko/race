// CPU driver. Drives the same physics car as the player through car.input (TC / ABS / auto gears on).
//  - speed: quasi-steady lap profile (laptime.js) computed with the grip this driver dares to use (skill)
//  - steering: pure pursuit on the racing line + a lateral offset, counter-steer from body slip
//  - traffic: follows a slower car, picks the side with room to pass, keeps space when side by side
//  - recovery: stuck, facing backwards, far off or upside down -> back on track (World.recoverOpp)
import { idealLap } from './laptime.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// share of the grip a car can reliably be driven at (spec.aiCap) used in corners / braking, per difficulty
export const AI_LEVELS = {
  easy: { name: 'やさしい', grip: 0.82, aggr: 0.2 },
  normal: { name: 'ふつう', grip: 0.9, aggr: 0.45 },
  hard: { name: 'つよい', grip: 0.95, aggr: 0.7 },
  ace: { name: 'エース', grip: 0.99, aggr: 0.9 },
};

export class AIDriver {
  constructor({ grip = 0.88, aggr = 0.5, seed = 1, name = 'CPU', noTraffic = false } = {}) {
    this.grip = grip; this.aggr = aggr; this.name = name; this.noTraffic = noTraffic; this.rng = mulberry(seed * 7919 + 17);
    this.hold = true;
  }
  attach(o, world) {
    const tr = world.track; this.tr = tr; this.N = tr.N; this.rl = tr.racingLine();
    const sp = o.car.spec;
    this.gripEff = this.grip * (sp.aiCap || 0.95);
    this.vp = idealLap(tr, { ...sp, tire: { ...sp.tire, mu0: sp.tire.mu0 * this.gripEff } }).v;
    this.vscale = new Float32Array(tr.N).fill(1);   // learnt per-section caution (slides / running wide)
    this.learnT = 0;
    o.car.auto = true; o.car.tc = true; o.car.abs = true; o.car.noReverse = true;
    // signed curvature of the racing line (+ = left)
    const N = this.N, rl = this.rl, X = new Float64Array(N), Z = new Float64Array(N);
    for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
    this.K = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 4 + N) % N, b = (i + 4) % N;
      const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i];
      // cross(a, b) with world z = -Y: a left turn has negative x-z cross
      this.K[i] = -2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a]));
    }
    this.fh = { i: -1 }; this.fp = {};
    this.off = 0; this.offT = 0; this.steer = 0; this.follow = Infinity;
    this.stuckT = 0; this.wrongT = 0; this.farT = 0; this.flipT = 0; this.tick = 0;
    this.lapVar = 1; this.lastS = 0;
  }
  onRecover() { this.off = 0; this.offT = 0; this.steer = 0; this.stuckT = 0; this.wrongT = 0; this.farT = 0; this.flipT = 0; this.graceT = 1.5; }
  idx(s) { const L = this.tr.length; s -= L * Math.floor(s / L); return Math.floor(s / this.tr.ds) % this.N; }

  // traffic scan (every few ms): nearest conflicting car ahead, cars alongside
  _traffic(o, world) {
    const tr = this.tr, L = tr.length, me = o.car, v = Math.max(0, me.vLocal.z);
    const myD = o.d;
    let follow = Infinity, offT = 0, pushed = false;
    this.sideL = false; this.sideR = false;
    const others = [{ car: world.car, s: world.s, d: world.d }];
    for (const q of world.opps) if (q !== o) others.push(q);
    for (let k = others.length - 1; k >= 0; k--) if (others[k].car === me) others.splice(k, 1);
    let bestGap = Infinity;
    for (const q of others) {
      if (!(isFinite(q.s) && isFinite(q.d))) continue;
      let ds = q.s - o.s; ds -= L * Math.round(ds / L);
      const qv = q.car.vLocal.z;
      // alongside: keep a car's width of space (more for the player); if the track runs out of room, the car
      // further back yields; never steer across into the car next to you
      const isP = q.car.isPlayer, space = isP ? 3.4 : 3.0;
      if (Math.abs(ds) < 6) {
        const dd = myD - q.d;
        if (Math.abs(dd) < space) {
          offT += (dd >= 0 ? 1 : -1) * (space + 0.1 - Math.abs(dd)) * 1.2; pushed = true;
          if (dd < 0) this.sideL = true; else this.sideR = true;   // other car on my left / right
          const jm = this.idx(o.s), room = tr.hw[jm] - 1.2 - Math.abs(myD);
          if (ds > (isP ? -2.5 : -1) && room < (isP ? 1.4 : 0.8)) follow = Math.min(follow, qv - (isP ? 3 : 1.5));
        }
        continue;
      }
      if (ds <= 0 || ds > 30 + v * 0.9) continue;
      const j = this.idx(q.s);
      const myPathD = this.rl[j] + this.off;
      if (Math.min(Math.abs(q.d - myPathD), Math.abs(q.d - myD)) > 2.5) continue;   // not in my way
      const closing = v - qv;
      // time to contact: start braking early enough to sit behind it (≈ 0.8 g)
      if (closing > 0) { const gap = ds - (q.car.isPlayer ? 9 : 7); const vSafe = qv + Math.sqrt(Math.max(0, 2 * 8 * Math.max(0, gap))); follow = Math.min(follow, vSafe); }
      if (closing < 0.3 && ds > 14) continue;                    // pulling away / far enough
      if (ds < bestGap) {
        bestGap = ds;
        // room either side of that car (inside the track edges)
        const hw = tr.hw[j] - 1.2;
        const roomL = hw - q.d, roomR = q.d + hw;               // +d = left
        const need = 2.6 - this.aggr * 0.5 + (q.car.isPlayer ? 0.6 : 0);
        const want = roomL > roomR ? (roomL > need ? q.d + 2.75 : null) : (roomR > need ? q.d - 2.75 : null);
        if (want != null && (this.aggr > 0.3 || closing > 2)) offT = clamp(want, -hw, hw) - this.rl[j];
        else follow = Math.min(follow, Math.max(0, qv + (ds - 9) * 0.35));
        // even while moving over, don't run into the back of it
        if (ds < (q.car.isPlayer ? 11 : 9) && Math.abs(q.d - myD) < 2.4) follow = Math.min(follow, qv - 1);
      }
    }
    this.follow = follow === follow ? Math.max(0, follow) : Infinity;
    // just after the start keep the grid lane and merge gradually; otherwise drift back to the line when clear
    if (this.laneT > 0) offT = (bestGap < Infinity || pushed) ? offT : (myD - this.rl[this.idx(o.s)]) * Math.min(1, this.laneT / 3);
    this.offT = (bestGap < Infinity || pushed || this.laneT > 0) ? offT : 0;
  }

  drive(o, world, dt) {
    const car = o.car, inp = car.input, tr = this.tr;
    inp.handbrake = 0; inp.clutch = 0;
    if (this.hold) { inp.throttle = 0; inp.brake = 1; inp.steer = 0; this.steer = 0; return; }
    const v = car.vLocal.z, sp = Math.max(0, v);
    if (this.laneT > 0) this.laneT -= dt;
    if ((this.tick++ % 8) === 0 && !this.noTraffic) this._traffic(o, world);
    this.off += clamp(this.offT - this.off, -3 * dt, 3 * dt);
    // ---- steering (Stanley on the front axle): heading error to the path + lateral error, curvature feed-forward
    const wb = car.spec.wheelbase, aF = wb * (1 - car.spec.frontWeight);
    const fx = car.pos.x + car.fwd.x * aF, fz = car.pos.z + car.fwd.z * aF;
    const pf = tr.project(fx, fz, this.fh, this.fp);
    const pathD = (s) => { const k = this.idx(s), h = tr.hw[k] - 1.1; return clamp(this.rl[k] + this.off, -h, h); };
    const i0 = this.idx(pf.s), i1 = this.idx(pf.s + 3);
    const ey = pf.d - pathD(pf.s);                               // + = left of the path
    // path direction = track tangent tilted by the slope of the lateral offset
    const slope = (pathD(pf.s + 3) - pathD(pf.s - 3)) / 6;
    const tx = tr.tx[i0] + tr.lx[i0] * slope, tz = tr.tz[i0] + tr.lz[i0] * slope;
    const epsi = Math.atan2(tx * car.left.x + tz * car.left.z, tx * car.fwd.x + tz * car.fwd.z);   // + = path turns left of the nose
    const kff = this.K[this.idx(pf.s + sp * 0.12)];
    const ff = Math.atan(wb * kff) * (1 + 0.0009 * sp * sp);
    let delta = epsi + Math.atan2(-1.6 * ey, sp + 2.5) + ff;
    // a car alongside: the line correction may not steer into it (only what the corner itself needs)
    if (this.sideL) delta = Math.min(delta, ff + 0.01);
    if (this.sideR) delta = Math.max(delta, ff - 0.01);
    void i1;
    const beta = Math.atan2(car.vLocal.x, Math.max(3, Math.abs(v)));
    delta += 0.6 * beta * smooth(3, 10, sp);                     // catch slides
    const maxS = car.spec.maxSteer;
    const want = clamp(delta / maxS, -1, 1);
    this.steer += clamp(want - this.steer, -9 * dt, 9 * dt);
    inp.steer = this.steer;
    // ---- speed
    const look = this.idx(o.s + Math.max(2, sp * 0.22));
    let vt = this.vp[look] * this.vscale[look] * this.lapVar;
    if (Math.abs(this.off) > 1) vt *= 0.985;                     // off-line costs a little
    vt = Math.min(vt, this.follow);
    const e = vt - v;
    let thr = 0, brk = 0;
    if (e > 1) thr = 1;
    else if (e > -0.6) thr = clamp(0.4 + e * 0.5, 0, 1);
    else brk = clamp((-e - 0.6) * 0.2, 0, 1);
    if (Math.abs(beta) > 0.16) thr *= 0.35;                      // big slide: ease off
    // just touched another car: ease off and let the gap open instead of leaning on it
    if (car.touchT > 0) { car.touchT -= dt; if (car.touchBy && car.touchBy.isPlayer) { thr *= 0.55; this.offT += 0; } }
    inp.throttle = thr; inp.brake = brk;
    // learn: a slide or running wide here -> approach this part of the lap a little slower from now on
    this.learnT -= dt;
    if (this.learnT <= 0 && sp > 12 && (Math.abs(beta) > 0.11 || Math.abs(ey) > 1.6)) {
      this.learnT = 0.5;
      const ic = this.idx(o.s), N = this.N;
      for (let k = -90; k <= 10; k++) { const q = (ic + k + N) % N; this.vscale[q] = Math.max(0.86, this.vscale[q] * (k > -50 ? 0.985 : 0.993)); }
    }
    // ---- lap-to-lap variation
    if (o.s < this.lastS - tr.length / 2) this.lapVar = 1 - this.rng() * 0.012 * (1.2 - this.aggr);
    this.lastS = o.s;
    // ---- recovery
    if (this.graceT > 0) { this.graceT -= dt; return; }
    const fwdDot = car.fwd.x * tr.tx[this.idx(o.s)] + car.fwd.z * tr.tz[this.idx(o.s)];
    this.stuckT = sp < 1.5 ? this.stuckT + dt : 0;
    this.wrongT = fwdDot < -0.2 ? this.wrongT + dt : 0;
    this.farT = Math.abs(o.d) > tr.hw[this.idx(o.s)] + 7 ? this.farT + dt : 0;
    this.flipT = car.up.y < 0.4 ? this.flipT + dt : 0;
    if (this.stuckT > 3 || this.wrongT > 2 || this.farT > 4 || this.flipT > 1.5) world.recoverOpp(o);
  }
}
