// Bodies that touch. A vehicle on its route needs no physics; the moment it is hit it becomes a loose body
// that slides, turns and comes to rest on the plan, and may well strike the next one.
import { overlap } from './bodies.js';
import { SHAPES } from './vehicles.js';
import { applyImpulse } from '../collide.js';

const GRIP = 6.4, NEAR = [], A = {}, B = {}, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Yaw inertia of a body L long and W wide.
const inertia = (c) => c.m * (c.L * c.L + c.W * c.W) / 12 * (c.two ? 1 : 1.15);

// Solve the normal impulse first, then friction at the contact point.
// The tangential lever arm generally differs from the normal one.
export function contactImpulse(vn, vt, invMass, an, at, ai, bn, bt, bi) {
  const rebound = .04 + .19 * Math.exp(-Math.abs(vn) / 5);
  const normal = Math.max(0, -vn * (1 + rebound)) / (invMass + an*an*ai + bn*bn*bi);
  const slip = vt + normal * (an*at*ai + bn*bt*bi);
  const friction = .36 * normal;
  const tangent = clamp(-slip / (invMass + at*at*ai + bt*bt*bi), -friction, friction);
  return { normal, tangent };
}

export class Contact {
  constructor(world) { this.w = world; this.pairs = new Map(); this.beat = 0; }

  // From rails to physics, keeping the speed it had.
  loosen(c) { if (c.state === 'loose') return; const v = c.state === 'drive' ? c.v : 0; c.vx = c.fx * v; c.vz = c.fz * v; c.spin = 0; c.rest = 0; c.state = 'loose'; c.crashed = this.w.time; c.v = 0; c.a = 0; c.back = 0; c.side = 0; c.brake = true; for (const e of c.plan) if (e.w.turn) this.w.traffic.users.get(e.w.i)?.delete(c); }
  push(c, ix, iz, rx, rz) { c.vx += ix / c.m; c.vz += iz / c.m; c.spin += clamp((rz * ix - rx * iz) / inertia(c), -6, 6); }

  // ---- every 20 ms: everyone else ----
  step(dt) {
    const w = this.w, all = w.bodies.all; for (const c of w.traffic.list) if (c.state === 'loose') this.#slide(c, dt); else if (c.state === 'wreck') { if (!c.stray && c.age > (c.hurt < 1.6 && !c.fallen ? 3 + c.who % 4 : 11 + c.hurt * 4 + c.who % 9)) w.traffic.resume(c); } if (++this.beat % 2) return;
    for (const a of all) {
      if (a.kind === 'player' || !a.who || a.kind === 'walker') continue; const p = a.who, moving = p.state === 'loose' || p.state === 'drive' && (p.v > .05 || p.v < -.05); if (!moving) continue;
      for (const b of w.bodies.near(a.x, a.z, a.hl + 4.4, NEAR)) {
        if (b === a || b.kind === 'player') continue; const q = b.who; if (q.state === 'drive' && p.state === 'drive' && b.kind !== 'walker' && p.id > q.id && q.v > .05) continue; if (b.kind === 'walker' && q.down) continue;
        w.traffic.body(p, A); if (b.kind === 'walker') w.walkers.body(q, B); else w.traffic.body(q, B); const h = overlap(A, B); if (h) this.#meet(p, q, h, b.kind === 'walker');
      }
    }
  }
  #meet(p, q, h, walker) {
    const w = this.w, { nx, nz, x, z, pen } = h, rax = x - p.px, raz = z - p.pz, rbx = x - q.px, rbz = z - q.pz, sp = p.state === 'loose' ? p.spin : 0, sq = q.state === 'loose' ? q.spin : 0, pvx = p.state === 'loose' ? p.vx : p.fx * p.v, pvz = p.state === 'loose' ? p.vz : p.fz * p.v, qvx = q.state === 'loose' || walker ? q.vx : q.state === 'drive' ? q.fx * q.v : 0, qvz = q.state === 'loose' || walker ? q.vz : q.state === 'drive' ? q.fz * q.v : 0;
    const rvx = qvx + sq * rbz - pvx - sp * raz, rvz = qvz - sq * rbx - pvz + sp * rax, vn = rvx * nx + rvz * nz;
    if (walker) { if (vn < -1.6 && pvx * nx + pvz * nz > 1.4) { w.walkers.fall(q, nx * -vn, nz * -vn); if (p.state === 'drive') this.#halt(p); w.note({ type: 'fall', x, z, v: -vn, by: p, who: q }); } else { w.walkers.nudge(q, nx, nz, Math.min(.12, pen + .01)); if (p.state === 'drive' && p.v > .3) p.v *= .5; } return; }
    // A brush at walking pace bends nothing: the one that ran up stops.
    if (vn > -1.3 && p.state === 'drive' && q.state !== 'loose') { if (vn < 0 || pen > .03) { const front = (x - p.px) * p.fx + (z - p.pz) * p.fz > 0; if (front || q.state !== 'drive') this.#part(p, nx, nz, pen); else this.#part(q, -nx, -nz, pen); } return; }
    if (vn >= 0 && pen < .02) return; const hard = -vn; this.loosen(p); this.loosen(q);
    const { normal, tangent } = contactImpulse(vn, rvx*nz - rvz*nx, 1/p.m + 1/q.m,
      raz*nx - rax*nz, raz*nz + rax*nx, 1/inertia(p),
      rbz*nx - rbx*nz, rbz*nz + rbx*nx, 1/inertia(q));
    const ix = nx*normal + nz*tangent, iz = nz*normal - nx*tangent;
    // Correct overlap separately so a deep contact cannot add kinetic energy.
    const gap = Math.min(.18, Math.max(0, pen-.003)) * .72 / (p.m + q.m);
    p.px -= nx * gap * q.m; p.pz -= nz * gap * q.m;
    q.px += nx * gap * p.m; q.pz += nz * gap * p.m;
    this.push(p, -ix, -iz, rax, raz); this.push(q, ix, iz, rbx, rbz); if (hard > .8) this.#crash(p, q, hard, x, z);
  }
  // Ease one car off the other along its route: n points from it towards what it touches.
  #part(c, nx, nz, pen) { const along = nx * c.fx + nz * c.fz, side = nx * c.fz - nz * c.fx, m = Math.min(pen, .08); c.x -= along * m; c.off -= side * m; if (along > .4) { c.v = Math.min(c.v, 0); c.a = 0; } else if (along > -.4) c.v = Math.min(c.v, 1.2); }
  // The driver of a car that knocked somebody down stops where he is.
  #halt(c) { this.loosen(c); c.vx *= .7; c.vz *= .7; }
  #crash(p, q, v, x, z) { for (const c of [p, q]) { if (c.two && !c.fallen && v > (c.cycle ? 1.3 : 2)) { c.fallen = (c.fz * (x - c.px) - c.fx * (z - c.pz)) > 0 ? -1 : 1; } c.hurt = Math.max(c.hurt || 0, v); } this.w.note({ type: 'crash', x, z, v, by: p, who: q }); }

  #slide(c, dt) {
    const S = this.w.S, a = (c.fallen ? 5 : GRIP) * dt, v0 = Math.hypot(c.vx, c.vz); if (v0 > a && !c.fallen && !c.two) {
      // Sliding tyres resist sideways motion more than rolling forwards.
      const lateral = c.vx * c.fz - c.vz * c.fx, drag = clamp(lateral, -dt * 3.8, dt * 3.8);
      c.vx -= drag * c.fz; c.vz += drag * c.fx;
    }
    const v = Math.hypot(c.vx,c.vz);
    if (v > a) { c.vx -= c.vx / v * a; c.vz -= c.vz / v * a; } else c.vx = c.vz = 0; const s = 7.5 * dt; c.spin = Math.abs(c.spin) > s ? c.spin - Math.sign(c.spin) * s : 0;
    c.ox = c.px; c.oz = c.pz; c.ofx = c.fx; c.ofz = c.fz; c.px += c.vx * dt; c.pz += c.vz * dt; const da = c.spin * dt, cs = Math.cos(da), sn = Math.sin(da), fx = c.fx * cs + c.fz * sn, fz = c.fz * cs - c.fx * sn; c.fx = fx; c.fz = fz; if (c.fallen) c.tip = clamp((c.tip || 0) + c.fallen * 4.2 * dt, -1.42, 1.42);
    // Corners against walls.
    for (const g of [1, -1]) for (const l of [1, -1]) { const rx = fx * c.L / 2 * g + fz * c.W / 2 * l, rz = fz * c.L / 2 * g - fx * c.W / 2 * l, h = S.wallAt(c.px + rx, c.pz + rz); if (!h) continue; const vx = c.vx + c.spin * rz, vz = c.vz - c.spin * rx, vn = vx * h.nx + vz * h.nz; c.px += h.nx * Math.min(h.pen, .2); c.pz += h.nz * Math.min(h.pen, .2); if (vn < 0) { const cr = rz * h.nx - rx * h.nz, j = -1.2 * vn / (1 / c.m + cr * cr / inertia(c)); this.push(c, h.nx * j, h.nz * j, rx, rz); if (vn < -1.5) this.w.note({ type: 'wall', x: c.px + rx, z: c.pz + rz, v: -vn, by: c }); } }
    if (!c.vx && !c.vz && !c.spin) { if ((c.rest += dt) > .35) { c.state = 'wreck'; c.age = 0; c.hazard = !c.two && !c.stray; } } else c.rest = 0;
  }

  // ---- every 5 ms: the player's car against its surroundings ----
  // Returns the impact speed of the hardest hit, and tells the world about it.
  player(car) {
    const w = this.w, b = car.box(BOX); A.x = b.x; A.z = b.z; A.fx = b.fx; A.fz = b.fz; A.hl = b.hz; A.hw = b.hx; let worst = 0;
    for (const o of w.bodies.near(b.x, b.z, 7.6, NEAR)) {
      if (o.kind === 'player') continue; const q = o.who, walker = o.kind === 'walker'; if (walker) { if (q.down) continue; w.walkers.body(q, B); } else w.traffic.body(q, B); const h = overlap(A, B, walker ? .04 : 0); if (!h) continue;
      const { nx, nz, x, z, pen } = h, rax = x - car.pos.x, raz = z - car.pos.z, W = car.angVel.y, loose = q.state === 'loose', sq = loose ? q.spin : 0, qvx = loose || walker ? q.vx : q.state === 'drive' ? q.fx * q.v : 0, qvz = loose || walker ? q.vz : q.state === 'drive' ? q.fz * q.v : 0, rbx = x - q.px, rbz = z - q.pz, mine = (car.vel.x + W * raz) * nx + (car.vel.z - W * rax) * nz;
      const rvx = qvx + sq * rbz - car.vel.x - W * raz, rvz = qvz - sq * rbx - car.vel.z + W * rax, vn = rvx * nx + rvz * nz;
      // Somebody walking into a car that stands still is not the driver's doing; a rider who does so falls like after any other knock.
      if (walker || q.two && !q.fallen && mine > .5) {
        const v = -vn; if (v < (walker ? .7 : .9) || mine < .5) { if (vn < 0 && q.state === 'drive') q.v = Math.min(q.v, .2); if (walker) w.walkers.nudge(q, nx, nz, pen); continue; }
        // The impact transfers momentum while the player stays in control.
        w.note({ type: 'person', x, z, v, own: mine, who: q, kind: o.kind }); if (walker) w.walkers.fall(q, nx * v, nz * v); else { this.loosen(q); q.fallen = (q.fz * (x - q.px) - q.fx * (z - q.pz)) > 0 ? -1 : 1; q.vx += nx * v * .8; q.vz += nz * v * .8; } applyImpulse(car, -nx * v * 60, -nz * v * 60, rax, raz); worst = Math.max(worst, v); continue;
      }
      const vt = rvx*nz - rvz*nx;
      if (Math.abs(vt) > .5) car.scrape = { x, z, vt: Math.abs(vt), t: .08, tag: 'panel' };
      if (vn >= 0 && pen < .01) continue;
      if (!loose && (vn < -.35 || pen > .06)) this.loosen(q);
      const free = q.state === 'loose';
      const { normal, tangent } = contactImpulse(vn, vt, 1/car.mTot + (free ? 1/q.m : 0),
        raz*nx - rax*nz, raz*nz + rax*nx, 1/car.I.y,
        rbz*nx - rbx*nz, rbz*nz + rbx*nx, free ? 1/inertia(q) : 0);
      const ix = nx*normal + nz*tangent, iz = nz*normal - nx*tangent;
      applyImpulse(car, -ix, -iz, rax, raz);
      if (free) { this.push(q, ix, iz, rbx, rbz); if (vn < -.25) q.rest = 0; }
      if (pen > .004) {
        const m = Math.min(pen - .004, .2) * .68, share = free ? q.m / (q.m + car.mTot) : 1;
        car.pos.x -= nx * m * share; car.pos.z -= nz * m * share;
        if (free) { q.px += nx * m * (1-share); q.pz += nz * m * (1-share); }
      }
      const v = -vn; if (v > .45) { if (q.two && v > 1.5 && !q.fallen) q.fallen = 1; q.hurt = Math.max(q.hurt || 0, v); w.note({ type: 'hit', x, z, v, own: mine, who: q, kind: o.kind }); worst = Math.max(worst, v); }
    }
    return worst;
  }

  // A car standing on somebody's drive is scenery until it is struck hard; then it joins the others.
  uproot(p, v) { const w = this.w; p.gone = true; for (const q of p.walls) q.off = true; for (const q of p.posts) q.off = true; const s = SHAPES[p.kind], c = w.traffic.stray(p.kind, p.x, p.z, p.yaw, p.tint); c.L = s.L; this.loosen(c); w.uprooted.push(p); return c; }
}
const BOX = {};
