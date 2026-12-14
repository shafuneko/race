// Optional ancillary gearbox track, independent of engine/ignition replay.
// Capture the measured, ratio-applied shaft, never infer from engine RPM.
const HEAD = 9, EDGE = 13, RESET = 128, TICK_HZ = 1000;
const sameKey = (data, key) => !!key && data?.key === key;
const count = (pose, tele) => {
  const n = (pose?.length || 0) / 8;
  return Number.isInteger(n) && n >= 2 && tele?.length === n * 4 ? n : 0;
};
const gearOK = (gear, max) => Number.isInteger(gear) && gear >= -1 && gear <= max && max < 126;
const shaftOK = shaft => Number.isFinite(shaft) && shaft >= 0;
const shaftOf = car => Math.fround(Math.abs(car.inputShaft() * car.gearRatio()));

export function startReplayShaft(car) {
  const shaft = shaftOf(car);
  return { initialGear: car.gear, initialShaft: shaft, gear: car.gear, epoch: car.controlEpoch,
    samples: [], edges: [], bad: !shaftOK(shaft) };
}

export function captureReplayShaftEdge(rec, t, car) {
  if (!rec || rec.bad || (rec.epoch === car.controlEpoch && rec.gear === car.gear)) return;
  const tick = Math.round(t * TICK_HZ), shaft = shaftOf(car), reset = rec.epoch !== car.controlEpoch;
  if (!(Number.isSafeInteger(tick) && tick >= 0 && tick <= 0xffffffff) || !shaftOK(shaft)) {
    rec.bad = true; return;
  }
  rec.gear = car.gear;
  rec.epoch = car.controlEpoch;
  const previous = rec.edges.at(-1);
  if (!tick && !rec.samples.length && !previous) {
    rec.initialGear = car.gear;
    rec.initialShaft = shaft;
  } else if (!tick || (previous && previous.tick > tick)) rec.bad = true;
  else if (previous?.tick === tick) {
    // Same instant: a reset can supersede the just-observed ratio. The next
    // pose sample has not yet seen any duration for the overwritten state.
    if (previous.first !== rec.samples.length) rec.bad = true;
    else Object.assign(previous, { gear: car.gear, shaft, reset: previous.reset || reset });
  } else rec.edges.push({ tick, first: rec.samples.length, gear: car.gear, shaft, reset });
}

export function sampleReplayShaft(rec, car) {
  if (!rec || rec.bad) return;
  const shaft = shaftOf(car);
  if (!shaftOK(shaft)) rec.bad = true;
  else rec.samples.push(shaft);
}

export function recordedReplayShaft(rec, key, pose, tele, hz, max) {
  const n = count(pose, tele);
  if (!key || !n || !rec || rec.bad || rec.samples.length !== n || !(Number.isFinite(hz) && hz > 0) ||
    !gearOK(rec.initialGear, max)) return null;
  const end = (n - 1) * TICK_HZ, edges = [];
  let limit = n;
  for (const e of rec.edges) {
    if (e.tick * hz >= end) {
      // The last pose sample can already belong to an unheard segment.
      // Keep its recorded value but never interpolate it into the old gear.
      limit = e.first;
      break;
    }
    if (!gearOK(e.gear, max)) return null;
    edges.push(e);
  }
  return { key, gear: rec.initialGear, shaft: rec.initialShaft, samples: new Float32Array(rec.samples), edges, limit };
}

export function checkReplayShaft(data, key, pose, tele) {
  const n = count(pose, tele);
  return n && sameKey(data, key) && data.samples instanceof Float32Array &&
    data.samples.length === n && Array.isArray(data.edges) ? data : null;
}

// v1 little endian: initial gear/shaft and usable sample count, N shaft
// floats, then unique {physics ms, first sample index, gear/reset, shaft}.
export function writeReplayShaft(data) {
  const { samples, edges, limit, gear, shaft } = data, start = HEAD + samples.length * 4;
  const view = new DataView(new ArrayBuffer(start + edges.length * EDGE));
  view.setUint8(0, gear + 1);
  view.setFloat32(1, shaft, true);
  view.setUint32(5, limit, true);
  for (let i = 0; i < samples.length; i++) view.setFloat32(HEAD + i * 4, samples[i], true);
  let p = start;
  for (const e of edges) {
    view.setUint32(p, e.tick, true);
    view.setUint32(p + 4, e.first, true);
    view.setUint8(p + 8, (e.gear + 1) | (e.reset ? RESET : 0));
    view.setFloat32(p + 9, e.shaft, true);
    p += EDGE;
  }
  const bytes = new Uint8Array(view.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x4000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(text);
}

export function readReplayShaft(sidecar, key, pose, tele, hz, max) {
  const n = count(pose, tele), encoded = sidecar?.data;
  if (!n || !sameKey(sidecar, key) || !(Number.isFinite(hz) && hz > 0) || typeof encoded !== 'string') return null;
  const start = HEAD + n * 4, end = (n - 1) * TICK_HZ;
  if (encoded.length < 4 * Math.ceil(start / 3) ||
    encoded.length > 4 * Math.ceil((start + EDGE * Math.max(0, Math.ceil(end / hz) - 1)) / 3)) return null;
  try {
    const text = atob(encoded), len = text.length;
    if (len < start || (len - start) % EDGE) return null;
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0)), view = new DataView(bytes.buffer);
    const gear = view.getUint8(0) - 1, shaft = view.getFloat32(1, true), limit = view.getUint32(5, true);
    if (!gearOK(gear, max) || !shaftOK(shaft) || limit > n) return null;
    const samples = new Float32Array(n), edges = [];
    for (let i = 0; i < n; i++) {
      const v = view.getFloat32(HEAD + i * 4, true);
      if (!shaftOK(v)) return null;
      samples[i] = v;
    }
    let prevTick = 0, prevFirst = 0, prevGear = gear;
    for (let p = start; p < len; p += EDGE) {
      const tick = view.getUint32(p, true), first = view.getUint32(p + 4, true), id = view.getUint8(p + 8);
      const gear = (id & ~RESET) - 1, reset = !!(id & RESET), shaft = view.getFloat32(p + 9, true);
      if (tick <= prevTick || tick * hz >= end || first < prevFirst || first > limit ||
        !gearOK(gear, max) || (!reset && gear === prevGear) || !shaftOK(shaft)) return null;
      edges.push({ tick, first, gear, shaft, reset });
      prevTick = tick;
      prevFirst = first;
      prevGear = gear;
    }
    return { key, gear, shaft, samples, edges, limit };
  } catch { return null; }
}

// Lookup is stateless (including seek, loop and exit). No future automation.
// Only interpolate between measurements that belong to the current segment.
export function replayShaftAt(data, t, hz, direct, out) {
  if (!data || !direct || !(hz > 0) || !Number.isFinite(t) || t < 0 || t >= (data.samples.length - 1) / hz) return null;
  const { samples, edges } = data;
  let a = 0, b = edges.length;
  while (a < b) {
    const m = (a + b) >>> 1;
    if (edges[m].tick / TICK_HZ <= t) a = m + 1; else b = m;
  }
  const left = edges[a - 1], right = edges[a];
  // Use only samples strictly inside the segment. These were captured on
  // actual recorder ticks, up to one tick after their nominal pose times.
  const first = left ? Math.max(left.first, Math.floor(left.tick * hz / TICK_HZ) + 1) : 1;
  const limit = Math.min(data.limit, right ? Math.min(right.first, Math.ceil(right.tick * hz / TICK_HZ)) : samples.length);
  const at = t * hz, x0 = left ? left.tick * hz / TICK_HZ : 0, v0 = left?.shaft ?? data.shaft;
  const i = Math.min(Math.floor(at), limit - 1);
  out.gear = left?.gear ?? data.gear;
  if (first >= limit) out.shaft = v0;
  else if (i < first) out.shaft = v0 + (samples[first] - v0) * Math.max(0, (at - x0) / (first - x0));
  else if (i + 1 < limit) out.shaft = samples[i] + (samples[i + 1] - samples[i]) * (at - i);
  else out.shaft = samples[i];
  return out;
}
