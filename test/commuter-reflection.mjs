import assert from 'node:assert/strict';
import { Scene, ShaderLib } from 'three';
import { vehicle } from '../src/game/commuter-view.js';
import { TrackReflection } from '../src/game/track-reflection.js';

const near=vehicle(0,true), far=vehicle(0,false), parked=vehicle(0,false,true);
const scene=new Scene().add(near,far,parked);
const probe=new TrackReflection();
probe.attachCourse(scene);
probe.attachCourse(scene);
for (const mesh of [near,near.getObjectByName('commuter-glazing'),far,parked]) {
  const mat=mesh.material;
  const shader={...(mat.isMeshPhysicalMaterial ? ShaderLib.physical : ShaderLib.standard),uniforms:{}};
  mat.onBeforeCompile(shader);
  assert.equal(!!mat.defines?.COMMUTER_PAINT,mesh===near);
  if (mesh===far || mesh===parked) {
    assert.equal(shader.uniforms.trackReflection,undefined);
    continue;
  }
  assert.equal(shader.uniforms.trackOrigin,probe.origin);
  assert.equal(shader.uniforms.trackReflection,probe.sampler);
  assert.match(shader.vertexShader,/instanceMatrix\[3\]/);
  assert.equal(shader.fragmentShader.split('uniform samplerCube trackReflection').length,2);
  assert.doesNotMatch(shader.fragmentShader,/vBodyAO|vStopLensPosition|finishMask/);
  if (mesh===near) {
    assert.match(shader.fragmentShader,/vTrackFade > 0\. && panel\.w==1\./);
    assert.match(shader.fragmentShader,/clearcoatSpecularIndirect/);
  }
}
