import assert from 'node:assert/strict';
import { UniformsUtils } from 'three';
import { setWindTime, wind, windShader } from '../src/game/wind.js';

const copy = UniformsUtils.clone({ uCourseWind: wind });
assert.equal(copy.uCourseWind.value, wind.value);
setWindTime(16.854);
const initial = { ...wind.value };
setWindTime(16.854);
assert.deepEqual(wind.value, initial);
setWindTime(26);
assert.ok(wind.value.x > initial.x && wind.value.y > initial.y);
setWindTime(16.854);
assert.deepEqual(wind.value, initial);
for (const grass of [true, false]) {
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>' };
  windShader(shader, grass);
  assert.equal(shader.uniforms.uCourseWind, wind);
  assert.match(shader.vertexShader, /position.y \* position.y/);
}
setWindTime(0);
assert.deepEqual(wind.value, { x: 0, y: 0, z: 0 });
console.log('PASS wind clock, shared uniforms, pause, seek and reset');
