// Run the in-game settings lifecycle with real Three.js targets and materials,
// without allocating a WebGL context or exposing production-only test hooks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const src = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const from = src.indexOf('const GradeShader ='), to = src.indexOf('let carView, ghostView;');
assert.ok(from >= 0 && to > from);
function mount(level, post, photo = null) {
  const settings = { post }, disposers = [];
  const fx = runInNewContext(src.slice(from, to) + '\n({ setupPost, read: () => composer })', {
    THREE, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass,
    renderer: { getPixelRatio: () => 1.5 }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    innerWidth: 480, innerHeight: 320, settings, photo, quality: { level }, sceneNeedsFrame: true, disposers,
  });
  return {
    read: fx.read,
    select(value) { settings.post = value; fx.setupPost(); return fx.read(); },
    exit() { for (const d of disposers) d(); },
  };
}

function track(composer) {
  const [, bloom, output, grade] = composer.passes;
  const resources = [
    composer.renderTarget1, composer.renderTarget2, composer.copyPass.material,
    bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical,
    bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial,
    bloom.blendMaterial, output.material, grade.material,
  ];
  const disposed = resources.map(() => 0);
  resources.forEach((o, i) => o.addEventListener('dispose', () => disposed[i]++));
  return n => assert.deepEqual(disposed, resources.map(() => n), 'each resource disposed exactly once on release');
}

for (const level of ['mid', 'low']) {
  const game = mount(level, true);
  assert.equal(game.select(true), null);
  game.exit();
}
const photo = { grade: { sat: .93, con: 1.06, lift: .023, toe: .1 } };
function checkTargets(composer) {
  const [geometry, bloom, output, grade] = composer.passes;
  assert.deepEqual([geometry.needsSwap, bloom.needsSwap, output.needsSwap, grade.needsSwap], [false, false, true, true]);
  assert.ok(composer.renderToScreen);
  const [scene, intermediate] = [composer.readBuffer, composer.writeBuffer];
  const options = () => {
    assert.equal(scene.samples, 4);
    assert.equal(scene.depthBuffer, true);
    assert.equal(intermediate.samples, 0);
    assert.equal(intermediate.depthBuffer, false);
    assert.equal(scene.texture.type, intermediate.texture.type);
    assert.equal(scene.texture.type, THREE.HalfFloatType);
  };
  options();
  composer.setPixelRatio(1.75);
  composer.setSize(511, 301);
  options();
  assert.equal(intermediate.width, scene.width);
  assert.equal(intermediate.height, scene.height);
}

for (const initial of [true, false]) {
  const game = mount('high', initial, initial ? photo : null);
  assert.equal(!!game.read(), initial);
  const first = game.select(true);
  assert.ok(first);
  checkTargets(first);
  const checkFirst = track(first);
  assert.equal(game.select(true) === first, true, 'pressing the active ON must reuse the chain');
  checkFirst(0);
  assert.equal(game.select(false), null);
  checkFirst(1);
  assert.equal(game.select(false), null);
  const next = game.select(true);
  assert.notEqual(next, first);
  checkTargets(next);
  const checkNext = track(next);
  checkNext(0);
  game.exit();
  checkFirst(1);
  checkNext(1);
}
console.log('Post effects: repeated ON, OFF, re-enable and exit release the expected resources.');
