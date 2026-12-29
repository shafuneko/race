import assert from 'node:assert/strict';
import * as T from 'three';
import { detailPools } from '../src/game/detail-pools.js';

for (const level of ['high','mid','low']) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera();
  const geo = new T.BoxGeometry(), mat = new T.MeshBasicMaterial();
  const source = new T.InstancedMesh(geo,mat,3);
  [8,4,2].forEach((x,i) => {
    source.setMatrixAt(i,new T.Matrix4().makeTranslation(x,0,0));
    source.setColorAt(i,new T.Color(x,0,0));
  });
  source.computeBoundingSphere();
  const register = detailPools(scene,level)(geo,mat,12,2);
  register(source);
  if (level === 'low') {
    assert.equal(scene.children.length,0);
    continue;
  }
  const mesh = scene.children[0];
  const move = x => {
    camera.position.x = x;
    camera.updateMatrixWorld();
    scene.onBeforeRender(null,scene,camera);
  };
  move(0);
  assert.equal(mesh.count,0);
  camera.layers.enable(2);
  move(0);
  assert.equal(mesh.count,level === 'high' ? 2 : 1);
  assert.equal(mesh.instanceMatrix.array[12],2);
  assert.equal(mesh.instanceColor.array[0],2);
  move(50);
  assert.equal(mesh.visible,false);
  move(18);
  assert.equal(mesh.count,level === 'high' ? 1 : 0);
  move(0);
  assert.equal(mesh.visible,true);
}
console.log('PASS detail distance, nearest cap, color, quality and probe exclusion');
