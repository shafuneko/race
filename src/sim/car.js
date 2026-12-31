// Vehicle dynamics: 6-DOF sprung body + 4 unsprung wheel DOFs (vertical) + wheel spin,
// engine/clutch/gearbox/LSD with implicit lock solving, transient tire slip, aero.
import { V3, Q, abs, min, max, clamp } from './dmath.js';
import { TireModel } from './tire.js';
import { TireThermal, BrakeThermal } from './thermal.js';
import { G, tmpA } from './physics/scratch.js';
import { Wheel } from './physics/wheel.js';
import { updateSteering } from './physics/steering.js';
import { updateContact } from './physics/contact.js';
import { updateSuspension } from './physics/suspension.js';
import { applyAero } from './physics/aero.js';
import { integrateBody } from './physics/rigidbody.js';
import { resolveWalls } from './physics/walls.js';
import { autoGearbox } from './control/transmission.js';
import { updatePowertrain } from './physics/powertrain.js';

function interpCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return curve[curve.length - 1][1];
}

export class Car {
  constructor(spec, surface, tireMode = 'mf') {
    if (tireMode === 'r5') Object.defineProperty(this, 'previewTire', { value: 'r5', enumerable: true });
    else if (tireMode !== 'mf') throw new RangeError('Car tireMode must be mf or r5');
    this.surface = surface;
    this.auto = true; this.abs = true; this.tc = false; this.tcSport = false; this.tcDrift = false;
    this.tireStartT = 85; // tyre warmers
    this.setSpec(spec);
  }

  setSpec(spec) {
    this.spec = spec;
    this.tireF = new TireModel(spec.tire);
    this.tireR = new TireModel(spec.tireRear);
    this.mTot = spec.mass;
    this.mUns = spec.unsprung.reduce((a, b) => a + b, 0);
    this.mSpr = this.mTot - this.mUns;
    this.I = new V3(spec.inertia.pitch, spec.inertia.yaw, spec.inertia.roll); // about X(left), Y(up), Z(fwd)
    this.wheels = [0, 1, 2, 3].map((i) => new Wheel(i, spec));
    // static geometry
    const zWheel = spec.wheelRadius - spec.cgHeight; // wheel center y relative to CG at static ride
    this.sStatic = spec.hardpointY - zWheel;
    for (const w of this.wheels) {
      const axleLoad = this.mTot * G * (w.front ? spec.frontWeight : 1 - spec.frontWeight) / 2;
      const sprungLoad = axleLoad - w.mu * G;
      w.restLen = this.sStatic + sprungLoad / w.k + (spec.rideOffset ? spec.rideOffset[w.front ? 0 : 1] : 0); // spring free length (+ ride height)
      w.sMax = min(w.restLen, this.sStatic + spec.travelDroop + max(0, spec.rideOffset ? spec.rideOffset[w.front ? 0 : 1] : 0));
      w.sBump = this.sStatic - spec.travelBump; // fixed bump-stop position: lowering eats bump travel
      w.therm = new TireThermal(spec.pressCold ? spec.pressCold[w.front ? 0 : 1] : 190, this.tireStartT, spec.tireOptT || 88, spec.pOpt || 220, !!spec.slick, spec.tireSize ? spec.tireSize[w.front ? 0 : 1] : 1);
      w.brk = new BrakeThermal(w.front);
      w.sMin = w.sBump - 0.03;
    }
    // drivetrain
    this.engineW = spec.idleRpm * Math.PI / 30;
    this.gear = 1; // -1 R, 0 N, 1..6
    this.shiftTimer = 0; this.shiftTarget = 1; this.limiterCut = this.launchHold = false;
    this.clutch = 1; this.clutchT = 0; this.postShift = -1; this.engineT = 0;
    this.throttleEff = 0; this.boost = 0;
    // driven axles: k = torque fraction
    this.axles = [{ w: [this.wheels[0], this.wheels[1]], lsd: spec.lsdF }, { w: [this.wheels[2], this.wheels[3]], lsd: spec.lsdR }];
    const split = spec.split;
    this.driveAxles = [];
    if (split > 0) this.driveAxles.push({ ...this.axles[0], k: split });
    if (split < 1) this.driveAxles.push({ ...this.axles[1], k: 1 - split });
    for (const a of this.driveAxles) for (const w of a.w) w.driven = true;
    // body state
    this.pos = new V3(); this.q = new Q(); this.vel = new V3(); this.angVel = new V3();
    this.acc = new V3(); this.prevVel = new V3();
    this.force = new V3(); this.torque = new V3(); // world
    // derived each step
    this.fwd = new V3(); this.up = new V3(); this.left = new V3();
    this.speed = 0; this.vLocal = new V3();
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };
    this.time = 0;
    this.wallHit = 0;
    this._tireOut = { fx: 0, fy: 0, util: 0 };
    this._resetControlHistory();
    this._surf = { y: 0, nx: 0, ny: 1, nz: 0, mu: 1, drag: 0, type: 0, d: 0, s: 0, bump: 0 };
  }

  _angVelLocalY() { return this.q.irotate(this.angVel, this._avl || (this._avl = new V3())).y; }

  inputShaft() { let o = 0; for (const a of this.driveAxles) o += a.k * (a.w[0].omega + a.w[1].omega) * 0.5; return o; }

  get rpm() { return this.engineW * 30 / Math.PI; }

  _resetControlHistory() {
    this._tcI = this._tcCut = this._tcSlide = this._ebI = this._eb = this._overB = 0;
    this._bPrevTC = undefined;
    this._atCool = this._slideHold = this._limT = this._revTimer = 0;
    this._thrAT = undefined;
    this._clutchLocked = false;
    for (const w of this.wheels) {
      w.absI = w.tcI = w.tcB = 0; w.absP = 1;
      w._kPrev = w._absDir = w._kT = undefined;
    }
    this.controlEpoch = (this.controlEpoch || 0) + 1;
  }

  // Set the surface hint before _settle so stacked roads use the selected deck.
  reset(pos, yaw, keepThermal = false, trackHint = -1) {
    this._resetControlHistory();
    this.boost = 0; this.limiterCut = this.launchHold = false; this.postShift = -1; this.clutch = 1; this.clutchT = 0;
    this.engineT = this.throttleEff = 0; this.shiftTarget = 1; this.shiftDir = 0;
    if (!keepThermal) for (const w of this.wheels) { w.therm.reset(this.tireStartT); w.brk.reset(this.tireStartT > 50 ? 320 : 60); }
    this.pos.copy(pos);
    this.q.setFromYaw(yaw);
    this.vel.set(0, 0, 0); this.angVel.set(0, 0, 0); this.prevVel.set(0, 0, 0);
    this.engineW = this.spec.idleRpm * Math.PI / 30;
    this.gear = 1; this.shiftTimer = 0;
    for (const w of this.wheels) {
      w.s = this.sStatic + (this.spec.rideOffset ? this.spec.rideOffset[w.front ? 0 : 1] : 0); w.sv = 0; w.omega = 0; w.u = 0; w.v = 0; w.hint.i = trackHint; w.absP = 1;
      w.prevHv.set(0, 0, 0); w.aH.set(0, 0, 0); if(w._previewBrush!==undefined)w._previewBrush=undefined;
    }
    this._settle();
  }

  // drop the car so wheels touch the surface at static ride height
  _settle() {
    this._updateBasis();
    let sum = 0, n = 0;
    for (const w of this.wheels) {
      this.q.rotate(w.hp, tmpA).add(this.pos);
      const s = this.surface.query(tmpA.x, tmpA.z, w.hint, this._surf);
      const groundY = s.y;
      // desired CG height above ground at static
      sum += groundY; n++;
    }
    const gy = sum / n;
    // match orientation to ground normal (average)
    this.pos.y = gy + this.spec.cgHeight - 0.004;
    this._updateBasis();
  }

  _updateBasis() {
    this.q.rotate(tmpA.set(0, 0, 1), this.fwd);
    this.q.rotate(tmpA.set(0, 1, 0), this.up);
    this.q.rotate(tmpA.set(1, 0, 0), this.left);
  }

  // speed-of-point helper
  pointVel(p, out) {
    // v + w x (p - pos)
    const rx = p.x - this.pos.x, ry = p.y - this.pos.y, rz = p.z - this.pos.z;
    const w = this.angVel;
    out.x = this.vel.x + w.y * rz - w.z * ry;
    out.y = this.vel.y + w.z * rx - w.x * rz;
    out.z = this.vel.z + w.x * ry - w.y * rx;
    return out;
  }

  applyForceAt(F, p) {
    this.force.add(F);
    const rx = p.x - this.pos.x, ry = p.y - this.pos.y, rz = p.z - this.pos.z;
    this.torque.x += ry * F.z - rz * F.y;
    this.torque.y += rz * F.x - rx * F.z;
    this.torque.z += rx * F.y - ry * F.x;
  }

  engineTorqueWOT(rpm) { return interpCurve(this.spec.torqueCurve, rpm); }

  gearRatio(g = this.gear) {
    if (g > 0) return this.spec.gears[g - 1] * this.spec.finalDrive;
    if (g < 0) return -this.spec.reverse * this.spec.finalDrive;
    return 0;
  }

  shift(dir) {
    if (this.shiftTimer > 0) return;
    const ng = clamp(this.gear + dir, -1, this.spec.gears.length);
    if (ng === this.gear) return;
    this.shiftTarget = ng;
    this.shiftTimer = this.spec.shiftTime;
    this.shiftDir = dir;
  }

  // Forward paddle override in AT; normal automatic scheduling resumes after the shift and a short hold.
  paddleShift(dir) {
    if (!this.auto) return this.shift(dir);
    if ((dir !== 1 && dir !== -1) || this.shiftTimer > 0 || this.gear < 1) return;
    const target = this.gear + dir;
    if (target < 1 || target > this.spec.gears.length) return;
    // Start with the larger of wheel-imposed and ground-imposed RPM so that wheel lock and spin cannot hide over-rev.
    const shaft = max(abs(this.inputShaft()), abs(this.vLocal.z) / this.spec.wheelRadius);
    const targetRpm = shaft * this.gearRatio(target) * 30 / Math.PI;
    if (!Number.isFinite(targetRpm) || targetRpm >= this.spec.redline) return;
    this.shift(dir);
    this._atCool = max(this._atCool, this.shiftTimer + 0.6);
  }

  _autoGearbox(dt) { return autoGearbox.call(this, dt); }

  step(dt) {
    const inp = this.input;
    this.time += dt;
    this._updateBasis();
    this.q.irotate(this.vel, this.vLocal);
    this.speed = this.vel.len();
    this.force.set(0, 0, 0); this.torque.set(0, 0, 0);

    // in AT reverse, swap pedals
    let throttle = inp.throttle, brake = inp.brake;
    if (this.auto && this.gear === -1) { throttle = inp.brake; brake = inp.throttle; }
    // AT auto-hold / hill-start assist: stopped with no pedal, the brakes hold the car (no rolling back down a
    // 13% grade at a standing start); any throttle releases it
    if (this.auto && abs(this.vLocal.z) < 0.6 && this.speed < 0.8 && throttle < 0.05 && brake < 0.05 && !inp.handbrake) brake = 0.45;
    // reverse is for manoeuvring: limited to ~30 km/h
    if (this.gear === -1 && this.speed > 8.3) throttle = 0;

    this._autoGearbox(dt);

    // Legacy stage order is part of the regression contract. Do not reorder these calls.
    updateSteering.call(this);
    const W = this.wheels;
    const comp = updateContact.call(this, dt);
    updateSuspension.call(this, dt, comp);
    this._drivetrain(dt, throttle, brake);
    applyAero.call(this);
    integrateBody.call(this, dt);

    // walls
    this.wallHit = max(0, this.wallHit - dt);
    if (this.wallContact) this.wallContact.t = max(0, this.wallContact.t - dt);
    this._walls(dt);

    for (const w of W) w.angle += w.omega * dt;
  }

  _drivetrain(dt, throttle, brake) { return updatePowertrain.call(this, dt, throttle, brake); }

  _walls(dt) { return resolveWalls.call(this, dt); }
}
