import { captureCutTransition } from './replay-cut.js';

// Optional v1 turbo source-control sidecar. The pose and four-column
// legacy telemetry arrays keep their byte layouts, including on downgrade.
const MAX_BOOST = 1.5; // gameplay proxy's own limit, not pressure in bar
const validBoost = x => Number.isFinite(x) && x >= 0 && x <= MAX_BOOST;
const frameCount = (pose,x) => {
  const n = (pose?.length || 0) / 8;
  return Number.isInteger(n) && n >= 2 && x?.length === n*4 ? n : 0;
};
export function checkReplayBoost(history, key, pose, x) {
  const n=frameCount(pose,x), samples=history?.samples;
  if (!n || !key || history?.key !== key || !(samples instanceof Float32Array) || samples?.length !== n) return null;
  for (let i=0;i<n;i++) if (!validBoost(samples[i])) return null;
  return history;
}

export function recordedReplayBoost(samples, key, pose, x) {
  const n=frameCount(pose,x);
  if (!n || samples?.length !== n) return null;
  return checkReplayBoost({key, samples:new Float32Array(samples)},key,pose,x);
}

export function readReplayBoost(sidecar, key, pose, x, decode) {
  const n=frameCount(pose,x), encoded=sidecar?.data;
  if (!n || sidecar?.key !== key || typeof encoded!=='string' ||
      encoded.length !== 4*Math.ceil(4*n/3)) return null;
  try { return checkReplayBoost({key,samples:decode(encoded)},key,pose,x); }
  catch { return null; } // An invalid optional field cannot corrupt a legacy replay.
}

export function replayBoostAt(history, i, mix, turbo, throttle) {
  if (!turbo) return 0;
  const a=history?.samples?.[i], b=history?.samples?.[i+1];
  return validBoost(a) && validBoost(b) && Number.isFinite(mix) && mix>=0 && mix<=1
    ? a+(b-a)*mix : throttle; // explicitly retain the legacy replay proxy
}

// The exact production audio load is torque relative to the base curve's
// peak, not throttle or boost. Both the recorder and live update use this
// definition even if the Worklet hasn't started or is muted.
export function audioPeakTorque(spec) {
  return spec?.torqueCurve ? Math.max(...spec.torqueCurve.map(q=>q[1])) : 400;
}

export function engineAudioLoad(torque, peak) {
  const x=(torque || 0)/(peak || 400);
  return Number.isFinite(x) ? Math.max(0,Math.min(1,x)) : 0;
}

const validLoad=x=>Number.isFinite(x) && x>=0 && x<=1;
export function checkReplayLoad(history, key, pose, x) {
  const n=frameCount(pose,x), samples=history?.samples;
  if(!n || !key || history?.key!==key || !(samples instanceof Float32Array) || samples.length!==n) return null;
  for(const v of samples) if(!validLoad(v)) return null;
  return history;
}

export function recordedReplayLoad(samples, key, pose, x) {
  const n=frameCount(pose,x);
  if(!n || samples?.length!==n) return null;
  return checkReplayLoad({key,samples:new Float32Array(samples)},key,pose,x);
}

export function readReplayLoad(sidecar, key, pose, x, decode) {
  const n=frameCount(pose,x),encoded=sidecar?.data;
  if(!n || sidecar?.key!==key || typeof encoded!=='string' || encoded.length!==4*Math.ceil(4*n/3)) return null;
  try {return checkReplayLoad({key,samples:decode(encoded)},key,pose,x);}
  catch {return null;}
}

export function replayLoadAt(history,i,mix) {
  const a=history?.samples?.[i],b=history?.samples?.[i+1];
  return validLoad(a) && validLoad(b) && Number.isFinite(mix) && mix>=0 && mix<=1 ? a+(b-a)*mix : null;
}

// v1 cut lists alternate on/off, from an initial clear cut flag. They
// use seconds on the existing lap/pose clock, not audio samples or gear IDs.
export function checkReplayCuts(history, key, pose, x, hz) {
  const n=frameCount(pose,x), events=history?.events;
  if (!n || !(hz>0) || !key || history?.key!==key || !(events instanceof Float32Array) || !events.length) return null;
  const end=(n-1)/hz;
  if(events.length>Math.ceil(end*1000)+1) return null;
  let prev=-1;
  for (const t of events) {
    if(!Number.isFinite(t) || t<0 || t<=prev || t>end) return null;
    prev=t;
  }
  return history;
}

export function recordedReplayCuts(times, key, pose, x, hz) {
  const n=frameCount(pose,x);
  if (!n || !(hz>0) || !times?.length) return null;
  const packed=[],end=(n-1)/hz;
  for(let i=0;i<times.length;i++) {
    const t=Math.fround(times[i]);
    if(t>end) break; // existing replay loops at its final pose sample
    captureCutTransition(packed,t,(i+1)&1);
  }
  return checkReplayCuts({key,events:new Float32Array(packed)},key,pose,x,hz);
}

export function readReplayCuts(sidecar, key, pose, x, hz, decode) {
  const n=frameCount(pose,x), encoded=sidecar?.data;
  if(!n || !(hz>0) || sidecar?.key!==key || typeof encoded!=='string' ||
     encoded.length<8 || encoded.length>4*Math.ceil(4*(Math.ceil((n-1)*1000/hz)+1)/3)) return null;
  try {return checkReplayCuts({key,events:decode(encoded)},key,pose,x,hz);}
  catch {return null;}
}

function storeQuota(e) {
  return e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

export function writeReplayStore(storage, key, store, optionalRecord) {
  const write = value => storage.setItem(key,JSON.stringify(value));
  let error;
  try { write(store); return; }
  catch (e) { if (!storeQuota(e)) throw e; error=e; }

  // Camera/source personalization and the original lap bytes aren't
  // involved. On quota only, try the just-added optional audio sidecar
  // before older optional history, even on a later ordinary settings save.
  const staged={...store.bests}, value={...store,bests:staged};
  const shafts=Object.entries(staged).filter(([,r])=>r && Object.prototype.hasOwnProperty.call(r,'xs1'));
  const dropShafts=()=>{ for (const [,r] of shafts) delete r.xs1; };
  if (shafts.length) {
    // New ancillary whine never displaces the established source tracks.
    for (const [id,r] of shafts) { const {xs1, ...copy}=r; staged[id]=copy; }
    try { write(value); dropShafts(); return; }
    catch (e) { if (!storeQuota(e)) throw e; error=e; }
  }
  const optionalFields=['xb1','xc1','xl1'];
  const stamp=r=>Math.min(...optionalFields.map(k=>r[k] ? r[k].savedAt || 0 : Infinity));
  const optional=Object.entries(store.bests || {})
    .filter(([,r])=>r && optionalFields.some(k=>Object.prototype.hasOwnProperty.call(r,k)));
  optional.sort(([,a],[,b])=>{
    const incoming=Number(b===optionalRecord)-Number(a===optionalRecord);
    return incoming || (stamp(a)-stamp(b));
  });
  if (!optional.length) throw error;

  let used=0;
  // After the independent shaft-only attempt, omit the preferred engine
  // sidecar, then legacy core only. Failed attempts leave both durable and in-memory originals
  // intact. Commit the optional deletions only after storage succeeds.
  for (const cap of [1, optional.length]) {
    if (cap<=used) continue;
    for (;used<cap;used++) {
      const [id]=optional[used], copy={...staged[id]};
      for(const k of optionalFields) delete copy[k];
      staged[id]=copy;
    }
    try {
      write(value);
      dropShafts();
      for (let j=0;j<used;j++) for(const k of optionalFields) delete optional[j][1][k];
      return;
    } catch (e) {
      if (!storeQuota(e)) throw e;
      error=e;
    }
  }
  throw error;
}
