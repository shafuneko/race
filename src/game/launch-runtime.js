import { COURSES, VEHICLES } from './launch-catalog.generated.js';
import { TOWN, modelFor, r5RackMode, isR5LaunchContext, isR5TestLaunchContext, validateLaunchContext, stageR5LaunchStorage, launchPreferences } from './launch-data.js';

let live = null;
let pending = false;
const mobile = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
const file = (path) => new URL(path, document.baseURI);
const getJSON = async (path, signal) => {
  const response = await fetch(file(path), { signal });
  if (!response.ok) throw new Error('Asset HTTP ' + response.status + ': ' + path);
  return response.json();
};

// The town has its own map file, renderer and car. It shares the start, the audio unlock and the
// clean-up with the circuits, and the settings of the launch screen are kept for both.
async function enterTown({ draft, scope: { signal }, onStage, end, cleanup, audioContext, launchContext, tx, changed }) {
  const [raw, { mountTown }] = await Promise.all([getJSON('./town/yaho.json', signal), import('./town/mount.js')]);
  signal.throwIfAborted();
  onStage('initialize', 0);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  signal.throwIfAborted();
  let saved = {};
  try { saved = JSON.parse((tx?.storage ?? localStorage).getItem(launchContext?.store) || '{}') || {}; } catch { /* play with the defaults */ }
  const settings = { ...saved.settings, ...changed };
  live = end;
  await mountTown({ draft, raw, signal, tireMode: isR5LaunchContext(launchContext) ? 'r5' : 'mf', onExit: end, onProgress: (k) => onStage('initialize', k), registerCleanup: (dispose) => cleanup.push(dispose), audioContext, settings: { ...settings, driftRack: r5RackMode(launchContext) }, changed });
  signal.throwIfAborted();
  if (tx) {
    if (Object.keys(changed).length) tx.storage.setItem(launchContext.store, JSON.stringify({ ...saved, settings }));
    tx.commit();
  }
  onStage('ready');
  return tx?.persistence ? { recordsVolatile: tx.persistence.isVolatile() } : undefined;
}

export async function launchSession(input, { signal, onStage = () => {}, launchContext, qualityOverride, preferenceOverrides } = {}) {
  if (pending || live) throw new Error('すでに出走しています。');
  validateLaunchContext(launchContext);
  const r5 = isR5LaunchContext(launchContext);
  if (isR5TestLaunchContext(launchContext) && input.mode !== 'timeattack') throw new Error('R5試験はタイムアタックのみです。');
  const town = input.mode === 'drive' && input.course === TOWN.id;
  const course = COURSES.find((x) => x.id === input.course);
  const vehicle = VEHICLES.find((x) => x.id === input.car);
  if (!town && (!course || !vehicle || !(['race', 'timeattack'].includes(input.mode) || (input.mode === 'drive' && course.id === 'wangan')))) throw new Error('出走設定が正しくありません。');
  // Current form edits take precedence over any nested settings returned by a prior session.
  const raw = { ...input.race, ...input };
  const draft = town ? { mode: 'drive', course: TOWN.id, mood: input.mood } : {
    mode: input.mode, course: course.id, car: vehicle.id,
    timeOfDay: input.mode==='drive' && input.timeOfDay==='night' ? 'night' : 'day',
    race: {
      rOpps: pick(Number(raw.rOpps), [1, 2, 3, 4, 5, 6, 7], mobile() ? 3 : 5),
      rLaps: pick(Number(raw.rLaps), [1, 2, 3, 5, 8, 10], 3),
      rLevel: pick(raw.rLevel, ['easy', 'normal', 'hard', 'ace'], 'normal'),
      rGrid: pick(raw.rGrid, ['back', 'mid', 'pole', 'random'], 'back'),
    },
  };
  signal?.throwIfAborted();
  pending = true;
  const scope = new AbortController();
  const abort = () => scope.abort(signal.reason);
  signal?.addEventListener('abort', abort, { once: true });
  const cleanup = [];
  // Unlock audio on the explicit gesture before awaiting any network/renderer work.
  const Audio = window.AudioContext || window.webkitAudioContext;
  let audioContext;
  try {
    if (Audio) {
      audioContext = new Audio();
      audioContext.resume().catch(() => {});
      cleanup.push(() => { if (audioContext.state !== 'closed') audioContext.close().catch(() => {}); });
    }
  } catch { /* allow silent play on unsupported devices */ }
  const end = (detail) => {
    scope.abort();
    for (const dispose of cleanup.splice(0).reverse()) {
      try { dispose(); } catch (error) { console.warn('Session cleanup', error); }
    }
    live = null;
    if (detail) window.dispatchEvent(new CustomEvent('rr:home', { detail }));
  };
  let tx = null;
  try {
    const p = new URLSearchParams(location.search);
    if (r5) tx = stageR5LaunchStorage(launchContext, () => localStorage, qualityOverride);
    onStage('fetch');
    if (town) return await enterTown({ draft, scope, onStage, end, cleanup, audioContext, launchContext, tx, changed: launchPreferences(preferenceOverrides) });
    const [layout, runtime, models] = await Promise.all([
      getJSON('./layouts/' + course.id + '.json', scope.signal),
      import('./main.js'),
      import('./carview.js'),
    ]);
    const [terrain] = await Promise.all([
      layout.dem ? getJSON(layout.dem, scope.signal) : null,
      models.prepareCarModel(modelFor(vehicle, p), scope.signal),
    ]);
    scope.signal.throwIfAborted();
    onStage('initialize');
    // Allow one complete paint before building geometry and compiling the first frame.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    scope.signal.throwIfAborted();
    live = end; // contexts may be lost even in the first render
    await runtime.mountGame({
      draft, layout, terrain, catalog: COURSES, signal: scope.signal, onExit: end,
      registerCleanup: (dispose) => cleanup.push(dispose), audioContext,
      preferenceOverrides: launchPreferences(preferenceOverrides),
      ...(tx ? { launchContext, sessionStorage: tx.storage, persistence: tx.persistence } : {}),
    });
    scope.signal.throwIfAborted();
    if (tx) {
      tx.commit();
      try { onStage('ready'); } catch (error) { console.warn('R5 ready observer failed', error); }
      if (tx.persistence) return { recordsVolatile: tx.persistence.isVolatile() };
    } else onStage('ready');
  } catch (error) {
    if (tx) tx.discard();
    end();
    throw error;
  } finally {
    pending = false;
    signal?.removeEventListener('abort', abort);
  }
}
