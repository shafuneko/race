import { abs, min, max, clamp, sign, smoothstep } from '../dmath.js';
import { tractionControl } from '../control/traction.js';
import { engineBraking } from '../control/engine-braking.js';
import { updateBrakes } from '../control/brakes.js';
import { distributeTorque } from './differential.js';

export function updatePowertrain(dt, throttle, brake) {
    const sp = this.spec;
    const W = this.wheels;
    const rpm = this.rpm;
    // shifting
    let clutchCap;
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= sp.shiftTime * 0.45 && this.gear !== this.shiftTarget) this.gear = this.shiftTarget;
      clutchCap = 0;
      if (this.shiftTimer <= 0) this.postShift = 0.09;
      // auto blip / cut: match target rpm
      const rw = this.inputShaft();
      const target = rw * this.gearRatio(this.shiftTarget);
      throttle = this.engineW < target ? 1 : 0;
    } else {
      // auto clutch: slip at low engine speed to avoid stall and allow launch
      const autoC = smoothstep(sp.idleRpm + 150, sp.idleRpm + 1700 + throttle * 1200, rpm);
      const pedal = 1 - this.input.clutch;
      const locked = this._clutchLocked && rpm > sp.idleRpm + 300 ? 1 : 0;
      let eng = max(autoC, locked);
      if (this.postShift > 0) { this.postShift -= dt; eng *= 1 - this.postShift / 0.09; }
      clutchCap = min(pedal, eng) * sp.clutchMaxTorque;
      // re-engagement after a shift: the clutch takes up about the engine's own torque while the revs settle,
      // instead of dumping the flywheel's speed difference into the rear tyres as a jolt (a DCT hands torque over)
      if (this.postShift > -0.12 && this.postShift <= 0.09) { this.postShift -= this.postShift <= 0 ? dt : 0; clutchCap = min(clutchCap, abs(this.engineT || 0) * 1.25 + 60 + max(0, -this.postShift) * 3000); }
      if (this.gear === 0) clutchCap = 0;
    }
    // rev limiter
    if (rpm > sp.limiterRpm) this.limiterCut = true;
    else if (rpm < sp.limiterRpm - 250) this.limiterCut = false;
    if (this.limiterCut) throttle = 0;
    // idle control
    if (rpm < sp.idleRpm + 100) throttle = max(throttle, clamp((sp.idleRpm + 100 - rpm) / 300, 0, 0.35));

    const tc = tractionControl.call(this, dt, throttle);
    throttle = tc.throttle; const tcScale = tc.tcScale;
    const fr = sp.engineFriction[0] + sp.engineFriction[1] * rpm;
    let Twot = this.engineTorqueWOT(rpm);
    // turbo: boost follows throttle x exhaust energy (spool vs rpm) with a lag; adds torque on top of the NA curve
    if (sp.turbo) {
      const [a, b] = sp.turbo.spool, u = clamp((rpm - a) / (b - a), 0, 1), spool = u * u * (3 - 2 * u);
      const tgt = throttle * (0.15 + 0.85 * spool);
      const tau = tgt > this.boost ? sp.turbo.up * (1.4 - 0.6 * spool) : sp.turbo.down;
      this.boost += (tgt - this.boost) * min(1, dt / tau);
      if (!(this.boost >= 0 && this.boost <= 1.5)) this.boost = 0;
      Twot *= 1 + sp.turbo.boost * this.boost;
    } else this.boost = 0;
    let Te = throttle * (Twot + fr) - fr;
    // TC removes drive torque (ignition/torque cut) down to zero - it never turns into engine braking
    if (tcScale < 1 && Te > 0) Te *= tcScale;
    if (Te > 0) Te *= sp.drivetrainEff;
    Te = engineBraking.call(this, dt, Te);
    const Gr = this.gearRatio();
    const rollT = (w) => 0.012 * w.Fz * w.Rl * clamp(w.omega * 2, -1, 1);
    updateBrakes.call(this, dt, throttle, brake, rollT);
    // axle aggregates
    const DA = this.driveAxles;
    for (const a of DA) {
      a.om = (a.w[0].omega + a.w[1].omega) * 0.5;
      a.I2 = a.w[0].inertia + a.w[1].inertia;
      a.L = a.w[0]._load + a.w[1]._load;
    }
    // clutch: implicit lock against the driveline (input shaft = sum k_a * axle speed)
    let Tc = 0;
    if (Gr !== 0 && clutchCap > 0) {
      const Ie = sp.engineInertia;
      let win = 0, idInv = 0, lterm = 0;
      for (const a of DA) { win += a.k * a.om; idInv += a.k * a.k / a.I2; lterm += a.k * a.L / a.I2; }
      const slip = this.engineW - Gr * win;
      const Tlock = (slip + dt * (Te / Ie + Gr * lterm)) / (dt * (1 / Ie + Gr * Gr * idInv));
      // slipper: limit the clutch torque that drags the wheels (engine slower than the gearbox side)
      const capN = this._eb > 0 && Tlock < 0 ? clutchCap * (1 - 0.85 * this._eb) : clutchCap;
      Tc = clamp(Tlock, -capN, clutchCap);
      this._clutchLocked = abs(Tlock) <= clutchCap && abs(slip) < 5;
    } else this._clutchLocked = false;
    this.clutchT = Tc;

    // engine update
    this.engineW += (Te - Tc) / sp.engineInertia * dt;
    if (this.engineW < 300 * Math.PI / 30) this.engineW = 300 * Math.PI / 30;
    // over-rev from the wheels (missed shift / runaway): the clutch slips rather than spin the engine past ~1.25x limiter
    const wMax = sp.limiterRpm * 1.25 * Math.PI / 30;
    if (!(this.engineW <= wMax)) this.engineW = this.engineW === this.engineW ? wMax : sp.idleRpm * Math.PI / 30;

    const Tin = Tc * Gr;
    distributeTorque.call(this, dt, Tin);
    // wheel spin integration with Coulomb brakes
    for (const w of W) {
      // (1) drive, tyre and Coulomb brake together; if the wheel would cross the ground speed in this step,
      // stop it there and give the body the tyre impulse the wheel actually took (equal and opposite).
      // Before: the wheel was snapped but the body kept the full tyre force, so below ~30 km/h the braking
      // force could exceed the brake torque and depended on the time step.
      const om0 = w.omega + (w.driveT - rollT(w)) / w.inertia * dt;
      const bImp = w.brakeT / w.inertia * dt;
      let om;
      if (w.contact) {
        const og = (w.Vx || 0) / w.Rl;
        let o3 = om0 - w.fx * w.Rl / w.inertia * dt;
        o3 = abs(o3) <= bImp ? 0 : o3 - sign(o3) * bImp;
        if ((om0 - og) * (o3 - og) < 0) {
          const dF = (o3 - og) * w.inertia / (w.Rl * dt);
          this.applyForceAt({ x: w.fwd.x * dF, y: w.fwd.y * dF, z: w.fwd.z * dF }, w.cp);
          w.fx += dF; om = og;
        } else om = o3;
      } else {
        om = om0 * (1 - min(1, dt * 0.4));                          // airborne: bearing / brake drag
        om = abs(om) <= bImp ? 0 : om - sign(om) * bImp;
      }
      // safety net: tread speed within ground speed + 70 m/s
      const lim = (abs(w.Vx || 0) + 70) / w.Rl;
      w.omega = !(om === om) ? 0 : clamp(om, -lim, lim);
    }
}
