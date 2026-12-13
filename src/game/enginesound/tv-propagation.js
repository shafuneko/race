// Fixed-camera replay only. Solve c*d = |listener - source(t-d)| using
// the recorded centre path. No body directivity or moving-mic effects.
const C = 343;
export const TV_DELAY_LIMIT = 1.0;

export function recordedSourceDelay(frames, hz, t, listener) {
  const last = Math.floor((frames?.length || 0) / 8) - 1;
  if (last < 1 || !(hz > 0) || !Number.isFinite(t) || t < 0) return null;
  let d = 0;
  for (let k = 0; k < 9; k++) {
    const f = Math.min(last, Math.max(0, (t - d) * hz));
    const i = Math.min(last - 1, Math.floor(f)), j = i * 8, q = f - i;
    const x = frames[j] + q * (frames[j+8] - frames[j]);
    const y = frames[j+1] + q * (frames[j+9] - frames[j+1]);
    const z = frames[j+2] + q * (frames[j+10] - frames[j+2]);
    const tau = Math.hypot(listener.x-x, listener.y-y, listener.z-z) / C;
    if (!Number.isFinite(tau)) return null;
    d = Math.min(TV_DELAY_LIMIT, tau);
  }
  return d;
}

// The replay clock advances at most 0.1 s per render, but the audio
// clock can run through a blocked frame or hidden tab. Old buffered sound
// before that jump cannot describe the new replay position. Detect actual
// divergence rather than imposing a minimum frame rate on slow devices.
export function makeTvReplayClockGuard() {
  let picture = null, media = null, cadence = 1/60, pictureWhileFrozen = 0;
  return (pictureNow, mediaNow) => {
    if (!Number.isFinite(pictureNow) || !Number.isFinite(mediaNow)) {
      picture=media=null; cadence=1/60; pictureWhileFrozen=0;
      return false;
    }
    const p=pictureNow-picture, a=mediaNow-media, first=picture===null;
    picture=pictureNow;media=mediaNow;
    if (first || p < 0 || a < 0) {
      cadence=1/60;pictureWhileFrozen=0;
      return !first;
    }
    if (a < .0005) {
      pictureWhileFrozen += p;
      return false; // wait until the audio clock actually resumes
    }
    const stalled = a > Math.max(.35, 2.4*cadence) && a-p > .23;
    const advancedWhileSuspended = pictureWhileFrozen > .18;
    pictureWhileFrozen=0;
    // Permit repeated slow frames; don't learn a whole hidden-tab gap as
    // the new normal. Common 30/15 fps frames are far below the floor.
    cadence=Math.min(.24,a);
    return stalled || advancedWhileSuspended;
  };
}

const FADE = 0.035;
// Start in the direct mode. On a new timeline mute the previous scene,
// then play only once the new timeline's sound can arrive. On camera cuts
// reposition the silent tap: never pitch-sweep across unlike fixed points.
export function connectTvPropagation(ctx, input, output) {
  const gainControl = (p, v) => ({p, from:v, to:v, start:0, end:0});
  const direct = ctx.createGain();
  const directControl = gainControl(direct.gain,1);
  input.connect(direct).connect(output);
  const taps = Array.from({length: 2}, () => {
    const delay = ctx.createDelay(TV_DELAY_LIMIT);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    input.connect(delay).connect(gain).connect(output);
    return {node: delay, out: gain, delay: delay.delayTime, control:gainControl(gain.gain,0)};
  });
  let active = -1, selectedAt = ctx.currentTime, last = 0, detachedAfter = Infinity;
  let priming = null, queuedCut = false;
  const fade = (g, v, t) => {
    const mix=t >= g.end ? 1 : Math.max(0,(t-g.start)/FADE);
    const from=g.from + mix*(g.to-g.from), p=g.p;
    if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
    else p.cancelScheduledValues(t);
    // A ramp otherwise begins at the preceding event, possibly seconds
    // before this camera cut/seek. Anchor it at its actual start time.
    p.setValueAtTime(from,t);
    p.linearRampToValueAtTime(v, t+FADE);
    g.from=from;g.to=v;g.start=t;g.end=t+FADE;
  };
  const select = (next, t) => {
    fade(directControl, next === -1 ? 1 : 0, t);
    for (let j=0;j<2;j++) fade(taps[j].control, j === next ? 1 : 0, t);
    active = next; selectedAt = t;
  };
  function apply(observation, t = ctx.currentTime) {
    if (!observation || !Number.isFinite(observation.delay)) {
      if (active !== -1 || priming) {
        priming = null; queuedCut=false;
        select(-1, t); detachedAfter=t+FADE;
      }
      return;
    }
    detachedAfter = Infinity;
    const d = Math.min(TV_DELAY_LIMIT, Math.max(0, observation.delay));
    if (observation.reset || (active === -1 && !priming)) {
      const next = active === 0 ? 1 : 0;
      priming = {next, t};
      queuedCut=false;
      select(-2,t);
    }
    if (priming) {
      const age=t-priming.t;
      // A media-clock freeze can interrupt a camera crossfade with both
      // taps audible. On re-prime retire both gains before moving either
      // read head, otherwise a legal camera change jumps the waveform.
      if (age < FADE) return;
      const p=taps[priming.next].delay;
      p.cancelScheduledValues(t); p.setValueAtTime(d,t);
      if (age >= Math.max(FADE,d)+.012) {
        select(priming.next,t); priming=null;
      }
    } else if (observation.cut || queuedCut || Math.abs(d-last) > .12) {
      // A second editor cut during a fade waits for the silent tap; the
      // previously selected camera remains audible for those few ms.
      if (t >= selectedAt+FADE) {
        const next=1-active, p=taps[next].delay;
        p.cancelScheduledValues(t); p.setValueAtTime(d,t);
        select(next,t); queuedCut=false;
      } else queuedCut=true;
    } else {
      taps[active].delay.setTargetAtTime(d,t,.025);
    }
    last=d;
  }
  function disconnect() {
    input.disconnect(direct); direct.disconnect();
    for (const {node,out} of taps) { input.disconnect(node); node.disconnect(); out.disconnect(); }
  }
  return {apply, disconnect, isPriming: () => !!priming, canDisconnect: (t) => t >= detachedAfter};
}
