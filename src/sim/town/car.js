import { Car } from '../car.js';
import { buildSpec } from '../carspec.js';
import { applyImpulse } from '../collide.js';

export function townSpec() {
  return buildSpec('F', 'RWD', null, 'FA20', 'TOY_86');
}

export class TownCar extends Car {
  constructor(surface, spec = townSpec(), tireMode = 'r5') {
    super(spec, surface, tireMode);
    this.isPlayer = true; this.auto = false; this.manual = false; this.lever = 'P'; this.creep = true; this.tireStartT = 40;
    this.near = []; this._nearT = 0; this.hits = []; this._foot = this._rest = 0;
  }

  // D and R need the brake and a near stop, as the shift lock and good sense do.
  select(lever) {
    if (this.manual || lever === this.lever) return true; if ((lever === 'R' || lever === 'P' || this.lever === 'R' || this.lever === 'P') && this.speed > 1.4) return false;
    this.lever = lever; this.gear = lever === 'R' ? -1 : lever === 'D' ? 1 : 0; this.shiftTimer = 0; this.shiftTarget = this.gear; return true;
  }
  // Preserve the 86's six ratios and use the FA20 power band at full throttle.
  _autoGearbox(dt) {
    if (this.manual || this.lever !== 'D') return; if (this.gear < 1) { this.gear = this.shiftTarget = 1; return; }
    const g = this.gear, foot = this.input.throttle, k = foot > this._foot ? 6 : .9; this._foot += (foot - this._foot) * Math.min(1, dt * k); this._rest = Math.max(0, this._rest - dt); if (this.shiftTimer > 0 || this._rest > 0) return;
    const w = Math.max(0, this.vLocal.z) / this.spec.wheelRadius * 30 / Math.PI, f = this._foot * this._foot, rpm = w * this.gearRatio(g);
    if (g < this.spec.gears.length && rpm > 2100 + (this.spec.redline - 2300) * f && w * this.gearRatio(g + 1) > 1050 + 500 * f) { this.shift(1); this._rest = .55; } else if (g > 1 && rpm < 1000 + 1500 * f && w * this.gearRatio(g - 1) < this.spec.redline - 500) { this.shift(-1); this._rest = .4; }
  }
  step(dt) {
    const inp = this.input, park = inp.handbrake, brake = inp.brake; if (this.lever === 'P' && !this.manual) { inp.handbrake = 1; inp.brake = Math.max(brake, .6); }
    super.step(dt); inp.handbrake = park; inp.brake = brake;
  }
  _drivetrain(dt, throttle, brake) {
    super._drivetrain(dt, throttle, brake);
    // The torque converter pulls the car to walking pace. Act on the body: the tyres still hold it on the brake.
    const dir = this.manual ? 0 : this.lever === 'D' ? 1 : this.lever === 'R' ? -1 : 0; if (!dir || !this.creep || this.input.handbrake) return;
    const v = this.vLocal.z * dir, f = 620 * Math.max(0, Math.min(1, (2.1 - v) / 1.5)) * (1 - Math.min(1, brake * 1.4)); if (f <= 0) return;
    this.force.x += this.fwd.x * f * dir; this.force.y += this.fwd.y * f * dir; this.force.z += this.fwd.z * f * dir;
  }
  // The plan rectangle of the body.
  box(out = {}) {
    const [L, W] = this.spec.dims, l = Math.hypot(this.fwd.x, this.fwd.z) || 1, zc = this.spec.wheelbase * (.5 - this.spec.frontWeight); out.fx = this.fwd.x / l; out.fz = this.fwd.z / l; out.hz = L / 2; out.hx = W / 2; out.x = this.pos.x + out.fx * zc; out.z = this.pos.z + out.fz * zc; return out;
  }
  _walls(dt) {
    const before = this.lastWallImpact || 0; super._walls(dt); if ((this.lastWallImpact || 0) > before) this.wallTag = this.surface._o.wall?.tag; if ((this._nearT -= dt) <= 0) { this._nearT = .04; this.surface.postsNear(this.pos.x, this.pos.z, 3.4, this.near); }
    if (!this.near.length) return; const b = this.box(BOX);
    for (const p of this.near) {
      if (p.off) continue; const dx = p.x - b.x, dz = p.z - b.z, u = dx * b.fx + dz * b.fz, v = dx * b.fz - dz * b.fx; if (Math.abs(u) > b.hz + p.r || Math.abs(v) > b.hx + p.r) continue;
      const cu = Math.max(-b.hz, Math.min(b.hz, u)), cv = Math.max(-b.hx, Math.min(b.hx, v)); let nu = u - cu, nv = v - cv, d = Math.hypot(nu, nv), pen;
      if (d > 1e-5) { pen = p.r - d; if (pen <= 0) continue; nu /= d; nv /= d; } else { const eu = b.hz - Math.abs(u), ev = b.hx - Math.abs(v); if (eu < ev) { nu = Math.sign(u) || 1; nv = 0; pen = eu + p.r; } else { nu = 0; nv = Math.sign(v) || 1; pen = ev + p.r; } }
      // Normal from the post into the car.
      const nx = -(nu * b.fx + nv * b.fz), nz = -(nu * b.fz - nv * b.fx), px = b.x + cu * b.fx + cv * b.fz, pz = b.z + cu * b.fz - cv * b.fx; this.bump(px, pz, nx, nz, pen, dt, p.tag);
    }
  }
  bump(px, pz, nx, nz, pen, dt, tag) {
    const rx = px - this.pos.x, rz = pz - this.pos.z, w = this.angVel.y, vx = this.vel.x + w * rz, vz = this.vel.z - w * rx, vn = vx * nx + vz * nz, cr = rz * nx - rx * nz, k = 1 / this.mTot + cr * cr / this.I.y; let j = Math.min(pen, .05) * 20 / k * dt; if (vn < 0) j -= 1.12 * vn / k;
    let ix = nx * j, iz = nz * j; const tx = vx - nx * vn, tz = vz - nz * vn, tl = Math.hypot(tx, tz); if (tl > .001) { const ex = tx / tl, ez = tz / tl, ct = rz * ex - rx * ez, jt = Math.min(.3 * j, tl / (1 / this.mTot + ct * ct / this.I.y)); ix -= ex * jt; iz -= ez * jt; }
    applyImpulse(this, ix, iz, rx, rz); if (pen > .002) { const m = Math.min(pen, .3) * .7; this.pos.x += nx * m; this.pos.z += nz * m; }
    if (vn < -.3) { this.wallHit = Math.max(this.wallHit, Math.min(1, -vn / 12)); this.hits.push({ v: -vn, tag, x: px, z: pz }); }
  }
}
const BOX = {};
