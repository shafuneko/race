import { Car } from '../car.js';
import { buildSpec } from '../carspec.js';
import { applyImpulse } from '../collide.js';

export function townSpec() {
  return buildSpec('F', 'RWD', null, 'FA20', 'TOY_86');
}

export class TownCar extends Car {
  constructor(surface, spec = townSpec(), tireMode = 'r5') {
    super(spec, surface, tireMode);
    this.isPlayer = true;
    this.near = []; this._nearT = 0; this.hits = [];
  }
  // The dashboard and reversing camera read the actual race gearbox.
  get lever() { return this.gear < 0 ? 'R' : this.gear ? 'D' : 'N'; }
  step(dt) {
    if (this.scrape && (this.scrape.t -= dt) <= 0) this.scrape = null;
    super.step(dt);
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
    if (tl > .5) this.scrape = { x: px, z: pz, vt: tl, t: .08, tag };
    applyImpulse(this, ix, iz, rx, rz); if (pen > .002) { const m = Math.min(pen, .3) * .7; this.pos.x += nx * m; this.pos.z += nz * m; }
    if (vn < -.3) { this.wallHit = Math.max(this.wallHit, Math.min(1, -vn / 12)); this.hits.push({ v: -vn, tag, x: px, z: pz }); }
  }
}
const BOX = {};
