// Fictional GT race car "KAZE GT" (GT3-class: slicks, aero, sequential box, race brakes). Engine position (F/M/R) x drive (FWD/RWD/AWD).
// Units: SI. Car local frame: +X left, +Y up, +Z forward. Origin = CG.
// Layout-dependent values (weight distribution, inertia, springs, ARB, brake bias, tires, diffs)
// are derived so every combination is a plausibly engineered car rather than a swapped parameter.
import { sqrt, clamp, PI } from './dmath.js';
import { ENGINES, DEFAULT_MOTOR } from './engines.js';
import { CARS, DEFAULT_CAR } from './cars.js';

const BASE = {
  name: 'KAZE GT',
  unsprungF: 36, unsprungR: 39,
  wheelbase: 2.57,
  trackF: 1.52,
  trackR: 1.54,
  wheelRadius: 0.34,       // 30/68-18 slick
  tireVertK: 310000,
  tireVertC: 450,
  relaxLong: 0.1,
  relaxLat: 0.24,          // stiff slick carcass: quick, precise build-up of side force
  hardpointY: 0.05,
  damperKnee: 0.12,
  damperHighFactor: 0.45,
  travelBump: 0.055,
  travelDroop: 0.05,
  bumpStopK: 450000,
  rollCenter: [0.04, 0.08],
  staticCamber: [-1.6 * PI / 180, -1.4 * PI / 180],
  camberRollFactor: 0.55,
  toe: [0, 0.12 * PI / 180],
  maxSteer: 0.5,  // ~29° lock, quick race rack
  steerRatio: 11,
  ackermann: 0.45,
  CdA: 0.84,
  ClA: [-1.3, -1.8],   // GT3-class splitter + wing + diffuser: ~5.7 kN of downforce at 200 km/h
  rho: 1.225,
  // 4.0L naturally aspirated straight-six, race spec (~520 PS @ 8500)
  torqueCurve: [
    [1000, 300], [2000, 340], [3000, 390], [4000, 430], [5000, 460], [6000, 478],
    [6500, 480], [7000, 475], [7500, 462], [8000, 445], [8500, 430], [9000, 400], [9500, 300],
  ],
  sound: 'I6_NA', // engine sound preset (src/game/enginesound/presets.js)
  engineInertia: 0.16,
  engineFriction: [20, 0.007],
  idleRpm: 1200,
  redline: 9000,
  limiterRpm: 9200,
  gears: [3.0, 2.15, 1.68, 1.38, 1.17, 1.02], // sequential
  reverse: 3.0,
  finalDrive: 3.6,
  shiftTime: 0.05,
  clutchMaxTorque: 900,
  brakeMaxTorque: 11000,
  handbrakeTorque: 2000,
};

export const ENGINE_POS = { F: 'フロント', M: 'ミッド', R: 'リア' };
export const DRIVE = { FWD: '前輪駆動', RWD: '後輪駆動', AWD: '4WD' };

// front weight fraction by engine position x drive
const WEIGHT = {
  F: { FWD: 0.61, RWD: 0.53, AWD: 0.56 },
  M: { FWD: 0.47, RWD: 0.43, AWD: 0.45 },
  R: { FWD: 0.43, RWD: 0.39, AWD: 0.41 },
};
const INERTIA = { // engine mass near CG -> lower polar moment
  F: { pitch: 2050, yaw: 2250, roll: 520 },
  M: { pitch: 1750, yaw: 1900, roll: 500 },
  R: { pitch: 2150, yaw: 2350, roll: 510 },
};

export function layoutCode(engine, drive, motor = DEFAULT_MOTOR, car = DEFAULT_CAR) {
  if (car && car !== DEFAULT_CAR && CARS[car]) return car; // fixed cars: one record set per car
  // records are kept per layout x engine (the reference straight-six keeps the original short codes)
  return engine + (drive === 'FWD' ? 'F' : drive === 'RWD' ? 'R' : '4') + (motor && motor !== DEFAULT_MOTOR ? '-' + motor : '');
}
export function layoutName(engine, drive) {
  if (drive === 'AWD') return `4WD（${ENGINE_POS[engine]}エンジン）`;
  return engine + (drive === 'FWD' ? 'F' : 'R');
}

export function buildSpec(engine = 'F', drive = 'RWD', setup = null, motor = DEFAULT_MOTOR, carId = DEFAULT_CAR) {
  const C = CARS[carId] && !CARS[carId].custom ? CARS[carId] : null;
  if (C) { engine = C.engine; drive = C.drive; motor = C.motor; }
  const s = JSON.parse(JSON.stringify(BASE));
  s.carId = CARS[carId] ? carId : DEFAULT_CAR; s.carName = (CARS[s.carId] || CARS[DEFAULT_CAR]).name;
  s.dims = (CARS[s.carId] || CARS[DEFAULT_CAR]).dims || [4.24, 1.78];
  s.aiCap = (CARS[s.carId] || CARS[DEFAULT_CAR]).aiCap || 0.95;
  s.engine = engine; s.drive = drive;
  if (!ENGINES[motor]) motor = DEFAULT_MOTOR;
  s.motor = motor;
  s.code = layoutCode(engine, drive, motor, s.carId);
  s.layoutName = layoutName(engine, drive);
  s.mass = 1250 + (drive === 'AWD' ? 60 : drive === 'FWD' ? -25 : 0) + (engine === 'F' ? 0 : 10);
  s.frontWeight = WEIGHT[engine][drive];
  s.cgHeight = engine === 'M' ? 0.46 : 0.47 + (drive === 'AWD' ? 0.01 : 0);
  s.inertia = { ...INERTIA[engine] };
  if (drive === 'AWD') { s.inertia.yaw += 60; s.inertia.pitch += 50; }
  // ---- engine type: power delivery, revs, engine braking, and its mass where the engine sits ----
  {
    const E = ENGINES[motor];
    s.motorName = E.name;
    s.torqueCurve = E.torque.map((p) => [p[0], p[1]]);
    s.redline = E.redline; s.limiterRpm = E.limiter; s.idleRpm = E.idle;
    s.engineInertia = E.inertia; s.engineFriction = [...E.friction]; s.sound = E.sound;
    s.turbo = E.turbo ? { ...E.turbo, spool: [...E.turbo.spool] } : null;
    // full-boost curve (for the lap-time model / displays)
    s.torqueCurveFull = s.torqueCurve.map(([r, t]) => [r, t * (1 + (s.turbo ? s.turbo.boost * (() => { const [a, b] = s.turbo.spool; const u = clamp((r - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); })() : 0))]);
    // mass at the engine's location: share carried by the front axle, distance to the CG
    const front = { F: 0.86, M: 0.23, R: -0.14 }[engine], dist = { F: 0.95, M: 0.55, R: 1.6 }[engine];
    const m0 = s.mass, dm = E.mass;
    s.mass = Math.round(m0 + dm);
    s.frontWeight = clamp((m0 * s.frontWeight + dm * front) / s.mass, 0.3, 0.7);
    const len = (E.length - 1) * 70;
    s.inertia.yaw = Math.round(s.inertia.yaw + dm * dist * dist + len);
    s.inertia.pitch = Math.round(s.inertia.pitch + dm * dist * dist + len);
    s.inertia.roll = Math.round(s.inertia.roll + dm * 0.04);
    s.cgHeight = +(s.cgHeight + E.cg).toFixed(3);
    // gearing keeps the same top speed at each engine's redline; clutch sized to the torque
    s.finalDrive = +(BASE.finalDrive * E.redline / BASE.redline).toFixed(3);
    s.clutchMaxTorque = Math.max(900, Math.round(Math.max(...s.torqueCurveFull.map((p) => p[1])) * 1.7));
  }
  // ---- specific car: its own chassis replaces the GT baseline ----
  if (C) {
    const k = (C.mass / s.mass) * C.inertiaScale * Math.pow(C.wheelbase / BASE.wheelbase, 2);
    s.inertia = { yaw: Math.round(s.inertia.yaw * k), pitch: Math.round(s.inertia.pitch * k), roll: Math.round(s.inertia.roll * (C.mass / s.mass) * C.inertiaScale) };
    for (const key of ['mass', 'frontWeight', 'cgHeight', 'wheelbase', 'trackF', 'trackR', 'wheelRadius', 'CdA', 'brakeMaxTorque', 'maxSteer', 'steerRatio', 'finalDrive', 'shiftTime']) s[key] = C[key];
    s.ClA = [...C.ClA]; s.gears = [...C.gears];
    s.relaxLat = C.tyre.relaxLat;
    s.clutchMaxTorque = Math.max(700, Math.round(Math.max(...s.torqueCurveFull.map((p) => p[1])) * 1.6));
  }
  s.unsprung = [s.unsprungF, s.unsprungF, s.unsprungR, s.unsprungR];
  if (drive !== 'RWD') { s.unsprung[0] += 3; s.unsprung[1] += 3; } // driveshafts / uprights
  s.wheelInertia = [drive === 'RWD' ? 1.0 : 1.12, drive === 'RWD' ? 1.0 : 1.12, drive === 'FWD' ? 1.0 : 1.15, drive === 'FWD' ? 1.0 : 1.15];
  s.drivetrainEff = drive === 'FWD' ? 0.93 : drive === 'RWD' ? 0.91 : 0.87;

  const g = 9.81;
  const axleLoad = [s.mass * g * s.frontWeight, s.mass * g * (1 - s.frontWeight)];
  // tires sized to the static corner load (wider tyres on the heavy axle)
  // racing slick: high grip, strong load sensitivity, peak ~6° then a gentle, readable fall-off
  // tread width (size, relative to a 245) : a wider tyre spreads the load over a bigger patch -> slightly more
  // peak grip and a stiffer cornering response
  const mk = (cornerLoad, By, mu0 = 1.55, w = 1, muX = 1) => ({ muX, mu0: mu0 * Math.pow(w, 0.1), Fz0: cornerLoad, loadSens: 0.18 / Math.pow(w, 0.5), Bx: 20 * Math.pow(w, 0.35), Cx: 1.55, Ex: 0.1, By: By * Math.pow(w, 0.35), Cy: 1.45, Ey: 0 });
  const TY = C ? C.tyre : null, TW = TY && TY.size ? TY.size : [1, 1];
  s.tire = mk(axleLoad[0] / 2, TY ? TY.By : 17, TY ? TY.mu0 : 1.85, TW[0], TY && TY.muX || 1);
  s.tireRear = mk(axleLoad[1] / 2, TY ? TY.By : 17, TY ? TY.mu0 : 1.85, TW[1], TY && TY.muX || 1);
  s.steerComp = C ? (C.steerComp ?? 0.02) : 0.012;   // rad of road-wheel angle per g on the front axle
  s.tireOptT = TY ? TY.optT : 92; s.pOpt = TY ? TY.pOpt : 190; s.slick = TY ? !!TY.slick : true; s.tireSize = TY && TY.size ? TY.size : [1, 1];

  // springs from ride frequency, dampers from damping ratio
  // race springs (~3 Hz) and well-damped race dampers: flat, settled platform, no bounce
  const freq = C ? C.ride : [2.9, 3.1];
  const zb = 0.6, zr = 0.9;
  s.springK = []; s.bumpC = []; s.reboundC = [];
  for (let i = 0; i < 4; i++) {
    const ax = i < 2 ? 0 : 1;
    const m = axleLoad[ax] / 2 / g - s.unsprung[i];
    const w = 2 * PI * freq[ax];
    const k = m * w * w;
    const cc = 2 * sqrt(k * m);
    s.springK.push(Math.round(k)); s.bumpC.push(Math.round(cc * zb)); s.reboundC.push(Math.round(cc * zr));
  }
  // anti-roll bars: roll-stiffness distribution = front weight + margin (stable, mild understeer)
  // the GT racer: stiffer in roll for the higher grip, and a little more front share so the limit is a gentle push
  const rsd = clamp(s.frontWeight + (drive === 'FWD' ? 0.02 : drive === 'RWD' ? 0.05 : 0.07) + (engine === 'R' ? 0.06 : engine === 'M' ? 0.04 : 0) + (C ? 0 : 0.05), 0.4, 0.78);
  const Ktot = (C ? C.rollK : 1150000) * s.mass / 1250;
  const tF2 = s.trackF * s.trackF, tR2 = s.trackR * s.trackR;
  s.arbK = [
    Math.max(3000, Math.round((rsd * Ktot / tF2 - s.springK[0]) / 2)),
    Math.max(3000, Math.round(((1 - rsd) * Ktot / tR2 - s.springK[2]) / 2)),
  ];
  // sharper front end: shift roll stiffness rearward a little (more front grip at the limit)
  if (!C) s.arbK = [Math.round(s.arbK[0] * 0.45), Math.round(s.arbK[1] * 1.35)];
  else {
    // specific cars: roll-stiffness split from their own target (road-derived chassis, stable at the limit)
    const rs = C.rsd;
    s.arbK = [Math.max(3000, Math.round((rs * Ktot / tF2 - s.springK[0]) / 2)), Math.max(3000, Math.round(((1 - rs) * Ktot / tR2 - s.springK[2]) / 2))];
  }
  s.brakeBias = clamp(s.frontWeight + (C ? C.biasAdd : 0.12), 0.5, 0.72);
  // suspension geometry (double wishbone F / multi-link R)
  s.camberGain = [0.61, 0.52];   // rad of inward camber per m of bump
  s.caster = 7.5 * PI / 180;
  s.bumpSteer = [-0.08, 0.12];   // rad toe-in per m of bump (F slight toe-out, R toe-in = roll understeer)
  // anti-dive/squat would need link jacking forces to keep total load transfer correct; not modelled (0)
  s.antiDive = 0; s.antiSquat = 0; s.antiLift = 0;
  s.ambientStartTire = 32;

  // differentials
  const open = { preload: 8, powerRamp: 0, coastRamp: 0 };
  if (drive === 'FWD') { s.lsdF = { preload: 25, powerRamp: 0.22, coastRamp: 0.08 }; s.lsdR = open; s.split = 1; }
  if (drive === 'RWD') { s.lsdF = open; s.lsdR = C && C.lsd ? { ...C.lsd } : { preload: 100, powerRamp: 0.5, coastRamp: 0.3 }; s.split = 0; }
  if (drive === 'AWD') {
    s.lsdF = { preload: 20, powerRamp: 0.15, coastRamp: 0.05 };
    s.lsdR = { preload: 50, powerRamp: 0.4, coastRamp: 0.2 };
    s.split = engine === 'F' ? 0.4 : engine === 'M' ? 0.35 : 0.3; // front torque fraction
    s.center = { preload: 12, visc: 22 };
  }
  // ---- setup (user adjustable). defaults = engineered baseline above ----
  const drivenAxleLsd = drive === 'FWD' ? s.lsdF : s.lsdR;
  const def = {
    springF: Math.round(s.springK[0] / 1000), springR: Math.round(s.springK[2] / 1000), // N/mm
    bumpF: 1, bumpR: 1, reboundF: 1, reboundR: 1,
    arbF: Math.round(s.arbK[0] / 1000), arbR: Math.round(s.arbK[1] / 1000),          // N/mm
    rideF: 0, rideR: 0,                // mm
    camberF: C ? -2.6 : -3.2, camberR: C ? -1.9 : -2.4,      // deg
    toeF: -0.04, toeR: 0.15,               // deg, + = toe-in
    pressF: C ? 200 : 140, pressR: C ? 200 : 140,          // gauge kPa cold; slick ~190 at 85°C
    brakeBias: Math.round(s.brakeBias * 100), // %
    lsdPre: drivenAxleLsd.preload, lsdPow: Math.round(drivenAxleLsd.powerRamp * 100), lsdCoast: Math.round(drivenAxleLsd.coastRamp * 100),
  };
  s.setupDefaults = def;
  const st = s.setup = { ...def, ...(setup || {}) };
  const r = (v, a, b) => clamp(+v, a, b);
  for (const f of SETUP_FIELDS) st[f.key] = r(st[f.key], f.min, f.max);
  s.springK = [st.springF * 1000, st.springF * 1000, st.springR * 1000, st.springR * 1000];
  // dampers keep their damping ratio relative to the baseline spring, scaled by the click factor
  const dScale = (i, k0) => sqrt(s.springK[i] / k0);
  const k0 = [def.springF * 1000, def.springF * 1000, def.springR * 1000, def.springR * 1000];
  for (let i = 0; i < 4; i++) {
    const f = dScale(i, k0[i]);
    s.bumpC[i] = Math.round(s.bumpC[i] * f * (i < 2 ? st.bumpF : st.bumpR));
    s.reboundC[i] = Math.round(s.reboundC[i] * f * (i < 2 ? st.reboundF : st.reboundR));
  }
  s.arbK = [st.arbF * 1000, st.arbR * 1000];
  s.rideOffset = [st.rideF / 1000, st.rideR / 1000];
  s.staticCamber = [st.camberF * PI / 180, st.camberR * PI / 180];
  s.toe = [st.toeF * PI / 180, st.toeR * PI / 180];
  s.pressCold = [st.pressF, st.pressR];
  s.brakeBias = st.brakeBias / 100;
  const lsd = { preload: st.lsdPre, powerRamp: st.lsdPow / 100, coastRamp: st.lsdCoast / 100 };
  if (drive === 'FWD') s.lsdF = lsd; else s.lsdR = lsd;
  return s;
}

export const SETUP_FIELDS = [
  { key: 'springF', group: 'バネ', label: 'フロント', unit: 'N/mm', min: 40, max: 300, step: 2 },
  { key: 'springR', group: 'バネ', label: 'リア', unit: 'N/mm', min: 40, max: 300, step: 2 },
  { key: 'bumpF', group: 'ダンパー', label: 'F 縮み', unit: '×', min: 0.5, max: 2, step: 0.05 },
  { key: 'reboundF', group: 'ダンパー', label: 'F 伸び', unit: '×', min: 0.5, max: 2, step: 0.05 },
  { key: 'bumpR', group: 'ダンパー', label: 'R 縮み', unit: '×', min: 0.5, max: 2, step: 0.05 },
  { key: 'reboundR', group: 'ダンパー', label: 'R 伸び', unit: '×', min: 0.5, max: 2, step: 0.05 },
  { key: 'arbF', group: 'スタビライザー', label: 'フロント', unit: 'N/mm', min: 0, max: 200, step: 2 },
  { key: 'arbR', group: 'スタビライザー', label: 'リア', unit: 'N/mm', min: 0, max: 200, step: 2 },
  { key: 'rideF', group: '車高', label: 'フロント', unit: 'mm', min: -15, max: 25, step: 1 },
  { key: 'rideR', group: '車高', label: 'リア', unit: 'mm', min: -15, max: 25, step: 1 },
  { key: 'camberF', group: 'アライメント', label: 'キャンバー F', unit: '°', min: -5, max: 0, step: 0.1 },
  { key: 'camberR', group: 'アライメント', label: 'キャンバー R', unit: '°', min: -5, max: 0, step: 0.1 },
  { key: 'toeF', group: 'アライメント', label: 'トー F', unit: '°', min: -0.4, max: 0.4, step: 0.02 },
  { key: 'toeR', group: 'アライメント', label: 'トー R', unit: '°', min: -0.4, max: 0.5, step: 0.02 },
  { key: 'pressF', group: 'タイヤ', label: '冷間内圧 F', unit: 'kPa', min: 130, max: 220, step: 2 },
  { key: 'pressR', group: 'タイヤ', label: '冷間内圧 R', unit: 'kPa', min: 130, max: 220, step: 2 },
  { key: 'brakeBias', group: 'ブレーキ', label: 'バランス（前）', unit: '%', min: 45, max: 80, step: 1 },
  { key: 'lsdPre', group: 'LSD', label: 'イニシャル', unit: 'Nm', min: 0, max: 300, step: 5 },
  { key: 'lsdPow', group: 'LSD', label: '加速側', unit: '%', min: 0, max: 90, step: 1 },
  { key: 'lsdCoast', group: 'LSD', label: '減速側', unit: '%', min: 0, max: 90, step: 1 },
];

export const FR20 = buildSpec('F', 'RWD');
