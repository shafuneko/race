import assert from 'node:assert/strict';
import { CubeCamera, Object3D, Scene, WebGLCoordinateSystem, WebGLCubeRenderTarget } from 'three';
import { renderReflectionFaces } from '../src/game/reflection-faces.js';

function capture(optimized) {
  const scene = new Scene();
  const probe = new CubeCamera(.4, 900, new WebGLCubeRenderTarget(256));
  const obj = new Object3D();
  const member = new Object3D();
  scene.add(probe, obj); obj.add(member);
  obj.position.set(2, 3, 4); obj.rotation.set(.15, -.25, 0);
  member.position.set(3, 1, 5);

  const fullUpdate = scene.updateMatrixWorld.bind(scene);
  let passes = 0, face = 0, mip = 0, target = null;
  const snapshots = [];
  scene.updateMatrixWorld = (...args) => { passes++; return fullUpdate(...args); };
  const renderer = {
    coordinateSystem: WebGLCoordinateSystem,
    xr: {enabled: false}, shadowMap: {autoUpdate: true},
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    setRenderTarget: (t, f = 0, m = 0) => { target = t; face = f; mip = m; },
    render: (_scene, camera) => {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      assert.equal(renderer.shadowMap.autoUpdate, false);
      snapshots.push([face, mip, target.width, target.texture.mipmapsAutoUpdate,
        [...member.matrixWorld.elements], [...camera.matrixWorld.elements], [...camera.matrixWorldInverse.elements]]);
    },
  };
  for (let captureIndex = 0; captureIndex < 2; captureIndex++) {
    if (captureIndex) {
      probe.position.set(30, 3, -28);
      obj.position.set(21, -34, 8);
      // Simulate a newly ready asset hierarchy between frames.
      const parent = new Object3D(), pivot = new Object3D();
      parent.position.set(2, 3, 1);
      pivot.rotation.set(.04, .17, .09);
      scene.add(parent); parent.add(pivot); pivot.add(member);
    }
    if (optimized) renderReflectionFaces(renderer, scene, probe);
    else {
      renderer.shadowMap.autoUpdate = false;
      probe.update(renderer, scene);
      renderer.shadowMap.autoUpdate = true;
    }
    assert.equal(scene.matrixWorldAutoUpdate, true);
    assert.equal(renderer.shadowMap.autoUpdate, true);
    assert.equal(target, null);
    assert.equal(probe.renderTarget.texture.pmremVersion, captureIndex + 1);
  }
  return {passes, snapshots};
}
const a = capture(false), b = capture(true);
assert.equal(a.passes, 12);
assert.equal(b.passes, 2);
assert.deepEqual(b.snapshots, a.snapshots);
assert.deepEqual(b.snapshots.map(s => s[0]), [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5]);
assert.notDeepEqual(b.snapshots[0][4], b.snapshots[6][4]);

const renderer = {shadowMap: {autoUpdate: false}};
const scene = {matrixWorldAutoUpdate: false, updateMatrixWorld: () => assert.fail('manual transform policy superseded')};
const fail = {update: () => { throw new Error('capture failed'); }};
assert.throws(() => renderReflectionFaces(renderer, scene, fail), /capture failed/);
assert.equal(scene.matrixWorldAutoUpdate, false);
assert.equal(renderer.shadowMap.autoUpdate, false);
scene.matrixWorldAutoUpdate = true;
renderer.shadowMap.autoUpdate = true;
scene.updateMatrixWorld = () => {};
assert.throws(() => renderReflectionFaces(renderer, scene, fail), /capture failed/);
assert.equal(scene.matrixWorldAutoUpdate, true);
assert.equal(renderer.shadowMap.autoUpdate, true);
console.log('Reflection faces: six unchanged captures; only one full scene matrix pass; flags restored.');
