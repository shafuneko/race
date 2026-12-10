// Tyre thermal model: 3 surface zones (inner / middle / outer) + carcass/core,
// inflation pressure from core temperature (ideal gas), grip & stiffness factors.
// Brake discs: lumped thermal mass, pad friction vs temperature (cold bite / fade).
import { clamp, max, min, abs } from './dmath.js';

export const AMBIENT = 24; // °C
const K0 = 273.15;
const P_ATM = 101.325; // kPa; cold/hot values are gauge pressure
const C_SURF = 520;   // J/K per zone (thin tread layer)
const C_CORE = 9000;  // J/K carcass + air
const G_SC = 42;      // W/K zone <-> core
const G_ZZ = 7;       // W/K lateral conduction between zones
const T_OPT = 88;     // °C optimum tread temperature
export const P_OPT = 220; // kPa optimum hot pressure

export class TireThermal {
  // size: tread volume / width relative to a ~245 tyre (wider rubber = more mass + area to shed heat)
  constructor(pCold = 190, startT = 32, optT = T_OPT, pOpt = P_OPT, slick = false, size = 1) {
    this.pCold = pCold; this.optT = optT; this.pOpt = pOpt; this.slick = slick; this.size = size;
    this.reset(startT);
  }
  reset(t) {
    this.zone = [t, t, t]; this.core = t; this.w = [1, 1, 1];
    this.wear = 0;
  }
  get pressure() { return (this.pCold + P_ATM) * (K0 + this.core) / (K0 + AMBIENT) - P_ATM; }
  // grip multiplier from contact-weighted tread temperature + pressure
  gripFactor() {
    const z = this.zone, w = this.w;
    const T = (z[0] * w[0] + z[1] * w[1] + z[2] * w[2]) / 3;
    this.Teff = T;
    const d = T - this.optT;
    // slicks: narrow-ish window, very poor when cold; a ±10°C plateau around the optimum
    const dd = abs(d) < 10 ? 0 : (d < 0 ? d + 10 : d - 10);
    const ds = abs(d) < 8 ? 0 : (d < 0 ? d + 8 : d - 8);
    let f = this.slick ? (dd < 0 ? 1 - 1.0e-4 * dd * dd : 1 - 6e-5 * dd * dd) : (ds < 0 ? 1 - 4.6e-5 * ds * ds : 1 - 3.2e-5 * ds * ds);
    f = max(this.slick ? 0.68 : 0.72, f);
    const pr = (this.pressure - this.pOpt) / this.pOpt;
    f *= 1 - 0.55 * pr * pr;
    return f;
  }
  stiffFactor() {
    const p = this.pressure / this.pOpt;
    // stiffer carcass at higher pressure; colder rubber is also stiffer but less grippy
    return clamp(0.72 + 0.28 * p, 0.8, 1.2);
  }
  vertFactor() { return clamp(0.45 + 0.55 * this.pressure / this.pOpt, 0.7, 1.3); }
  // dt, slip power (W), rolling speed (m/s), Fz, camber toward inner (rad, + = top tilted in),
  // lateral force pushing contact toward outer shoulder (normalised, signed), speed for convection
  update(dt, Pslip, vRoll, Fz, camIn, latOut, speed) {
    const z = this.z || (this.z = [0, 0, 0]);
    // contact pressure distribution across tread
    const pr = this.pressure / this.pOpt - 1;
    let wI = 1 + 9 * camIn - 0.55 * latOut - 0.8 * pr;
    let wO = 1 - 9 * camIn + 0.55 * latOut - 0.8 * pr;
    let wM = 1 + 2.2 * pr;
    wI = max(0.15, wI); wO = max(0.15, wO); wM = max(0.2, wM);
    const sum = (wI + wM + wO) / 3;
    const w = this.w; w[0] = wI / sum; w[1] = wM / sum; w[2] = wO / sum;
    // sliding friction heat splits between rubber and road; most of a long slide's heat ends up in the road
    // (fresh, cool asphalt under the patch every instant), and a very fast slide shares even less with the tyre
    const surfP = Pslip * 0.58 / (1 + Pslip / 60000);
    // hysteresis (flexing) heats the carcass: ∝ load * speed, more when under-inflated
    const flex = 0.0115 * Fz * vRoll * (1 - 0.9 * pr);
    const S = this.size, cS = C_SURF * S, gSC = G_SC * S;
    const conv = (2 + 0.35 * speed) * S; // W/K per zone
    // the contact patch rolls onto cool road all the time: conduction into the asphalt cools the hot tread
    const road = Fz > 0 ? (1 + 0.1 * min(vRoll, 60)) * S : 0, Troad = AMBIENT + 12;
    const zz = this.zone;
    let toCore = 0;
    for (let i = 0; i < 3; i++) {
      const lat = (i > 0 ? zz[i - 1] - zz[i] : 0) + (i < 2 ? zz[i + 1] - zz[i] : 0);
      const q = surfP * w[i] / 3 + flex * 0.12 * w[i] - conv * (zz[i] - AMBIENT) - road * w[i] * (zz[i] - Troad) - gSC * (zz[i] - this.core) + G_ZZ * lat;
      z[i] = zz[i] + q / cS * dt;
      toCore += gSC * (zz[i] - this.core);
    }
    zz[0] = z[0]; zz[1] = z[1]; zz[2] = z[2];
    const coreCool = (4 + 0.45 * speed) * S;
    this.core += (toCore + flex * 0.64 - coreCool * (this.core - AMBIENT)) / (C_CORE * S) * dt;
  }
}

export class BrakeThermal {
  constructor(front) {
    this.C = front ? 5200 : 3400; // J/K
    this.T = 90;
  }
  reset(t = 90) { this.T = t; }
  // pad mu multiplier
  // race pads: bite builds to ~350°C, fade only above ~850°C
  factor() {
    const T = this.T;
    if (T < 350) return 0.8 + 0.2 * T / 350;
    if (T < 850) return 1;
    return max(0.6, 1 - (T - 850) * 0.0015);
  }
  update(dt, power, speed) {
    const tk = K0 + this.T; const cool = (4 + 2.1 * speed) + 4.8e-8 * tk * tk * tk; // conv + radiation-ish
    this.T += (power * 0.92 - cool * (this.T - AMBIENT)) / this.C * dt;
  }
}
