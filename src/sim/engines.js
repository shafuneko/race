// Engine catalogue: what the engine does to the car, not just how it sounds.
//   torque   : full-load torque curve WITHOUT boost [rpm, Nm]
//   redline / limiter / idle [rpm]
//   inertia  : rotating inertia (crank + flywheel + clutch) [kg m²]  -> how fast revs rise/fall, blip response
//   friction : [Nm, Nm/rpm] internal friction + pumping              -> engine braking on lift-off
//   mass     : engine mass relative to the reference I6 [kg]         -> weight, distribution, polar inertia
//   length   : engine length factor (polar moment about the CG)
//   cg       : CG height change [m] (flat engines sit low, big V's high)
//   turbo    : { boost: extra torque fraction at full boost, spool: [rpm start, rpm full], up: s, down: s }
//   sound    : key into src/game/enginesound/presets.js
// Each entry is a plausible race engine of its type; the differences are deliberate (no balance of performance).
export const ENGINES = {
  I6_NA: {
    name: '直列6気筒 NA', short: '直6 4.0', desc: '高回転まで滑らかに伸びる基準のエンジン',
    torque: [[1000, 300], [2000, 340], [3000, 390], [4000, 430], [5000, 460], [6000, 478], [6500, 480], [7000, 475], [7500, 462], [8000, 445], [8500, 430], [9000, 400], [9500, 300]],
    redline: 9000, limiter: 9200, idle: 1200, inertia: 0.16, friction: [20, 0.007], mass: 0, length: 1.15, cg: 0, sound: 'I6_NA',
  },
  I4_NA: {
    name: '直列4気筒 NA', short: '直4 2.0', desc: '軽く鋭く吹け上がる。トルクは細く、回して走らせる',
    torque: [[1000, 150], [2000, 175], [3000, 200], [4000, 222], [5000, 238], [6000, 250], [7000, 258], [8000, 262], [8500, 258], [9000, 248], [9500, 232], [10000, 205], [10500, 150]],
    redline: 9800, limiter: 10000, idle: 1300, inertia: 0.06, friction: [14, 0.0055], mass: -55, length: 0.75, cg: -0.005, sound: 'I4_NA',
  },
  I6_TURBO: {
    name: '直列6気筒 ターボ', short: '直6 3.0T', desc: '中回転から押し出す太いトルク。踏んでから効くまでの遅れ（ターボラグ）がある',
    torque: [[1000, 260], [2000, 300], [3000, 330], [4000, 350], [5000, 355], [6000, 350], [6500, 340], [7000, 320], [7500, 290], [8000, 220]],
    redline: 7400, limiter: 7600, idle: 1100, inertia: 0.19, friction: [22, 0.0075], mass: 20, length: 1.1, cg: 0.005, sound: 'I6_TURBO',
    turbo: { boost: 0.72, spool: [2600, 4400], up: 0.55, down: 0.25 },
  },
  V6_60: {
    name: 'V型6気筒 NA', short: 'V6 3.5', desc: '短く軽い。バランスの良い中庸な特性',
    torque: [[1000, 270], [2000, 310], [3000, 350], [4000, 390], [5000, 412], [6000, 422], [6500, 420], [7000, 410], [7500, 395], [8000, 372], [8500, 345], [9000, 280]],
    redline: 8500, limiter: 8700, idle: 1200, inertia: 0.14, friction: [19, 0.0068], mass: -10, length: 0.8, cg: 0.005, sound: 'V6_60',
  },
  V8_CROSS: {
    name: 'V型8気筒 クロスプレーン', short: 'V8 6.2', desc: '低回転から有り余るトルク。回転は重く、エンジンブレーキも強い',
    torque: [[1000, 460], [2000, 560], [3000, 630], [4000, 670], [4800, 685], [5500, 675], [6000, 655], [6500, 625], [7000, 585], [7500, 520], [8000, 400]],
    redline: 7100, limiter: 7300, idle: 900, inertia: 0.32, friction: [30, 0.0095], mass: 45, length: 0.95, cg: 0.015, sound: 'V8_CROSS',
  },
  V8_FLAT: {
    name: 'V型8気筒 フラットプレーン', short: 'V8 4.5', desc: '鋭いレスポンスで高回転まで回る、甲高いV8',
    torque: [[1000, 320], [2000, 380], [3000, 430], [4000, 475], [5000, 510], [6000, 532], [6500, 538], [7000, 530], [7500, 515], [8000, 495], [8500, 470], [9000, 435], [9500, 330]],
    redline: 9000, limiter: 9200, idle: 1200, inertia: 0.15, friction: [22, 0.0075], mass: 25, length: 0.95, cg: 0.01, sound: 'V8_FLAT',
  },
  V10: {
    name: 'V型10気筒 NA', short: 'V10 5.0', desc: '高回転で最もパワフル。重量はかさむ',
    torque: [[1000, 330], [2000, 400], [3000, 450], [4000, 495], [5000, 528], [6000, 552], [7000, 565], [7500, 562], [8000, 552], [8500, 535], [9000, 508], [9500, 470], [10000, 350]],
    redline: 9300, limiter: 9500, idle: 1300, inertia: 0.17, friction: [25, 0.0085], mass: 40, length: 1.1, cg: 0.012, sound: 'V10',
  },
  V12: {
    name: 'V型12気筒 NA', short: 'V12 6.5', desc: '全域で分厚く滑らか。最も重く、向きを変えにくい',
    torque: [[1000, 420], [2000, 500], [3000, 565], [4000, 615], [5000, 660], [6000, 690], [6800, 700], [7500, 685], [8000, 660], [8500, 625], [9000, 560], [9300, 420]],
    redline: 8700, limiter: 8900, idle: 1000, inertia: 0.27, friction: [32, 0.0095], mass: 85, length: 1.3, cg: 0.015, sound: 'V12',
  },
  F6_NA: {
    name: '水平対向6気筒 NA', short: 'F6 4.0', desc: '低く短い。重心が下がり身のこなしが軽い',
    torque: [[1000, 300], [2000, 345], [3000, 385], [4000, 420], [5000, 448], [6000, 466], [7000, 472], [7500, 468], [8000, 455], [8500, 435], [9000, 405], [9500, 330]],
    redline: 9200, limiter: 9400, idle: 1200, inertia: 0.15, friction: [21, 0.007], mass: 5, length: 0.7, cg: -0.025, sound: 'F6_NA',
  },
  R2_ROTARY: {
    name: '2ローター ロータリー', short: 'ロータリー 1.3', desc: '最も軽く高回転。エンジンブレーキが弱く、低回転は細い',
    torque: [[1000, 120], [2000, 150], [3000, 180], [4000, 215], [5000, 245], [6000, 268], [7000, 285], [8000, 296], [8500, 298], [9000, 292], [9500, 278], [10000, 250], [10500, 190]],
    redline: 9800, limiter: 10000, idle: 1400, inertia: 0.05, friction: [10, 0.004], mass: -75, length: 0.6, cg: -0.015, sound: 'R2_ROTARY',
  },
  // ---- engines of specific cars (not offered in the KAZE GT picker) ----
  V8_TT_720: {
    name: '4.0L V8 ツインターボ', short: 'V8 4.0TT', desc: 'フラットプレーンのV8に2基のターボ。低回転から770Nm、8000rpm超まで回る',
    torque: [[1000, 240], [2000, 300], [3000, 360], [4000, 400], [5000, 415], [5500, 418], [6500, 412], [7000, 397], [7500, 372], [8000, 318], [8500, 240]],
    redline: 8100, limiter: 8500, idle: 950, inertia: 0.13, friction: [24, 0.008], mass: 0, length: 0.95, cg: 0, sound: 'V8_FLAT_TT',
    turbo: { boost: 0.82, spool: [2000, 3800], up: 0.4, down: 0.25 },
  },
  SR20_TUNED: {
    name: '2.0L 直4ターボ（SR20DETチューン）', short: '直4 2.0T', desc: '大きめのシングルターボ。4000rpmを超えると一気に押し出す、ラグのはっきりした特性',
    torque: [[1000, 150], [2000, 175], [3000, 200], [4000, 215], [5000, 222], [6000, 222], [7000, 212], [7500, 200], [8000, 170]],
    redline: 7800, limiter: 8000, idle: 900, inertia: 0.1, friction: [16, 0.0065], mass: 0, length: 0.75, cg: 0, sound: 'I4_TURBO',
    turbo: { boost: 0.9, spool: [3000, 4600], up: 0.7, down: 0.3 },
  },
  FA20: {
    name: '2.0L 水平対向4気筒 NA（FA20）', short: 'F4 2.0', desc: '7000rpmで200PS。4000rpm付近にトルクの谷があり、上まで回して走らせるエンジン',
    torque: [[1000, 150], [2000, 176], [3000, 192], [3500, 188], [4000, 180], [4500, 186], [5000, 196], [5500, 201], [6000, 204], [6500, 205], [7000, 201], [7400, 186], [7700, 140]],
    redline: 7400, limiter: 7500, idle: 750, inertia: 0.1, friction: [15, 0.006], mass: 0, length: 0.7, cg: 0, sound: 'F4_NA',
  },
};
export const DEFAULT_MOTOR = 'I6_NA';
export const MOTOR_ORDER = ['I6_NA', 'I4_NA', 'I6_TURBO', 'V6_60', 'V8_CROSS', 'V8_FLAT', 'V10', 'V12', 'F6_NA', 'R2_ROTARY'];

// peak power (with full boost) for display
export function peakPower(E) {
  let pk = 0, at = 0;
  for (const [r, t] of E.torque) { const tb = t * (1 + (E.turbo ? E.turbo.boost * spoolAt(E, r) : 0)); const p = tb * r / 9549 * 1.36; if (p > pk) { pk = p; at = r; } }
  return { ps: pk, rpm: at };
}
export function spoolAt(E, rpm) {
  if (!E.turbo) return 0;
  const [a, b] = E.turbo.spool; const t = Math.max(0, Math.min(1, (rpm - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
