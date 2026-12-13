import { engineShiftCut } from './live-cut.js';

// The cut tape records the gearbox and limiter's modeled decisions on the
// lap's physics clock, not the bits which happened to reach live audio.
export function engineCutFlags(car) {
  return (car.limiterCut ? 1 : 0) | (engineShiftCut(car) ? 2 : 0);
}
export function engineAudioCut(car) {
  return +(engineCutFlags(car) !== 0);
}

// The in-step automatic shift and limiter decisions apply at the start of
// that physics tick. The gear ratio change commits at the end of the tick.
// A source reset must not backdate a new state's cut into its predecessor.
export function captureReplayCutStep(events, begin, end, before, after, sameSource) {
  const during = sameSource ? (before & 2) | after : before;
  captureCutTransition(events, begin, +(during !== 0));
  captureCutTransition(events, end, +(after !== 0));
}

export function captureCutTransition(events, time, cut) {
  if (!Number.isFinite(time) || time < 0 || (events.length&1) === cut) return;
  const previous=events[events.length-1];
  if (previous === time) events.pop(); // zero-length toggles have no interval
  else if (previous == null || time > previous) events.push(time);
}

const LOOKAHEAD = .10;
const DRIFT_LIMIT = .06;
const STEP_JITTER = .018;
function after(events,t) {
  let lo=0, hi=events.length;
  while(lo<hi) {
    const mid=(lo+hi)>>>1;
    if(events[mid]<=t)lo=mid+1;else hi=mid;
  }
  return lo;
}

// Map the immutable lap-time transition list into native audio time.
// Continuously enqueue a bounded horizon; do not move events to callback
// times just because two edges fit between replay frames.
export function makeReplayCutOutput() {
  let anchor=null;
  function stop(now) {
    if (!anchor) return;
    anchor.parameter.cancelScheduledValues(now);
    anchor.parameter.setValueAtTime(0,now);
    anchor = null;
  }
  function apply(parameter, replay, now) {
    const events=replay?.events,picture=replay?.time;
    if (!Number.isFinite(now)) return false;
    if (!events?.length || !Number.isFinite(picture)) {
      stop(now);return false;
    }
    const a=anchor;
    if (!a || a.parameter!==parameter || a.events!==events || a.loop!==replay.loop || picture<a.prev) {
      if (a?.parameter===parameter) parameter.cancelScheduledValues(now);
      else stop(now);
      const next=after(events,picture);
      parameter.setValueAtTime(next&1,now);
      anchor={parameter,events,media:now,picture,prev:picture,last:now,next,loop:replay.loop,
        held:false,floor:next,steady:0};
    } else {
      const deltaA=now-a.last, deltaP=picture-a.prev;
      const drift=Math.abs((now-a.media)-(picture-a.picture));
      const nextWhen=a.next<events.length ? a.media+events[a.next]-a.picture : Infinity;
      if (!a.held && (drift>DRIFT_LIMIT || nextWhen<now-.001)) {
        // Events already rendered from the previous horizon cannot be undone.
        // Do not replay an old transition when the picture is still behind it.
        const rendered=Math.min(a.next,after(events,a.picture+now-a.media-.001));
        const observed=after(events,picture);
        // If media already entered a future cut while the picture did not,
        // neutralize it now and skip its paired end. An unmatched final ON
        // may yield events.length + 1, a neutral consumed-tail sentinel.
        const reached=Math.max(a.floor,rendered>observed ? rendered+(rendered&1) : observed);
        parameter.cancelScheduledValues(now);
        parameter.setValueAtTime(reached&1,now);
        a.floor=reached;a.held=true;a.steady=0;
      } else if (a.held) {
        const reached=Math.max(a.floor,after(events,picture));
        if ((reached^a.floor)&1) parameter.setValueAtTime(reached&1,now);
        a.floor=reached;
        if (deltaP>0 || deltaA>0) a.steady=deltaP>0 && deltaA>0 &&
          Math.abs(deltaA-deltaP)<STEP_JITTER ? a.steady+1 : 0;
        if (a.steady>=2) {
          a.media=now;a.picture=picture;a.next=a.floor;a.held=false;
        }
      }
      a.prev=picture;a.last=now;
    }
    if (!anchor.held) while(anchor.next<events.length) {
      const at=anchor.media+events[anchor.next]-anchor.picture;
      if(at>now+LOOKAHEAD)break;
      parameter.setValueAtTime((anchor.next+1)&1,Math.max(now,at));
      anchor.next++;
    }
    return true;
  }
  return {apply,stop};
}
