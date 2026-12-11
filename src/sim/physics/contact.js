import { previewForce } from './preview-tire.js';
import { sqrt, abs, min, max, clamp, atan, sin, cos, smoothstep } from '../dmath.js';
import { tmpA, tmpB, tmpC, tmpD } from './scratch.js';

export function lowSpeedDampingWeight(vx, vy) {
  return 1 - smoothstep(0.5, 4, sqrt(vx * vx + vy * vy));
}

export function updateContact(dt) {
    const sp = this.spec, W = this.wheels;

    // --- suspension & tires ---
    const comp = [0, 0, 0, 0];
    for (const w of W) {
      // hardpoint world
      const H = this.q.rotate(w.hp, tmpA).add(this.pos);
      const Hv = this.pointVel(H, tmpB);
      // hardpoint accel (finite difference)
      w.aH.set((Hv.x - w.prevHv.x) / dt, (Hv.y - w.prevHv.y) / dt, (Hv.z - w.prevHv.z) / dt);
      w.prevHv.copy(Hv);
      const d = tmpC.copy(this.up).scale(-1); // suspension axis (down)
      // wheel center
      w.wc.copy(H).addScaled(d, w.s);
      const surf = this.surface.query(w.wc.x, w.wc.z, w.hint, this._surf);
      w.n.set(surf.nx, surf.ny, surf.nz);
      w.surf = surf.type; w.surfMu = surf.mu; w.surfDrag = surf.drag; w.trackD = surf.d;
      // distance from wheel center to ground plane along normal
      const dist = (w.wc.y - surf.y) * w.n.y; // plane through (x, surf.y, z)
      const defl = w.R - dist;
      // wheel center velocity
      const wv = tmpD.copy(Hv).addScaled(d, w.sv);
      let Fz = 0;
      if (defl > 0) {
        const deflRate = -(wv.x * w.n.x + wv.y * w.n.y + wv.z * w.n.z);
        Fz = sp.tireVertK * w.therm.vertFactor() * defl + sp.tireVertC * deflRate;
        if (Fz < 0) Fz = 0;
      }
      w.contact = Fz > 0;
      w.Fz = Fz;
      w.defl = defl;
      // contact point
      w.cp.copy(w.wc).addScaled(w.n, -(w.R - max(0, defl)));
      // tire frame on ground
      const cs = cos(w.steer), sn = sin(w.steer);
      w.fwd.set(this.fwd.x * cs + this.left.x * sn, this.fwd.y * cs + this.left.y * sn, this.fwd.z * cs + this.left.z * sn);
      const fn = w.fwd.dot(w.n);
      w.fwd.addScaled(w.n, -fn).norm();
      w.lat.crossVecs(w.n, w.fwd);

      const vcp = this.pointVel(w.cp, tmpB);
      const Vx = vcp.x * w.fwd.x + vcp.y * w.fwd.y + vcp.z * w.fwd.z;
      const Vy = vcp.x * w.lat.x + vcp.y * w.lat.y + vcp.z * w.lat.z;
      w.Vx = Vx; w.Vy = Vy;
      const Rl = w.R - max(0, defl) * 0.3; // effective rolling radius
      w.Rl = Rl;
      const aVx = abs(Vx);
      // transient slip (implicit relaxation)
      const sx = sp.relaxLong, sy = sp.relaxLat;
      w.u = (w.u + dt * (w.omega * Rl - Vx)) / (1 + dt * aVx / sx);
      w.v = (w.v + dt * (-Vy)) / (1 + dt * aVx / sy);
      // limit deflection states (tire can't deflect infinitely)
      w.u = clamp(w.u, -sx * 1.5, sx * 1.5);
      w.v = clamp(w.v, -sy * 1.2, sy * 1.2);
      if (!w.contact) { w.u *= 0.9; w.v *= 0.9; }
      w.kappa = w.u / sx;
      const tanA = w.v / sy;
      w.alpha = atan(tanA);
      // camber relative to ground (positive gamma -> force toward +lat)
      const ci = w.front ? 0 : 1;
      // Small-angle body roll term relative to this wheel's road normal.
      // Equals the legacy left.y on a horizontal surface.
      const rollS = this.left.dot(w.n);
      // camber to ground: static + body roll + link camber gain in bump + caster (steered fronts)
      let inward = -sp.staticCamber[ci] + (w.left ? rollS : -rollS) + (sp.camberGain ? sp.camberGain[ci] : 0) * w.compression;
      if (w.front && sp.caster) inward += (w.left ? -1 : 1) * sin(sp.caster) * w.steer;
      w.camberIn = inward;
      w.camber = w.left ? -inward : inward;
      const tm = w.front ? this.tireF : this.tireR;
      const gT = w.therm.gripFactor();
      const ge = w.camber * (w.fy >= 0 ? 1 : -1) * min(1, abs(w.fy) / (Fz * 0.3 + 1)); // camber toward the lateral load helps
      const my = gT * (1 + 0.9 * ge - 12 * ge * ge);
      const mx = gT * (1 - 3 * inward * inward);
      const out = this.previewTire === 'r5' ? previewForce(this,w,tm,dt,Fz,surf.mu) : this.previewTire === 'legacy' ? tm.forces(w.kappa,tanA,Fz,surf.mu,0,this._tireOut,1,1,1) : tm.forces(w.kappa, tanA, Fz, surf.mu, w.camber, this._tireOut, mx, my, w.therm.stiffFactor());
      let fx = out.fx, fy = out.fy;
      // low-speed damping (prevents jitter when stationary)
      // Near-rest stabilization must not activate during a high-speed lateral slide.
      // Use the local contact-plane translation speed, not just its forward component.
      const lowF = lowSpeedDampingWeight(Vx, Vy);
      if (this.previewTire !== 'r5' && lowF > 0 && Fz > 0) {
        const cdamp = 1.6 * Fz * lowF;
        fx += -(Vx - w.omega * Rl) * cdamp * 0.15;
        fy += -Vy * cdamp;
        const lim = tm.mu(Fz, surf.mu) * Fz;
        const m = sqrt(fx * fx + fy * fy);
        if (m > lim) { fx *= lim / m; fy *= lim / m; }
      }
      // surface drag (grass/gravel rolling)
      if (Fz > 0 && surf.drag > 0) fx -= surf.drag * Fz * clamp(Vx * 0.5, -1, 1);
      w.fx = fx; w.fy = fy; w.util = out.util;
      w.slipVel = sqrt((w.omega * Rl - Vx) * (w.omega * Rl - Vx) + Vy * Vy);
      {
        const Ps = abs(fx * (w.omega * Rl - Vx)) + abs(fy * Vy);
        const latOut = Fz > 1 ? (w.left ? -fy : fy) / Fz : 0;
        const onTrack = surf.type === 0 || surf.type === 1 || surf.type === 4 || surf.type === 5;
        w.therm.update(dt, Fz > 0 ? Ps * (onTrack ? 1 : 0.4) : 0, abs(w.omega * Rl), Fz, inward, latOut, this.speed);
      }

      // total tire force vector
      const Ft = tmpB.set(
        w.n.x * Fz + w.fwd.x * fx + w.lat.x * fy,
        w.n.y * Fz + w.fwd.y * fx + w.lat.y * fy,
        w.n.z * Fz + w.fwd.z * fx + w.lat.z * fy,
      );
      const Fd = Ft.dot(d); // along suspension axis (negative = pushes wheel up)
      w.Fd = Fd;
      // in-plane remainder -> chassis at roll-center height above contact
      const Fp = tmpD.copy(Ft).addScaled(d, -Fd);
      // longitudinal part reacts through the links at the anti-dive/squat height,
      // lateral part at the roll-centre height
      const fl = Fp.dot(w.fwd);
      const anti = w.front ? (fl < 0 ? (sp.antiDive || 0) : 0) : (fl > 0 ? (sp.antiSquat || 0) : (sp.antiLift || 0));
      const pl = tmpC.copy(w.fwd).scale(fl);
      this.applyForceAt(pl, tmpA.copy(w.cp).addScaled(this.up, anti * sp.cgHeight));
      Fp.sub(pl);
      const rc = sp.rollCenter[w.front ? 0 : 1];
      // (2) the lateral force runs along the line from the contact patch through the roll centre:
      // its vertical link component loads the tyre directly (geometric load transfer) and lifts the body
      // at the roll centre on the centreline. Without it the moment Fy*rc is lost.
      const half = (w.front ? sp.trackF : sp.trackR) / 2;
      const J = Fp.dot(this.left) * (w.left ? -1 : 1) * rc / half;
      w.Fd += J;
      this.applyForceAt(this.up.clone().scale(J), w.cp.clone().addScaled(this.up, rc).addScaled(this.left, (w.left ? -1 : 1) * half));
      this.applyForceAt(Fp, tmpA.copy(w.cp).addScaled(this.up, rc));
      tmpC.copy(this.up).scale(-1);
      comp[w.i] = this.sStatic - w.s;
    }
    return comp;
}
