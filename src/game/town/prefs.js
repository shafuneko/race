// Settings of the town. Keys, pad and wheel are set up in the main game and only read here;
// volume and picture quality follow it too (null) until they are changed in the town.
const KEY = 'rr:town', CONTROLS = 'kirishima_v2:r5-v1', SHARED = ['bindings', 'wheelMode', 'wheelRotation', 'steerSens', 'keySteerSpeed', 'style', 'assistLevel', 'driftAssist', 'driftRack', 'auto', 'abs', 'tc', 'nsGyroWheelRatio', 'padDeadzone', 'padLinearity', 'tilt', 'rumble', 'engineSynth', 'volume', 'quality'];
const DEFAULTS = { volume: null, quality: null, mode: 'seat', mood: 'normal', inset: true, coach: true, hints: true };
const OK = { volume: (v) => v === null || typeof v === 'number' && v >= 0 && v <= 1, quality: (v) => [null, 'high', 'mid', 'low'].includes(v), mode: (v) => ['seat', 'chase', 'hood'].includes(v), mood: (v) => ['calm', 'normal', 'chaos'].includes(v), inset: (v) => typeof v === 'boolean', coach: (v) => typeof v === 'boolean', hints: (v) => typeof v === 'boolean' };
const box = () => { try { return globalThis.localStorage; } catch { return null; } };
const read = (store, key) => {
  try {
    const saved = JSON.parse(store.getItem(key));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
};

export function loadPrefs(store = box()) { const saved = read(store, KEY), out = { ...DEFAULTS }; for (const k in DEFAULTS) if (k in saved && OK[k](saved[k])) out[k] = saved[k]; return out; }
export function savePrefs(prefs, store = box()) { try { const out = {}; for (const k in DEFAULTS) out[k] = prefs[k]; store.setItem(KEY, JSON.stringify(out)); return true; } catch { return false; } }
// Whatever the player has set for keys, pad, wheel and engine sound in the main game.
export function sharedControls(settings) { const store = box(), s = settings || read(store, CONTROLS).settings || read(store, 'kirishima_v2').settings || {}, out = {}; for (const k of SHARED) if (s[k] !== undefined && s[k] !== null) out[k] = structuredClone(s[k]); return out; }
