import { MeteredGrade } from '../src/game/metered-grade.js';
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
function mount(level, post) {
  const settings = { post }, disposers = [];
  const fx = runInNewContext(src.slice(from, to) + '\n({ setupPost, focusLens, read: () => composer })', {
    THREE, MeteredGrade, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass,
    renderer: { getPixelRatio: () => 1.5 }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    innerWidth: 480, innerHeight: 320, settings, quality: { level }, sceneNeedsFrame: true, disposers,
  });
  return {
    read: fx.read,
    focus(z) { fx.focusLens(new THREE.Vector3(0,0,-z)); return fx.read().passes[2].uniforms.uLens.value; },
    select(value) { settings.post = value; fx.setupPost(); return fx.read(); },
    exit() { for (const d of disposers) d(); },
  };
}

function track(composer) {
  const [, bloom, grade, output] = composer.passes;
  assert.ok(grade instanceof ShaderPass);
  assert.ok(output instanceof OutputPass, 'tone map after linear lens effects');
  const resources = [
    composer.renderTarget1, composer.renderTarget2, composer.copyPass.material,
    bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical,
    bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial,
    bloom.blendMaterial, output.material, grade.material, grade.history, grade.meter.material,
    grade.contacts, grade.ao.material,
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
for (const initial of [true, false]) {
  const game = mount('high', initial);
  assert.equal(!!game.read(), initial);
  const first = game.select(true);
  assert.ok(first);
  const grade = first.passes[2];
  assert.equal(grade.contacts.width, first.readBuffer.width/2);
  assert.equal(grade.contacts.height, first.readBuffer.height/2);
  assert.equal(grade.contacts.depthBuffer, false);
  assert.equal(grade.uniforms.tContact.value, grade.contacts.texture);
  assert.equal(grade.ao.uniforms.lens, grade.uniforms.uLens);
  const depth = first.readBuffer.depthTexture;
  assert.ok(depth.isDepthTexture);
  assert.equal(first.writeBuffer.depthTexture, null);
  assert.equal(first.writeBuffer.depthBuffer, false);
  assert.equal(first.writeBuffer.samples, 0);
  assert.equal(first.readBuffer.samples, 4);
  assert.equal(first.passes[2].uniforms.tDepth.value, depth);
  assert.equal(first.passes.filter(p => p.needsSwap).length % 2, 0);
  assert.equal(first.passes[1].blendMaterial.depthWrite, false);
  assert.equal(game.focus(0).z, 1/18);
  assert.equal(game.focus(8).z, 1/8);
  const radius = game.focus(8).w;
  first.setSize(240,160);
  assert.equal(game.focus(8).w, radius/2);
  assert.equal(first.readBuffer.depthTexture, depth);
  first.setSize(242,162);
  assert.equal(grade.contacts.width, 182);
  assert.equal(grade.contacts.height, 122);
  const checkFirst = track(first);
  assert.equal(game.select(true) === first, true, 'pressing the active ON must reuse the chain');
  checkFirst(0);
  assert.equal(game.select(false), null);
  checkFirst(1);
  assert.equal(game.select(false), null);
  const next = game.select(true);
  assert.notEqual(next, first);
  const checkNext = track(next);
  checkNext(0);
  game.exit();
  checkFirst(1);
  checkNext(1);
}
console.log('Post effects: repeated ON, OFF, re-enable and exit release the expected resources.');
