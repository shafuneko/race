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

function storeQuota(e) {
  return e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

export function writeReplayStore(storage, key, store, optionalBoostRecord) {
  const write = value => storage.setItem(key,JSON.stringify(value));
  let error;
  try { write(store); return; }
  catch (e) { if (!storeQuota(e)) throw e; error=e; }

  // Camera/source personalization and the original lap bytes aren't
  // involved. On quota only, try the just-added optional audio sidecar
  // before older optional history, even on a later ordinary settings save.
  const optional=Object.entries(store.bests || {})
    .filter(([,r])=>r && Object.prototype.hasOwnProperty.call(r,'xb1'));
  optional.sort(([,a],[,b])=>{
    const incoming=Number(b===optionalBoostRecord)-Number(a===optionalBoostRecord);
    return incoming || ((a.xb1?.savedAt || 0) - (b.xb1?.savedAt || 0));
  });
  if (!optional.length) throw error;

  const staged={...store.bests}, value={...store,bests:staged};
  let used=0;
  // At most three writes: full, omit the preferred sidecar, then legacy
  // core data only. Failed attempts leave both durable and in-memory originals
  // intact. Commit the optional deletions only after storage succeeds.
  for (const cap of [1, optional.length]) {
    if (cap<=used) continue;
    for (;used<cap;used++) {
      const [id,r]=optional[used], copy={...r};
      delete copy.xb1; staged[id]=copy;
    }
    try {
      write(value);
      for (let j=0;j<used;j++) delete optional[j][1].xb1;
      return;
    } catch (e) {
      if (!storeQuota(e)) throw e;
      error=e;
    }
  }
  throw error;
}
