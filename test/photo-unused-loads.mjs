import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/game/look.js', import.meta.url), 'utf8');
const start = source.indexOf('async function loadPhotoTextures(');
const end = source.indexOf('export async function buildPhotoDay(', start);
assert.ok(start >= 0 && end > start);

const requests = [], photoTex = {};
const THREE = {
  RepeatWrapping: 'repeat', SRGBColorSpace: 'srgb', NoColorSpace: '',
  TextureLoader: class {
    async loadAsync(url) {
      requests.push(url);
      return { url };
    }
  },
};
const load = runInNewContext(source.slice(start, end) + '\nloadPhotoTextures', { THREE, photoTex });
await load(url => url, { capabilities: { getMaxAnisotropy: () => 16 } });
assert.equal(photoTex.ready, true);
assert.equal(requests.length, 18);
assert.deepEqual(requests.filter(url => url.endsWith('_rough.jpg')).sort(), [
  'tex/asphalt_02_rough.jpg', 'tex/asphalt_track_rough.jpg',
]);
for (const k of ['grass', 'litter', 'rock', 'asphalt', 'track', 'gravel']) {
  assert.ok(photoTex[k].map.url.endsWith('_diff.jpg'));
  assert.ok(photoTex[k].normal.url.endsWith('_nor_gl.jpg'));
  assert.equal(photoTex[k].map.colorSpace, 'srgb');
  assert.equal(photoTex[k].normal.colorSpace, '');
}
for (const k of ['trees', 'under']) {
  assert.ok(photoTex[k].map.url.endsWith('_albedo.webp'));
  assert.ok(photoTex[k].normal.url.endsWith('_normal.webp'));
}
console.log('PASS Photo loads 18 sampled images, including both road roughness maps');
