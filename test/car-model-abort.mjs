import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const src = readFileSync(new URL('../src/game/carview.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const gltfCache'), src.indexOf('export function resetCarViews'));
const jobs = [];
class GLTFLoader {
  load(url, ready, _progress, fail) { jobs.push({ url, ready, fail }); }
  parse(_bytes, _path, ready, fail) { jobs.push({ ready, fail }); }
}
const finish = (job, asset) => job.ready({ asset, scene: { traverse() {} } });
const { prepare, cache } = runInNewContext(code.replace('export function', 'function') +
  '\n({ prepare: prepareCarModel, cache: gltfCache })', {
  GLTFLoader, atob, fetch: async () => ({ ok: true, json: async () => ({ glb: 'AA==' }) }),
});

// Keep the GLTF callbacks pending when the user cancels; one represents a
// URL download and the other a stock model whose fetch has already finished.
for (const url of ['./custom.glb', './gt86.json']) {
  const old = new AbortController();
  const canceled = prepare(url, old.signal);
  await new Promise(r => setImmediate(r));
  const first = jobs.shift();
  assert.ok(first);
  old.abort();
  const pending = Symbol('pending');
  const settled = await Promise.race([canceled.catch(error => error), new Promise(r => setImmediate(() => r(pending)))]);
  assert.equal(settled, old.signal.reason, 'must leave the canceled launch before its loader completes');

  const next = prepare(url, new AbortController().signal);
  await new Promise(r => setImmediate(r));
  const second = jobs.shift();
  assert.ok(second);
  first.fail(new Error('old request failed after retry'));
  await new Promise(r => setImmediate(r));
  assert.ok(cache.has(url), 'late rejection must not evict the new request');
  finish(second, 'new');
  assert.equal((await next).asset, 'new');
  assert.equal((await prepare(url)).asset, 'new', 'retain successful cache behavior');
}
console.log('PASS cancel pending GLTF download/parse; ignore stale rejection; retry and reuse new model');
