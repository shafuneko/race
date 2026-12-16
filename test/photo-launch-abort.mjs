import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const src = readFileSync(new URL('../src/game/look.js', import.meta.url), 'utf8');
const start = src.indexOf('function awaitPhotoAssets(');
assert.ok(start >= 0);
const look = src.slice(start).replace('export async function buildPhotoDay', 'async function buildPhotoDay');
const model = Promise.withResolvers(), surfaces = Promise.withResolvers();
const gpuTouch = new Error('reached HDR processing');
let calls = 0;
const context = {
  THREE: { FloatType: 1 }, WEATHER: { clear: { hdr: 'sky.hdr' } }, photoTex: { ready: false },
  HDRLoader: class {
    setDataType() { return this; }
    loadAsync() { return model.promise; }
  },
  loadPhotoTextures: () => surfaces.promise,
  analyse() { calls++; throw gpuTouch; },
};
const day = runInNewContext(look + '\nbuildPhotoDay', context);
const controller = new AbortController();
const interrupted = day(null, null, null, { signal: controller.signal });
controller.abort();
const afterTurn = Symbol('still waiting for asset');
const status = await Promise.race([
  interrupted.catch(e => e),
  new Promise(resolve => setImmediate(() => resolve(afterTurn))),
]);
assert.equal(status, controller.signal.reason, 'leave initialization while the HDR and surfaces are pending');
model.resolve({});
surfaces.resolve();
await new Promise(resolve => setImmediate(resolve));
assert.equal(calls, 0, 'late assets may not start HDR or GPU processing for an old context');
await assert.rejects(day(null, null, null, { signal: new AbortController().signal }), error => error === gpuTouch);
assert.equal(calls, 1, 'a fresh launch can consume the same assets');
console.log('PASS preflight context loss abandons Photo setup before late HDR/GPU processing');
