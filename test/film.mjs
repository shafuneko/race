import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installFilm } from '../src/game/film.js';

import { daylightBalance } from '../src/game/look.js';

const white = new THREE.Color(1,1,1);
const neutral = daylightBalance(white, white, white);
assert.ok(neutral.toArray().every(x => Math.abs(x-1) < 1e-6));
const cool = daylightBalance(new THREE.Color(.5,.8,1.5), white, white);
assert.ok(cool.r > 1 && cool.b < 1);
assert.deepEqual(white.toArray(), [1,1,1]);

const renderer = { toneMapping: THREE.NeutralToneMapping };
const original = THREE.ShaderChunk.tonemapping_pars_fragment;
for (let i = 0; i < 2; i++) {
  const restore = installFilm(renderer, i ? cool : undefined);
  assert.equal(renderer.toneMapping, THREE.CustomToneMapping);
  const source = THREE.ShaderChunk.tonemapping_pars_fragment;
  assert.notEqual(source, original);
  const gains = (i ? cool : white).toArray().map(x => x.toFixed(6)).join(',');
  assert.ok(source.includes('vec3(' + gains + ')'));
  assert.equal(source.match(/vec3 CustomToneMapping\(/g).length, 1);
  assert.equal(source.split('vec3 CustomToneMapping(')[1].match(/toneMappingExposure/g).length, 1);
  restore();
  assert.equal(THREE.ShaderChunk.tonemapping_pars_fragment, original);
  assert.equal(renderer.toneMapping, THREE.NeutralToneMapping);
}
console.log('PASS film install, single exposure and cleanup');
