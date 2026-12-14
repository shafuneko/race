// Reduced-order source → path → listener model, not measured vehicle transfer functions.
// The worklet supplies separate tail L/R and one already-mixed induction/turbo stem.
// Keep the exterior path identical; apply the cabin approximations only to onboard views.
import { connectS15TailPath, s15TailTransfer } from './s15-tail-path.js';
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const AIR = 343; // m/s, nominal cabin air at room temperature
const BAY = { F: [0.40, 2600], M: [0.22, 3600], R: [0.53, 2200] }; // fraction of wheelbase; estimated leakage corner Hz

export function cabinTransfer(spec, onboard) {
  const wb = clamp(Number(spec?.wheelbase) || 2.57, 2.2, 3.1);
  const len = clamp(Number(spec?.dims?.[0]) || 4.24, 3.5, 5.2);
  const [baySpan, bayCut] = spec?.engine === 'M' ? BAY.M : spec?.engine === 'R' ? BAY.R : BAY.F;
  // Approximate the longitudinal air mode using an effective cabin length.
  // The body/panel transfer is not known; keep the broad resonance deliberately mild.
  const mode = AIR / (2 * 0.68 * wb);
  const bayDistance = Math.hypot(wb * baySpan, 0.5);
  const tailDistance = 0.5 * len + 0.08 * wb;
  return {
    exCut: onboard ? 1450 : 16000,
    exLevel: onboard ? clamp(1.42 / tailDistance, 0.46, 0.68) : 1,
    outsideDry: onboard ? 0 : 1,
    insideDry: onboard ? clamp(2.10 / (0.45 + bayDistance), 1.05, 1.86) : 0,
    dryCut: bayCut,
    mode,
    modeGain: onboard ? 3.5 : 0,
    // FA20's intake membrane has a separate cabin hose. Its strength is
    // relative to the estimated generic bay leakage, not a measured SPL.
    fa20Creator: onboard && (spec?.sound ? spec.sound === 'F4_NA' : spec?.motor === 'FA20') ? 1.6 : 0,
    m840ISG: onboard && (spec?.sound ? spec.sound === 'V8_FLAT_TT' : spec?.motor === 'V8_TT_720') ? 0.65 : 0,
  };
}

// The BUMPER camera physically sits outside. Keep this correction scoped to
// the two stock profiles with cabin-only intake devices; S15's approved
// front-mic sound, the other views and the legacy synth keep their mix.
export function mechanismCabinListener(spec, onboard, nearBumper) {
  if (!onboard || !nearBumper) return onboard;
  return !((spec?.carId === 'TOY_86' && spec.sound === 'F4_NA') ||
    (spec?.carId === 'MCL_720S' && spec.sound === 'V8_FLAT_TT'));
}

// Relative free-field distance transfer vs the tail outlet at the same
// listener position. The enclosure still uses the separate cabin filter.
// The floor excludes near-field point-source singularities.
export function inletDistanceGain(inletM, tailM, tunedCockpit = false, nearBumper = false) {
  let geometric = 1;
  if (Number.isFinite(inletM) && Number.isFinite(tailM)) {
    const tail = Math.max(0.5, tailM);
    // The tuned path uses cabin leakage; the bumper camera can lie inside
    // the equivalent nose radiator, where a free-field point source is not
    // a cabin listener. Bound its effective distance relative to the tail
    // at the nominal hood-region ratio, before the existing 6x calibration.
    const inlet = Math.max(0.5, inletM, nearBumper && tunedCockpit ? 0.64 * tail : 0);
    geometric = tail / inlet;
  }
  // Artist-calibrated leakage for the game’s tuned S15, not a measured
  // factory cabin transfer. Only the radiated inlet stem is raised.
  return geometric * (tunedCockpit ? 6.0 : 1);
}
// Both circuits are browser-native nodes. The cabin dry branch is silent in exterior
// views; its separate low-pass must not darken the engine layer in chase/replay TV.
export function connectCabinTransfer(ctx, tail, dry, out, inlet = null, isg = null) {
  const exLP = ctx.createBiquadFilter(); exLP.type = 'lowpass'; exLP.Q.value = 0.5;
  const exG = ctx.createGain();
  const dryG = ctx.createGain();
  const dryLP = ctx.createBiquadFilter(); dryLP.type = 'lowpass'; dryLP.Q.value = 0.45;
  const dryCabG = ctx.createGain();
  const mode = ctx.createBiquadFilter(); mode.type = 'peaking'; mode.Q.value = 1.45;
  const exPosition = ctx.createGain(), dryPosition = ctx.createGain();
  tail.connect(exPosition).connect(exLP).connect(exG).connect(mode);
  dry.connect(dryG).connect(dryPosition).connect(mode);
  dry.connect(dryLP).connect(dryCabG).connect(mode);
  // Estimate an effective ~0.42 m acoustic hose (c / 4L ≈ 205 Hz),
  // not an OEM length. A damped band stands in for the resonant membrane.
  const creator = ctx.createBiquadFilter(); creator.type = 'bandpass';
  creator.frequency.value = AIR / (4 * 0.42); creator.Q.value = 1.15;
  const creatorDelay = ctx.createDelay(0.01); creatorDelay.delayTime.value = 0.42 / AIR;
  const creatorGain = ctx.createGain(); creatorGain.gain.value = 0;
  dry.connect(creatorGain).connect(creator).connect(creatorDelay).connect(mode);
  // M840T's separate intake-to-symposer hose terminates behind the cabin.
  // Effective hose length/coupling are estimates; this is not the FA20 path.
  const isgGain = isg ? ctx.createGain() : null;
  if (isgGain) {
    const length = 0.54;
    const isgMode = ctx.createBiquadFilter(); isgMode.type = 'bandpass';
    isgMode.frequency.value = AIR / (4 * length); isgMode.Q.value = 0.65;
    const isgDelay = ctx.createDelay(0.01); isgDelay.delayTime.value = length / AIR;
    isgGain.gain.value = 0;
    isg.connect(isgGain).connect(isgMode).connect(isgDelay).connect(mode);
  }
  const inletDistance = ctx.createGain();
  if (inlet) { inlet.connect(inletDistance); inletDistance.connect(dryG); inletDistance.connect(dryLP); }
  mode.connect(out);
  function applyInletPosition(inletM, tailM, t = ctx.currentTime, tunedCockpit = false, nearBumper = false, exterior = null) {
    const gain = exterior ? exterior.inletReference : inletDistanceGain(inletM, tailM, tunedCockpit, nearBumper);
    inletDistance.gain.setTargetAtTime(gain, t, 0.08);
  }
  function applyExteriorPosition(exterior, t = ctx.currentTime) {
    exPosition.gain.setTargetAtTime(exterior?.tail ?? 1, t, 0.08);
    dryPosition.gain.setTargetAtTime(exterior?.induction ?? 1, t, 0.08);
  }
  function apply(v, t = ctx.currentTime, tau = 0.15) {
    const set = (p, val) => tau ? p.setTargetAtTime(val, t, tau) : p.setValueAtTime(val, t);
    set(exLP.frequency, v.exCut); set(exG.gain, v.exLevel);
    set(dryG.gain, v.outsideDry); set(dryCabG.gain, v.insideDry);
    set(dryLP.frequency, v.dryCut); set(mode.frequency, v.mode); set(mode.gain, v.modeGain); set(creatorGain.gain, v.fa20Creator ?? 0);
    if (isgGain) set(isgGain.gain, v.m840ISG ?? 0);
  }
  let s15TailPath = null;
  function applyS15Tail(observation, t = ctx.currentTime, retire = false) {
    const v = !retire && s15TailTransfer(observation);
    if (!v) {
      if (s15TailPath && (retire || s15TailPath.release(t))) {
        s15TailPath.disconnect(); s15TailPath = null;
      }
      return;
    }
    s15TailPath ||= connectS15TailPath(ctx, tail, exPosition);
    s15TailPath.apply(v, t);
  }
  apply(cabinTransfer(null, false), ctx.currentTime, 0);
  return { exLP, exG, dryG, dryLP, dryCabG, mode, apply, applyInletPosition, applyExteriorPosition, applyS15Tail };
}
