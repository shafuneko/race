// Car catalogue. KAZE GT is the configurable race car (engine position x drive x engine type).
// The others are specific cars: their layout and engine are fixed, and their chassis numbers replace the
// GT baseline (mass, distribution, dimensions, aero, tyres, gearing, suspension character).
//   tyre: mu0 (peak friction), By (cornering stiffness factor), relaxLat [m], slick, optT [°C], pOpt [kPa hot]
//   ride: suspension natural frequency [Hz] front/rear
//   dims: body length / width [m] (collision box); aiCap: grip fraction a CPU driver can hold reliably
export const CARS = {
  KAZE_GT: {
    name: 'KAZE GT', short: 'KAZE GT', desc: 'エンジンの種類・位置・駆動方式を自由に組める架空のGTレーサー',
    model: './car.json', custom: true, dims: [4.24, 1.78], aiCap: 0.92,
  },
  MCL_720S: {
    name: 'マクラーレン 720S', short: '720S', desc: 'ミッドシップの4.0L V8ツインターボ。720PSを後輪だけで路面に伝える、鋭く速いスーパーカー',
    model: './mclaren.json', paint: 'auto', dims: [4.54, 1.93], aiCap: 0.97,
    engine: 'M', drive: 'RWD', motor: 'V8_TT_720',
    mass: 1380, frontWeight: 0.42, cgHeight: 0.43, wheelbase: 2.67, trackF: 1.67, trackR: 1.62, wheelRadius: 0.345,
    inertiaScale: 1.02,
    CdA: 0.78, ClA: [-0.5, -0.95],   // incl. the airbrake/DRS wing's drag
    gears: [3.98, 2.61, 1.91, 1.48, 1.2, 0.97, 0.78], finalDrive: 3.95, shiftTime: 0.08,
    brakeMaxTorque: 9500, maxSteer: 0.55, steerRatio: 13,
    tyre: { mu0: 1.5, muX: 0.97, By: 15.5, relaxLat: 0.3, slick: false, optT: 90, pOpt: 230, size: [1.0, 1.3] }, // 245/35R19 · 305/30R20
    ride: [2.8, 3.0], rsd: 0.43, rollK: 900000, biasAdd: 0.16, lsd: { preload: 25, powerRamp: 0.25, coastRamp: 0.1 },   // open diff + brake vectoring in the real car
  },
  NIS_S15: {
    name: 'シルビア S15', short: 'S15', desc: 'FRの2.0L 直4ターボ（SR20DETチューン）。吸気音は純正リサーキュレーションを塞いだ改造仕様。軽く素直で、2wayのLSDとロック量の多いステアでドリフトも思いのまま',
    model: './s15.json', paint: 'light', dims: [4.45, 1.70], aiCap: 0.95,
    engine: 'F', drive: 'RWD', motor: 'SR20_TUNED',
    mass: 1190, frontWeight: 0.55, cgHeight: 0.46, wheelbase: 2.525, trackF: 1.52, trackR: 1.51, wheelRadius: 0.32,
    inertiaScale: 0.92,
    CdA: 0.72, ClA: [-0.25, -0.7],
    gears: [3.32, 2.13, 1.55, 1.21, 1.0, 0.85], finalDrive: 4.1, shiftTime: 0.16,
    brakeMaxTorque: 7000, maxSteer: 0.62, steerRatio: 13,
    tyre: { mu0: 1.29, muX: 1.06, By: 15, relaxLat: 0.32, slick: false, optT: 82, pOpt: 230, size: [0.92, 0.92] }, // 225/45R17
    ride: [2.3, 2.4], rsd: 0.54, rollK: 700000, biasAdd: 0.1, lsd: { preload: 110, powerRamp: 0.55, coastRamp: 0.5 },
  },
  TOY_86: {
    name: 'トヨタ 86 GT', short: '86 GT', desc: 'FRの2.0L 水平対向4気筒 NA（FA20）。低い重心と細めのタイヤで、速さよりも限界付近の挙動を楽しめるライトウェイトスポーツ',
    model: './gt86.json', paint: 'auto', dims: [4.24, 1.775], aiCap: 0.95,
    engine: 'F', drive: 'RWD', motor: 'FA20',
    mass: 1250, frontWeight: 0.53, cgHeight: 0.46, wheelbase: 2.57, trackF: 1.52, trackR: 1.54, wheelRadius: 0.315,
    inertiaScale: 0.9,
    CdA: 0.58, ClA: [-0.05, -0.12],
    gears: [3.626, 2.188, 1.541, 1.213, 1.0, 0.767], finalDrive: 4.1, shiftTime: 0.18,
    brakeMaxTorque: 4800, maxSteer: 0.6, steerRatio: 13,
    tyre: { mu0: 1.05, muX: 1.12, By: 14, relaxLat: 0.34, slick: false, optT: 75, pOpt: 230, size: [0.86, 0.86] }, // 215/45R17
    // Rear-biased roll stiffness and mechanical LSD retain the chassis character.
    // Service brakes use a front-biased baseline; user setups remain adjustable.
    ride: [1.9, 2.2], rsd: 0.4, rollK: 520000, biasAdd: 0.17, lsd: { preload: 30, powerRamp: 0.3, coastRamp: 0.5 },
  },
};
export const CAR_ORDER = ['KAZE_GT', 'MCL_720S', 'NIS_S15', 'TOY_86'];
export const DEFAULT_CAR = 'KAZE_GT';
