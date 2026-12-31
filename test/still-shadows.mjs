// The kept shadow map, on a renderer that only remembers which place of the world was drawn into which texel, and with what camera. After every
// picture each texel the shader may read has to hold the scenery of the right place at the right depth, and the cars where they are now - only there.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { keepShadows } from '../src/game/still-shadows.js';

const SIZE = 256, NEAR = 1, FAR = 1400, EXT = 30, texel = 2 * EXT / SIZE;
const sunDir = new THREE.Vector3(.45, .62, -.64).normalize();
const z = sunDir.clone(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
let seed = 11;
const R = (a = 1, b = 0) => { seed = seed * 16807 % 2147483647; return b + (a - b) * seed / 2147483647; };

const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), tree = new THREE.Mesh(), cars = [0, 1, 2].map(() => new THREE.Object3D());
sun.shadow.camera = new THREE.OrthographicCamera(-EXT, EXT, EXT, -EXT, NEAR, FAR); sun.shadow.mapSize.set(SIZE, SIZE); sun.shadow.bias = -.0004;
scene.add(tree, ...cars);

const sheets = new Map(), sheet = (depth) => { if (!sheets.has(depth)) sheets.set(depth, Array.from({ length: SIZE * SIZE }, () => null)); return sheets.get(depth); };
let last = null, painted = 0, target = 'screen';
const shadowMap = {
  enabled: true, autoUpdate: true, needsUpdate: false,
  // What three.js does with a light: the scenery or a car, through the shadow's camera, into the viewport.
  render([light], cast) {
    const { map, camera: c } = light.shadow, port = light.shadow.getViewport(0), into = sheet(map.depthTexture), P = new THREE.Vector3(), car = cars.indexOf(cast.children[0]), view = c.projectionMatrix.toArray().join();
    // three.js sends the projection only along with another program or another camera.
    assert.ok(!last || last.camera !== c || last.view === view, 'the same camera twice in a row, with another projection');
    last = { camera: c, view };
    const [u0, v0, w, h] = [port.x, port.y, port.z, port.w].map((v) => Math.round(v * SIZE)), eye = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
    assert.deepEqual([map.scissor.x, map.scissor.y, map.scissor.z, map.scissor.w], [u0, v0, w, h], 'the scissor is not the viewport'); assert.ok(u0 >= 0 && v0 >= 0 && u0 + w <= SIZE && v0 + h <= SIZE);
    if (car >= 0) P.setFromMatrixPosition(cars[car].matrixWorld); else { renderer.clear(); assert.deepEqual(cast.children, [tree], 'a car among what stands still'); }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = Math.floor((eye.dot(x) + c.left + (i + .5) / w * (c.right - c.left)) / texel), b = Math.floor((eye.dot(y) + c.bottom + (j + .5) / h * (c.top - c.bottom)) / texel), k = (v0 + j) * SIZE + u0 + i, top = eye.dot(z);
      if (car < 0) into[k] = { a, b, top, cars: [] };
      else { // on top of what is there
        assert.ok(into[k] && into[k].a === a && into[k].b === b, 'a car drawn where another place is kept'); close(into[k].top, top, 'height');
        if (Math.abs((a + .5) * texel - P.dot(x)) < 2 && Math.abs((b + .5) * texel - P.dot(y)) < 2) into[k] = { ...into[k], cars: [...into[k].cars, car] };
      }
    }
    painted += w * h;
  },
};
const renderer = {
  shadowMap, clear() {}, initRenderTarget() {}, state: { setScissorTest() {} }, getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget(t) { target = t; },
  copyTextureToTexture(from, to, { min, max }, at) { const A = sheet(from), B = sheet(to); for (let j = 0; j < max.y - min.y; j++) for (let i = 0; i < max.x - min.x; i++) { const s = A[(min.y + j) * SIZE + min.x + i]; assert.ok(s, 'a copy of what was never drawn'); B[(at.y + j) * SIZE + at.x + i] = s; } },
};
const close = (a, b, what, e = 1e-6) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);

const plain = THREE.ShaderChunk.shadowmap_pars_fragment, restore = keepShadows(renderer, scene, sun, sunDir, () => cars);
assert.notEqual(THREE.ShaderChunk.shadowmap_pars_fragment, plain);

const at = new THREE.Vector3(120, 4, -80), way = new THREE.Vector3(1, 0, 0), p = new THREE.Vector3(), q = new THREE.Vector4();
let full = 0, frames = 0;
for (let k = 0; k < 260; k++) {
  // Bends, a hill, a car set back on the road somewhere else, a stop, another picture in the same place.
  if (k % 60 === 59) at.set(R(3000, -3000), R(300), R(3000, -3000)); else if (k % 25 > 2) { way.applyAxisAngle(THREE.Object3D.DEFAULT_UP, R(.2, -.17)); at.addScaledVector(way, R(2.4)); at.y += k > 180 ? 16 : R(.2, -.1); }
  sun.target.position.copy(at); sun.position.copy(at).addScaledVector(sunDir, 700);
  // One car close by, one at the edge of the square and often beyond it, one that is hidden now and then.
  cars.forEach((c, i) => { c.position.copy(at).addScaledVector(x, [3, EXT * R(1.2, .8), -9][i]).addScaledVector(y, [-4, 5, EXT * .9][i]); c.visible = i < 2 || k % 7 > 1; c.updateMatrixWorld(); });
  if (k === 100) shadowMap.needsUpdate = true;
  painted = 0; last = null; target = 'screen';
  shadowMap.render([sun], scene, null); frames++;
  assert.equal(target, 'screen', 'the target is not put back'); assert.equal(shadowMap.needsUpdate, false);
  if (painted > SIZE * SIZE) full++;
  // The way of the shader from a point of the world to a texel.
  const map = sheet(sun.shadow.map.depthTexture), begin = Math.floor(Math.max(sun.shadow.intensity - .5, 0)), from = [begin % 64 / 64, Math.floor(begin / 64) / 64], wrong = new Set();
  let covered = 0;
  for (let n = 0; n < 4000; n++) {
    const s = R(EXT, -EXT) * .95, t = R(EXT, -EXT) * .95; p.copy(at).addScaledVector(x, s).addScaledVector(y, t).addScaledVector(z, R(690, -690)); // as far along the rays as the map went before
    q.set(p.x, p.y, p.z, 1).applyMatrix4(sun.shadow.matrix); assert.ok(q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1 && q.z > 0 && q.z < 1, 'a point that belongs on the map is off it');
    const u = (q.x + from[0]) % 1 * SIZE, v = (q.y + from[1]) % 1 * SIZE; if (Math.min(u % 1, v % 1) < .01 || Math.max(u % 1, v % 1) > .99) continue;
    const e = map[Math.floor(v) * SIZE + Math.floor(u)], a = Math.floor(p.dot(x) / texel), b = Math.floor(p.dot(y) / texel);
    assert.ok(e && e.a === a && e.b === b, `another place on the map: ${e?.a},${e?.b} for ${a},${b}`);
    close(q.z, (e.top - p.dot(z) - NEAR) / (sun.shadow.map.depthTexture && FAR + 1000 - NEAR), 'depth');
    cars.forEach((c, i) => { const on = c.visible && Math.abs((a + .5) * texel - c.position.dot(x)) < 2 && Math.abs((b + .5) * texel - c.position.dot(y)) < 2; if (on !== e.cars.includes(i)) wrong.add(i); covered += on; });
  }
  assert.equal(wrong.size, 0, 'a car is missing from the map, or still where it was'); assert.ok(covered);
}
assert.ok(full >= 5 && full < frames / 8, `${full} of ${frames} drawn whole`);
close(sun.shadow.bias, -.0004 * (FAR - NEAR) / (FAR + 1000 - NEAR), 'the bias is the same number of metres');

// The sun's shadow of another scene, or another light, is none of its business.
let passed = 0; const other = { shadow: { ...sun.shadow } }; restore(); const { render } = shadowMap; shadowMap.render = () => { passed++; };
const again = keepShadows(renderer, scene, sun, sunDir, () => cars); shadowMap.render([sun], new THREE.Scene(), null); shadowMap.render([other], scene, null); assert.equal(passed, 2); again();
assert.equal(THREE.ShaderChunk.shadowmap_pars_fragment, plain); assert.ok(render);
console.log(`PASS kept shadows: ${frames} pictures, ${full} drawn whole, every texel of the right place, no car missing or left behind`);
