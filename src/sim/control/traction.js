import { sqrt, abs, min, max, clamp, lerp, sign, atan, atan2, smoothstep, PI } from '../dmath.js';
import { G } from '../physics/scratch.js';

const DEG = PI / 180;
const FREE_SLIP = 3; // a slip target nothing reaches: kappa saturates at 1.5
const SLIDE_HOLD = 1; // [s]

// DRIFT stays out of a slide the driver is holding. What the driven wheels may spin grows in continuous steps:
//   ease  the rear is stepping out: the body turned 2-8 deg (tilt), or the rear tyres near their peak slip angle
//   free  the car is drifting, and not turning into a spin
const drift = { tilt: 0, ease: 0, free: 0 };

function updateDrift(car, dt) {
  const { x, z } = car.vLocal, speed = sqrt(x * x + z * z), angle = atan2(abs(x), abs(z)), moving = smoothstep(1, 4, speed);
  // lets go slowly: a change of direction and a corner exit pass through zero angle with the tyres still spinning
  const slide = car._tcSlide = max(smoothstep(8 * DEG, 15 * DEG, angle) * moving, (car._tcSlide || 0) - dt / SLIDE_HOLD);
  // how fast the angle grows (betaRate in drift-steering.js): a deep but steady drift has a high yaw rate as well, so
  // that alone would take it for a spin. acc is proper acceleration, gravity included
  const { acc, left, fwd } = car;
  const ax = acc.x * left.x + (acc.y - G) * left.y + acc.z * left.z, az = acc.x * fwd.x + (acc.y - G) * fwd.y + acc.z * fwd.z;
  const growth = sign(x) * ((z * ax - x * az) / max(1, speed * speed) - car._angVelLocalY());
  // a spin: in a quarter of a second the angle is far beyond the steering lock. Not at the speed of a donut
  const beyond = abs(atan2(x, z)) + growth * 0.25 - car.spec.maxSteer;
  const spin = smoothstep(12 * DEG, 34 * DEG, beyond) * smoothstep(5, 10, speed);
  let aR = 0;
  for (const w of car.wheels) if (!w.front) aR += abs(w.v / car.spec.relaxLat) * 0.5;
  drift.tilt = smoothstep(2 * DEG, 8 * DEG, angle) * moving;
  drift.ease = max(drift.tilt, slide, smoothstep(0.4, 1.1, aR / car.tireR.aPeak) * moving);
  drift.free = slide * (1 - spin);
}

function driftTarget(w, tm, gripTarget) {
  // grass, gravel: full power there ends in a spin that no countersteer catches
  const loose = w.surf === 2 || w.surf === 3, free = loose ? 0 : drift.free;
  // spinning front wheels only push a drifting 4WD wide, so those stop at their peak slip
  if (w.front) return lerp(gripTarget, tm.kPeak, free);
  const stepOut = tm.kPeak * 5;
  return lerp(gripTarget, stepOut, loose ? drift.tilt : drift.ease) + (FREE_SLIP - stepOut) * free;
}

export function tractionControl(dt, throttle) {
    const sp = this.spec, W = this.wheels;
    if (this.tcDrift) updateDrift(this, dt); // with the throttle closed as well
    // traction control: holds driven-wheel slip at a target instead of slamming the throttle shut.
    //  - target slip = combined-slip budget: whatever the tyre isn't using sideways is available for drive
    //  - torque reduction from a fast PI on the slip excess (smooth, no on/off hunting, no mid-corner lift)
    //  - mild stability term: a growing power-oversteer slide lowers the target
    if (this.tc && this.tcLegacy && this.gear > 0) { // previous on/off TC, kept only for A/B tests
      const sOf = (w) => { const tm = w.front ? this.tireF : this.tireR; const a = w.kappa / tm.kPeak, b = (w.v / sp.relaxLat) / tm.aPeak; return sqrt(a * a + b * b) * (w.kappa > 0 ? 1 : 0.6); };
      let ks = 0; for (const w of W) if (w.driven || !w.front) ks = max(ks, sOf(w));
      if (ks > 1.02) this._tcCut = min(1, (this._tcCut || 0) + dt * 12); else this._tcCut = max(0, (this._tcCut || 0) - dt * 4);
      throttle *= 1 - this._tcCut * 0.9;
    } else if (this.tc && this.gear > 0 && throttle > 0.02) {
      let ex = -Infinity; // no grounded driven axle yet; negative errors are valid
      const vz = this.vLocal.z;
      const beta = vz > 3 ? atan(this.vLocal.x / vz) : 0;
      // power oversteer = the body slides opposite to the way it is rotating (rear stepping out)
      const yr = this._angVelLocalY();
      // power oversteer = rear axle slip angle running ahead of the front (not the body slip a car
      // naturally carries in a fast corner) while the body slides opposite to its rotation
      let aF = 0, aR = 0;
      for (const w of W) { const a = abs(w.v / sp.relaxLat); if (w.front) aF += a * 0.5; else aR += a * 0.5; }
      // TC SPORT is an explicit electronic-control setting, independent of steering assistance.
      // A moderate slide is allowed; only one heading for a
      // spin (deep angle, or the angle still growing fast) is trimmed
      const sport = this.tcSport;
      const bRate = abs(beta) - (this._bPrevTC ?? abs(beta)); this._bPrevTC = abs(beta);
      // DRIFT never shrinks its slip targets for a growing or deep slide.
      const over = this.tcDrift || beta * yr >= 0 ? 0 : sport ? clamp(max((abs(beta) - 0.44) / 0.12, (bRate / dt - 1.6) / 1.5 * (abs(beta) > 0.25 ? 1 : 0)), 0, 1)
        : clamp(max(((aR - aF) / this.tireR.aPeak - 0.25) / 0.45, (abs(beta) - 0.06) / 0.08), 0, 1);
      // per driven axle: a lone unloaded inside wheel spinning is handled by the brake-TC below (the open side of
      // the diff); the engine is only cut when the axle as a whole is over its slip target
      for (const a of this.driveAxles) {
        const tm = a.w[0].front ? this.tireF : this.tireR;
        let kL = 0, kH = -9, kTs = 0, n = 0;
        for (const w of a.w) {
          if (!w.contact) continue;
          const latUse = min(1, abs(w.v / sp.relaxLat) / tm.aPeak);
          // combined-slip budget: drive slip allowed shrinks with lateral use but never to zero, so the car
          // can still hold speed through a corner (only an actual slide pulls it further down)
          const gripTarget = tm.kPeak * (0.45 + 0.45 * sqrt(max(0, 1 - latUse * latUse)));
          let kT = this.tcDrift ? driftTarget(w, tm, gripTarget)
            : (sport && abs(beta) > 0.1) && !w.front ? tm.kPeak * 5 : gripTarget;
          if (!w.front) kT *= max(0.15, 1 - 0.85 * min(1, over));
          w._kT = kT; kTs += kT; n++;
          kL = n === 1 ? w.kappa : min(kL, w.kappa); kH = max(kH, w.kappa);
        }
        if (!n) continue;
        const kAx = kL + 0.25 * (kH - kL);
        ex = max(ex, (kAx - kTs / n) / tm.kPeak);
      }
      if (Number.isFinite(ex)) {
        this._tcI = clamp((this._tcI || 0) + ex * dt * 30, 0, 0.97);
        this._tcCut = clamp(ex * 2.4 + this._tcI, 0, 0.97);
      } else {
        // No grounded driven wheels: discard stale slip-control state. The limiter
        // still protects engine speed; slip control resumes from fresh measurements on landing.
        this._tcI = 0;
        this._tcCut = 0;
      }
      // stability: a growing power slide trims torque progressively (never a sudden full lift)
      if (Number.isFinite(ex) && vz > 5 && over > 0) this._tcCut = max(this._tcCut || 0, min(0.85, over * 0.6));
    } else { this._tcI = max(0, (this._tcI || 0) - dt * 6); this._tcCut = 0; this._bPrevTC = undefined; }
    const tcScale = this.tc && !this.tcLegacy ? 1 - (this._tcCut || 0) : 1;
    this.throttleEff = throttle * tcScale;
    return { throttle, tcScale };
}
