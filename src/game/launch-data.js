export const COURSE_INFO = {
  kirishima: { desc: '標高差25mの山岳コース。下りで飛び込むT1、ブラインドの登りエス、560mのストレートが2本。', tag: '標高差25mの山岳サーキット。自分のゴーストと0.001秒を削るタイムアタックか、CPUとの周回レースか。' },
  wangan: { desc: '4車線の首都高速風ループ。壁は路肩のすぐ横、ランオフなし。1kmの直線2本とジャンクションのS字。', tag: '壁が迫る4車線の高速道路ループ。スリップストリームで並び、ジャンクションで仕掛ける。' },
  shiokaze: { desc: '平坦で高速な海沿いのコース。1.1kmのバックストレートの先のヘアピンが最大の抜きどころ。', tag: '平坦で高速な海沿いのサーキット。長いバックストレートからのヘアピンで、ブレーキングの勝負。' },
};

// The town is a map of its own, not a circuit: it stays out of the course catalogue, and its car is fixed.
export const TOWN = Object.freeze({ id: 'yaho', jp: '谷保の街', car: Object.freeze({ id: 'TOY_86', name: 'トヨタ 86 GT', short: '86 GT' }) });

export const STORE = 'kirishima_v2';

const MF_CONTEXT = Object.freeze({ physics: 'mf', store: STORE, lastSession: 'rr:last-session' });
// Keep the original shared A/B trial data readable without importing it into either clean comparison.
const R5_CONTEXT = Object.freeze({ physics: 'r5', store: 'kirishima_v2:r5-test', lastSession: 'rr:last-session:r5-test' });
const R5_RACK_A_CONTEXT = Object.freeze({ physics: 'r5', store: 'kirishima_v2:r5-test:rack-a', lastSession: 'rr:last-session:r5-test:rack-a' });
const R5_RACK_B_CONTEXT = Object.freeze({ physics: 'r5', store: 'kirishima_v2:r5-test:rack-b', lastSession: 'rr:last-session:r5-test:rack-b' });
const R5_V1_CONTEXT = Object.freeze({ physics: 'r5', store: 'kirishima_v2:r5-v1', lastSession: 'rr:last-session:r5-v1' });

export function resolveLaunchContext(search) {
  const params = new URLSearchParams(search);
  const mode = params.get('physics');
  if (mode === null) return R5_V1_CONTEXT;
  if (mode !== 'r5-test') return MF_CONTEXT;
  const rack = params.get('rack');
  if (rack === 'legacy') return R5_RACK_A_CONTEXT;
  if (rack === 'front-reaction') return R5_RACK_B_CONTEXT;
  return R5_CONTEXT;
}

export function isR5LaunchContext(context) {
  return isR5TestLaunchContext(context) || context === R5_V1_CONTEXT;
}

export function isR5TestLaunchContext(context) {
  return context === R5_CONTEXT || context === R5_RACK_A_CONTEXT || context === R5_RACK_B_CONTEXT;
}
export function r5RackMode(context) {
  if (context === R5_V1_CONTEXT) return 'legacy-front-reaction';
  return context === R5_RACK_B_CONTEXT ? 'front-reaction' : null;
}
export function isR5v1LaunchContext(context) { return context === R5_V1_CONTEXT; }
const qualityValues = ['low', 'mid', 'high'];
export function launchPreferences(raw) {
  const mm = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (mm.quality === '' || qualityValues.includes(mm.quality)) out.quality = mm.quality;
  if (Number.isFinite(mm.volume) && mm.volume >= 0 && mm.volume <= 1) out.volume = mm.volume;
  if (['auto', 'mech', 'lite', 'classic'].includes(mm.engineSynth)) out.engineSynth = mm.engineSynth;
  if (typeof mm.auto === 'boolean') out.auto = mm.auto;
  if (Number.isFinite(mm.steerSens) && mm.steerSens >= .6 && mm.steerSens <= 1.5) out.steerSens = mm.steerSens;
  return out;
}

export function initialR5v1Preferences(storage) {
  try {
    const current = storage.getItem(R5_V1_CONTEXT.store);
    if (current !== null) return {};
    const old = JSON.parse(storage.getItem(MF_CONTEXT.store) || '{}')?.settings;
    const result = {};
    if (qualityValues.includes(old?.quality)) result.quality = old.quality;
    if (Number.isFinite(old?.volume) && old.volume >= 0 && old.volume <= 1) result.volume = old.volume;
    return result;
  } catch { return {}; }
}

export function validateLaunchContext(context) {
  if (context !== undefined && context !== MF_CONTEXT && !isR5LaunchContext(context)) {
    throw new Error('Invalid launch context');
  }
}

export function stageR5LaunchStorage(context, getStorage, qualityOverride) {
  if (!isR5LaunchContext(context)) throw new Error('Invalid R5 launch context');
  let phase = 'staging';
  let pending;
  let lastGood;
  let backingWriteError;
  let persistenceWarn = null;
  const v1 = isR5v1LaunchContext(context);
  function enterVolatile() {
    if (!v1 || phase === 'discarded') return false;
    if (phase === 'volatile') return true;
    if (pending !== undefined) lastGood = pending;
    pending = undefined;
    phase = 'volatile';
    try { persistenceWarn?.(); } catch (error) { console.warn('R5 save notification failed', error); }
    return true;
  }
  function readInitial(key) {
    const storage = getStorage();
    const raw = storage.getItem(key);
    if (!isR5v1LaunchContext(context)) return raw;
    if (raw !== null && qualityOverride === undefined) return raw;
    let initial = { settings: initialR5v1Preferences(storage) };
    if (raw !== null) { try { initial = JSON.parse(raw) || {}; } catch { initial = {}; } }
    if (qualityOverride === '' || qualityValues.includes(qualityOverride)) {
      initial = { ...initial, settings: { ...initial.settings, quality: qualityOverride } };
    }
    return JSON.stringify(initial);
  }
  const check = key => {
    if (key !== context.store) throw new Error('Unexpected R5 storage key');
    if (phase === 'discarded') throw new Error('Inactive R5 storage transaction');
  };
  return {
    storage: Object.freeze({
      getItem(key) {
        check(key);
        if (phase === 'volatile') return lastGood ?? null;
        if (phase === 'staging' && pending !== undefined) return pending;
        try {
          const value = phase === 'staging' ? readInitial(key) : getStorage().getItem(key);
          if (v1) lastGood = value;
          return value;
        } catch (error) {
          // Keep staging until launch is confirmed, even if an initial read fails.
          if (v1 && phase === 'staging') return null;
          throw error;
        }
      },
      setItem(key, value) {
        check(key);
        if (phase === 'staging') pending = value;
        else if (phase === 'volatile') lastGood = value;
        else {
          backingWriteError = undefined;
          try {
            getStorage().setItem(key, value);
            if (v1) lastGood = value;
          } catch (error) {
            if (v1) backingWriteError = error;
            throw error;
          }
        }
      }
    }),
    persistence: v1 ? Object.freeze({
      isVolatile: () => phase === 'volatile',
      beginWrite() { backingWriteError = undefined; },
      isBackingWriteError: error => phase === 'committed' && backingWriteError !== undefined && error === backingWriteError,
      onVolatile(notify) { persistenceWarn = notify; },
      enterVolatile
    }) : undefined,
    commit() {
      if (phase !== 'staging') throw new Error('Inactive R5 storage transaction');
      try {
        if (pending !== undefined) {
          getStorage().setItem(context.store, pending);
          if (v1) lastGood = pending;
        }
      } catch (error) {
        if (enterVolatile()) return;
        throw error;
      }
      pending = undefined;
      phase = 'committed';
    },
    discard() {
      if (phase !== 'staging') return;
      pending = undefined;
      phase = 'discarded';
    }
  };
}


export function modelFor(car, params) {
  return params.get('car') === 'none' ? null : (params.get('car') || car.model);
}
