// Engine sound presets: the engine as built. The worklet simulates its gas cycle and exhaust flow.
//   order / fire : firing order (1-based); fire angles spread evenly over `cycle` unless `fire` (deg per cylinder)
//   cycle        : 720 four-stroke, 360 rotary/two-stroke
//   bank         : exhaust system (collector) of each cylinder; each system has its own collector volume & outlet
//   bore/stroke  : [m], cr: compression ratio, rod: con-rod length [m]
//   evo/evc/ivo/ivc : valve events in crank deg after firing TDC; ex/inValveArea: max curtain area [m²]
//   spark        : ignition advance [deg BTDC]; burnDur: combustion duration [deg]
//   headers      : primary length per cylinder [m]; primaryDia [m]; exhaustLen: collector + tail [m]
//   collectorArea: [m²]; outletArea: effective outlet (muffler/turbine restriction) [m²]
//   synthesis    : hf (dP/dt mix), noise (turbulence modulation 0..1), jitter (0..1), intake (level)
//   ir           : exhaust impulse response (see irs.js); norm: loudness trim
//   ov           : overrun / afterfire. mode cut = clean fuel cut | crackle = short rich overrun | burble = map keeps
//                  injecting with retarded spark for `time` s. rate: afterfire likelihood, cool: exhaust cooling [s],
//                  crack/bang/soft: where it lights (header snap / collector-muffler bang / dull late pop),
//                  gain: afterfire loudness trim, bov: atm (vented) | recirc (quiet) | flutter (no BOV, compressor surge) — turbo only
// Add an engine: add an entry here and set `sound: '<KEY>'` in a car spec.
const V4 = { evo: 130, evc: 380, ivo: 340, ivc: 590 };

export const ENGINE_SOUNDS = {
  I4_NA: {
    name: '直列4気筒 NA 2.0L', cyl: 4, cycle: 720, order: [1, 3, 4, 2], bank: [0, 0, 0, 0],
    bore: 0.086, stroke: 0.086, cr: 11.5, ...V4, exValveArea: 1.5e-3, inValveArea: 1.8e-3, spark: 28, burnDur: 55,
    headers: [0.72, 0.74, 0.74, 0.72], primaryDia: 0.04, exhaustLen: 2.6, collectorArea: 2.6e-3, outletArea: 1.8e-3,
    hf: 0.01, noise: 0.9, jitter: 0.3, intake: 0.6, cycleVar: 0.05, crackle: 0.5, ir: 'mild', norm: 1.0,
    ov: { mode: 'crackle', time: 0.5, rate: 0.45, cool: 0.8, crack: 0.8, bang: 0.15, soft: 0.35, gain: 1.4 },
  },
  I6_NA: {
    // 4.0L race straight-six, two 3-into-1 collectors (1-2-3 / 4-5-6)
    name: '直列6気筒 NA 4.0L', cyl: 6, cycle: 720, order: [1, 5, 3, 6, 2, 4], bank: [0, 0, 0, 1, 1, 1],
    bore: 0.089, stroke: 0.107, cr: 12.5, ...V4, exValveArea: 1.8e-3, inValveArea: 2.15e-3, spark: 30, burnDur: 52,
    headers: [0.82, 0.8, 0.84, 0.81, 0.83, 0.8], primaryDia: 0.044, exhaustLen: 2.4, collectorArea: 3.8e-3, outletArea: 2.6e-3,
    hf: 0.01, noise: 0.85, jitter: 0.25, intake: 0.5, cycleVar: 0.045, crackle: 0.75, ir: 'mild', norm: 1.0,
    ov: { mode: 'crackle', time: 0.9, rate: 0.75, cool: 1.0, crack: 0.9, bang: 0.35, soft: 0.3 },
  },
  I6_TURBO: {
    name: '直列6気筒 ターボ 3.0L', cyl: 6, cycle: 720, order: [1, 5, 3, 6, 2, 4], bank: [0, 0, 0, 1, 1, 1],
    bore: 0.086, stroke: 0.086, cr: 9.0, ...V4, exValveArea: 1.6e-3, inValveArea: 1.9e-3, spark: 18, burnDur: 55,
    headers: [0.5, 0.48, 0.5, 0.49, 0.5, 0.48], primaryDia: 0.04, exhaustLen: 3.0, collectorArea: 3.2e-3, outletArea: 1.2e-3,
    hf: 0.005, noise: 1.0, jitter: 0.25, intake: 0.35, cycleVar: 0.04, crackle: 0.5, ir: 'smooth', norm: 1.2, turbo: true,
    ov: { mode: 'cut', rate: 0.5, cool: 1.4, crack: 0.1, bang: 0.8, soft: 0.6, bov: 'atm', gain: 0.6 },
  },
  V6_60: {
    name: 'V型6気筒 60° 3.5L', cyl: 6, cycle: 720, order: [1, 2, 3, 4, 5, 6], bank: [0, 1, 0, 1, 0, 1],
    bore: 0.093, stroke: 0.086, cr: 11, ...V4, exValveArea: 1.7e-3, inValveArea: 2.0e-3, spark: 26, burnDur: 55,
    headers: [0.7, 0.7, 0.68, 0.72, 0.7, 0.71], primaryDia: 0.042, exhaustLen: 2.6, collectorArea: 3.0e-3, outletArea: 2.0e-3,
    hf: 0.01, noise: 0.9, jitter: 0.3, intake: 0.5, cycleVar: 0.05, crackle: 0.6, ir: 'mild', norm: 1.0,
    ov: { mode: 'crackle', time: 0.6, rate: 0.5, cool: 0.9, crack: 0.6, bang: 0.35, soft: 0.45, gain: 1.2 },
  },
  V8_CROSS: {
    // cross-plane: even overall, uneven per bank -> burble (dual exhaust, unequal primaries)
    name: 'V型8気筒 クロスプレーン 6.2L', cyl: 8, cycle: 720, order: [1, 8, 4, 3, 6, 5, 7, 2], bank: [0, 1, 0, 1, 0, 1, 0, 1],
    bore: 0.1016, stroke: 0.092, cr: 10.7, ...V4, exValveArea: 2.0e-3, inValveArea: 2.4e-3, spark: 24, burnDur: 58,
    headers: [0.78, 0.95, 0.7, 0.88, 0.85, 0.74, 0.92, 0.8], primaryDia: 0.046, exhaustLen: 3.0, collectorArea: 4.2e-3, outletArea: 2.6e-3,
    hf: 0.01, noise: 0.9, jitter: 0.6, intake: 0.45, cycleVar: 0.06, crackle: 0.8, ir: 'mild', norm: 0.8,
    ov: { mode: 'burble', time: 1.8, rate: 0.9, cool: 1.6, crack: 0.15, bang: 0.45, soft: 1.0, retard: 55 },
  },
  V8_FLAT: {
    name: 'V型8気筒 フラットプレーン 4.5L', cyl: 8, cycle: 720, order: [1, 5, 3, 7, 4, 8, 2, 6], bank: [0, 0, 0, 0, 1, 1, 1, 1],
    bore: 0.094, stroke: 0.081, cr: 12.5, ...V4, exValveArea: 1.8e-3, inValveArea: 2.2e-3, spark: 30, burnDur: 50,
    headers: Array(8).fill(0.66), primaryDia: 0.042, exhaustLen: 2.2, collectorArea: 3.8e-3, outletArea: 2.8e-3,
    hf: 0.012, noise: 0.8, jitter: 0.2, intake: 0.6, cycleVar: 0.04, crackle: 0.7, ir: 'sharp', norm: 0.9,
    ov: { mode: 'crackle', time: 1.0, rate: 0.8, cool: 1.0, crack: 1.0, bang: 0.3, soft: 0.25 },
  },
  V10: {
    name: 'V型10気筒 5.0L', cyl: 10, cycle: 720, order: [1, 6, 5, 10, 2, 7, 3, 8, 4, 9], bank: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1],
    bore: 0.092, stroke: 0.075, cr: 12.5, ...V4, exValveArea: 1.7e-3, inValveArea: 2.1e-3, spark: 30, burnDur: 48,
    headers: Array(10).fill(0.64), primaryDia: 0.04, exhaustLen: 2.0, collectorArea: 4.0e-3, outletArea: 3.0e-3,
    hf: 0.012, noise: 0.8, jitter: 0.18, intake: 0.65, cycleVar: 0.035, crackle: 0.6, ir: 'sharp', norm: 0.85,
    ov: { mode: 'crackle', time: 1.2, rate: 1.0, cool: 1.0, crack: 1.0, bang: 0.25, soft: 0.35 },
  },
  V12: {
    name: 'V型12気筒 6.5L', cyl: 12, cycle: 720, order: [1, 7, 5, 11, 3, 9, 6, 12, 2, 8, 4, 10], bank: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
    bore: 0.095, stroke: 0.076, cr: 13, ...V4, exValveArea: 1.6e-3, inValveArea: 2.0e-3, spark: 30, burnDur: 48,
    headers: Array(12).fill(0.62), primaryDia: 0.04, exhaustLen: 2.0, collectorArea: 4.4e-3, outletArea: 3.2e-3,
    hf: 0.012, noise: 0.75, jitter: 0.15, intake: 0.7, cycleVar: 0.03, crackle: 0.5, ir: 'sharp', norm: 0.8,
    ov: { mode: 'cut', rate: 0.3, cool: 0.8, crack: 0.5, bang: 0.2, soft: 0.4 },
  },
  F6_NA: {
    name: '水平対向6気筒 4.0L', cyl: 6, cycle: 720, order: [1, 6, 2, 4, 3, 5], bank: [0, 0, 0, 1, 1, 1],
    bore: 0.102, stroke: 0.081, cr: 13, ...V4, exValveArea: 1.9e-3, inValveArea: 2.3e-3, spark: 30, burnDur: 52,
    headers: [0.7, 0.74, 0.78, 0.7, 0.74, 0.78], primaryDia: 0.044, exhaustLen: 2.0, collectorArea: 3.6e-3, outletArea: 2.6e-3,
    hf: 0.01, noise: 0.85, jitter: 0.25, intake: 0.65, cycleVar: 0.045, crackle: 0.6, ir: 'mild', norm: 1.0,
    ov: { mode: 'crackle', time: 0.7, rate: 0.6, cool: 0.9, crack: 0.9, bang: 0.25, soft: 0.3, gain: 1.3 },
  },
  R2_ROTARY: {
    // 2-rotor Wankel approximated as two chambers firing once per eccentric-shaft rev, peripheral ports
    name: '2ローター ロータリー 1.3L', cyl: 2, cycle: 360, order: [1, 2], bank: [0, 0],
    bore: 0.1, stroke: 0.083, cr: 9.4, evo: 75, evc: 200, ivo: 170, ivc: 300, exValveArea: 2.4e-3, inValveArea: 2.6e-3, spark: 15, burnDur: 40,
    headers: [0.55, 0.55], primaryDia: 0.05, exhaustLen: 2.2, collectorArea: 3.4e-3, outletArea: 2.4e-3,
    hf: 0.015, noise: 0.85, jitter: 0.35, intake: 0.5, cycleVar: 0.08, crackle: 1.0, ir: 'sharp', norm: 1.1,
    ov: { mode: 'burble', time: 1.4, rate: 1.5, cool: 1.3, crack: 0.5, bang: 0.8, soft: 0.7, retard: 35, gain: 2.6 },
  },
  V8_FLAT_TT: {
    name: 'V型8気筒 フラットプレーン ツインターボ 4.0L', cyl: 8, cycle: 720, order: [1, 5, 3, 7, 4, 8, 2, 6], bank: [0, 0, 0, 0, 1, 1, 1, 1],
    bore: 0.093, stroke: 0.0735, cr: 9.6, ...V4, exValveArea: 1.7e-3, inValveArea: 2.1e-3, spark: 20, burnDur: 52,
    headers: Array(8).fill(0.55), primaryDia: 0.04, exhaustLen: 2.0, collectorArea: 3.6e-3, outletArea: 1.9e-3,
    hf: 0.01, noise: 0.85, jitter: 0.2, intake: 0.4, cycleVar: 0.04, crackle: 0.8, ir: 'sharp', norm: 1.05, turbo: true,
    ov: { mode: 'crackle', time: 0.7, rate: 0.6, cool: 1.3, crack: 0.25, bang: 0.9, soft: 0.45, bov: 'recirc', gain: 0.6 },
  },
  F4_NA: {
    // FA20 boxer: equal-length headers, so not the old unequal-length rumble; sound creator boosts intake
    name: '水平対向4気筒 2.0L', cyl: 4, cycle: 720, order: [1, 3, 2, 4], bank: [0, 1, 0, 1],
    bore: 0.086, stroke: 0.086, cr: 12.5, ...V4, exValveArea: 1.5e-3, inValveArea: 1.8e-3, spark: 26, burnDur: 56,
    headers: [0.62, 0.66, 0.64, 0.6], primaryDia: 0.04, exhaustLen: 3.2, collectorArea: 2.6e-3, outletArea: 1.4e-3,
    hf: 0.008, noise: 0.85, jitter: 0.3, intake: 0.85, cycleVar: 0.05, crackle: 0.25, ir: 'mild', norm: 1.1,
    ov: { mode: 'crackle', time: 0.4, rate: 0.3, cool: 0.8, crack: 0.5, bang: 0.1, soft: 0.4, gain: 1.1 },
  },
  I4_TURBO: {
    name: '直列4気筒 ターボ 2.0L', cyl: 4, cycle: 720, order: [1, 3, 4, 2], bank: [0, 0, 0, 0],
    bore: 0.086, stroke: 0.086, cr: 8.5, ...V4, exValveArea: 1.5e-3, inValveArea: 1.8e-3, spark: 16, burnDur: 58,
    headers: [0.45, 0.47, 0.47, 0.45], primaryDia: 0.04, exhaustLen: 2.8, collectorArea: 2.6e-3, outletArea: 1.4e-3,
    hf: 0.008, noise: 0.95, jitter: 0.3, intake: 0.4, cycleVar: 0.05, crackle: 0.9, ir: 'mild', norm: 1.15, turbo: true,
    ov: { mode: 'burble', time: 1.1, rate: 1.2, cool: 1.4, crack: 0.3, bang: 1.0, soft: 0.5, retard: 45, bov: 'flutter', gain: 0.55 },
  },
};
export const DEFAULT_ENGINE_SOUND = 'I6_NA';
