import assert from 'node:assert/strict';
import { loadPrefs, savePrefs, sharedControls } from '../src/game/town/prefs.js';

const defaults = loadPrefs(null);
for (const value of ['42', '"old"', 'null', '{', '[]']) {
  assert.deepEqual(loadPrefs({ getItem: () => value }), defaults);
}
const blocked = {
  getItem() { throw new Error('unavailable'); },
  setItem() { throw new Error('unavailable'); },
};
assert.deepEqual(loadPrefs(blocked), defaults);
assert.equal(savePrefs(defaults, blocked), false);

const data = new Map();
const store = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
assert.ok(savePrefs({ ...defaults, mood: 'chaos', volume: 0, quality: 'unknown', inset: false }, store));
assert.deepEqual(loadPrefs(store), { ...defaults, mood: 'chaos', volume: 0, inset: false });
const settings = { bindings: { key: { throttle: ['KeyW'] } }, mode: 'race' };
const driving = { style: 'custom', assistLevel: 'light', keySteerSpeed: .7, steerSens: 1.2,
  auto: false, abs: false, tc: 'sport', driftAssist: false, driftRack: 'legacy-front-reaction',
  wheelMode: true, wheelRotation: 900, padDeadzone: .08, padLinearity: 1.3 };
assert.deepEqual(sharedControls(driving), driving);
const controls = sharedControls(settings);
assert.equal(controls.mode, undefined);
controls.bindings.key.throttle.push('ArrowUp');
assert.deepEqual(settings.bindings.key.throttle, ['KeyW']);
console.log('town-prefs OK');
