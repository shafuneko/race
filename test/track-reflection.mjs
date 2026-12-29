import assert from 'node:assert/strict';
import { Mesh, MeshStandardMaterial, Scene, ShaderLib, Vector3, WebGLCoordinateSystem } from 'three';
import { TrackReflection } from '../src/game/track-reflection.js';

const probe = new TrackReflection(), scene = new Scene(), p = new Vector3();
const road = new MeshStandardMaterial();
road.userData.courseFinish = 'asphalt';
road.onBeforeCompile = sh => { sh.fragmentShader += '\n// original'; };
const glass = new MeshStandardMaterial();
glass.userData.courseFinish = 'glass';
const facade = new MeshStandardMaterial();
facade.userData.courseFinish = 'facade';
scene.add(new Mesh(undefined, facade));
const plain = new MeshStandardMaterial();
const untouched = plain.onBeforeCompile;
scene.add(new Mesh(undefined, road), new Mesh(undefined, [glass, road, plain]));
probe.attachCourse(scene);
probe.attachCourse(scene);
assert.equal(plain.onBeforeCompile, untouched);
assert.notEqual(road.customProgramCacheKey(), glass.customProgramCacheKey());
assert.notEqual(facade.customProgramCacheKey(), glass.customProgramCacheKey());
for(const material of [glass,facade]) {
  const shader={fragmentShader:ShaderLib.standard.fragmentShader,uniforms:{}};
  material.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.includes('&& pane > .01'),material===facade);
  assert.equal(shader.fragmentShader.includes('fade * pane'),material===facade);
}
const sh = { fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} };
road.onBeforeCompile(sh);
assert.ok(sh.fragmentShader.endsWith('// original'));
assert.equal(sh.fragmentShader.match(/textureLod\(trackReflection/g).length, 1);
assert.equal(sh.uniforms.trackReflection, probe.sampler);
const screen = {};
let target = screen, calls = 0;
const renderer = {
  coordinateSystem: WebGLCoordinateSystem, shadowMap: { autoUpdate: true },
  getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
  setRenderTarget(t) { target = t; },
  render(s, camera) {
    assert.equal(s, scene);
    assert.equal(sh.uniforms.capturingTrack.value, true);
    assert.equal(camera, probe.camera.children[calls%6]);
    assert.equal(this.shadowMap.autoUpdate, false);
    assert.notEqual(target.texture, probe.sampler.value);
    calls++;
  },
};
probe.update(renderer, scene, p, true);
const initial = probe.sampler.value;
for (const name of ['body', 'transparent_glazing']) {
  const mat = new MeshStandardMaterial();
  mat.defines.STOCK_STOP_LENS = 1;
  const root = new Mesh(undefined, mat);
  root.name = name;
  probe.attach({ root });
  probe.attach({ root });
  const car = { ...ShaderLib.physical, uniforms: {} };
  mat.onBeforeCompile(car);
  assert.equal(car.uniforms.trackReflection, probe.sampler);
  assert.equal(car.uniforms.trackOrigin, probe.origin);
  assert.equal(car.fragmentShader.match(/textureCube\(trackReflection/g).length, 1);
}
for (let i=0;i<12;i++) probe.update(renderer, scene, p);
assert.equal(calls, 6);
p.z = 12;
for (let i=0;i<11;i++) probe.update(renderer, scene, p);
assert.equal(calls, 11);
assert.equal(probe.origin.value.z, 0);
assert.equal(probe.sampler.value, initial);
probe.update(renderer, scene, p);
assert.equal(calls, 12);
assert.equal(probe.origin.value.z, 12);
assert.notEqual(probe.sampler.value, initial);
renderer.render = () => { throw Error('capture'); };
assert.throws(() => probe.update(renderer, scene, p, true), /capture/);
assert.equal(sh.uniforms.capturingTrack.value, false);
assert.equal(target, screen);
assert.equal(renderer.shadowMap.autoUpdate, true);
probe.dispose();
console.log('PASS incremental reflections, idle skip and render state restoration');
