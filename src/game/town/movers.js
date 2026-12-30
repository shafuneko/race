// Draws the vehicles of the street between two steps of the clock, standing on the ground as it slopes.
import * as THREE from 'three';
import { PAINTS } from './cars.js';

const M = new THREE.Matrix4(), F = new THREE.Vector3(), L = new THREE.Vector3(), U = new THREE.Vector3(), Q = new THREE.Quaternion(), G = {}, BLINK = .7 * .52;
const paints = Object.fromEntries(Object.entries(PAINTS).map(([k, l]) => [k, l.map((c) => new THREE.Color(c))]));
export const paintOf = (kind, tint) => paints[kind][Math.min(paints[kind].length - 1, Math.floor(tint * paints[kind].length))];

// Frame of a body at (x, z) heading (fx, fz), its axles `af` ahead and `ar` behind the origin. `tip` lays it on its side.
export function stand(S, x, z, fx, fz, af, ar, out, tip = 0, half = 0) {
  const yf = S.height(x + fx * af, z + fz * af), yr = S.height(x + fx * ar, z + fz * ar), run = af - ar, s = (yf - yr) / run, g = S.terrain(x, z, G); F.set(fx, s, fz).normalize(); L.set(fz, g.gx * fz - g.gz * fx, -fx).normalize(); U.crossVectors(F, L).normalize(); L.crossVectors(U, F);
  let y = yr - s * ar; if (tip) { Q.setFromAxisAngle(F, -tip); L.applyQuaternion(Q); U.applyQuaternion(Q); y += Math.abs(Math.sin(tip)) * half; }
  out.makeBasis(L, U, F); out.setPosition(x, y, z); return out;
}

export class Movers {
  constructor(world, fleet, { fine = 30, low = false } = {}) { this.w = world; this.fleet = fleet; this.fine = fine; this.low = low; this.at = new THREE.Vector3(); }
  // Where a vehicle or walker is at the moment of drawing.
  static mid(c, k, out) { let fx = c.ofx + (c.fx - c.ofx) * k, fz = c.ofz + (c.fz - c.ofz) * k; const l = Math.hypot(fx, fz) || 1; out.x = c.ox + (c.px - c.ox) * k; out.z = c.oz + (c.pz - c.oz) * k; out.fx = fx / l; out.fz = fz / l; return out; }
  // `back`: how far behind the camera vehicles are drawn too, for the mirrors.
  draw(camera, k, back = 16) {
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], S = this.w.S, near = this.fine * this.fine, p = P;
    for (const c of this.w.traffic.list) {
      if (c.two) continue; Movers.mid(c, k, p); const dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz; if (dx * fx + dz * fz < -back || d > 90000) continue; stand(S, p.x, p.z, p.fx, p.fz, c.af, c.ar, M);
      const on = c.beat < BLINK, left = on && (c.hazard || c.side > 0) ? 1 : 0, right = on && (c.hazard || c.side < 0) ? 1 : 0; this.fleet.put(c.kind, d < near ? 0 : 1, M, paintOf(c.kind, c.tint), c.brake && c.state !== 'parked' && c.state !== 'wreck' ? 1 : 0, left, right, c.roll, c.steer);
    }
  }
}
const P = {};
