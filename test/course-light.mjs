import assert from 'node:assert/strict';
import { ShaderLib, ShaderChunk, UniformsUtils } from 'three';
import { courseLight } from '../src/game/course-light.js';
import { bindCourseLight, restoreFog } from '../src/game/look.js';

const field = courseLight({
  N: 1, x: [0], z: [0], lx: [1], lz: [0], hw: [6], wallL: [16], wallR: [18],
}, { x: 1, y: 1, z: 0 }, 200);
const read = (x,z,k) => field.map.image.data[4*((z+100)*200+x+100)+k];
assert.ok(read(0,0,0)>250 && read(0,0,1)===0);
assert.ok(read(16,0,1)>250 && read(-18,0,1)>250);
field.tree(40,0,20);
assert.ok(read(40,0,2)>250);
assert.ok(read(29,0,3)>read(40,0,3));
const original = ShaderChunk.lights_fragment_end;
bindCourseLight(field);
for (const key of ['standard','physical']) {
  const uniforms = UniformsUtils.clone(ShaderLib[key].uniforms);
  assert.equal(uniforms.uGroundLight.value.map, field.map);
}
let released = 0;
field.map.addEventListener('dispose', () => released++);
restoreFog();
restoreFog();
assert.equal(released,1);
assert.equal(ShaderChunk.lights_fragment_end,original);
assert.equal(ShaderLib.standard.uniforms.uGroundLight,undefined);
console.log('PASS course light, shading direction, shared texture and cleanup');
