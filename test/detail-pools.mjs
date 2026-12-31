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
// A wood to walk, drive and jump through: at every step the nearest trees within range, no others.
{
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(), geo = new T.BoxGeometry(), mat = new T.MeshBasicMaterial();
  const range = 60, limit = 20, register = detailPools(scene,'high')(geo,mat,range,limit), trees = [];
  let seed = 3;
  const R = (a,b) => { seed = seed * 16807 % 2147483647; return a + (b - a) * seed / 2147483647; };
  for (const [x,z,n] of [[0,0,900],[200,0,60],[0,200,2],[200,200,400]]) {
    const im = new T.InstancedMesh(geo,mat,n);
    for (let i = 0; i < n; i++) {
      const at = [R(x,x+200),R(0,8),R(z,z+200)].map(Math.fround);
      im.setMatrixAt(i,new T.Matrix4().makeTranslation(...at));
      im.setColorAt(i,new T.Color(0,0,0));
      trees.push(at);
    }
    im.computeBoundingSphere();
    register(im);
  }
  camera.layers.enable(2);
  const mesh = scene.children[0], from = at => Math.hypot(at[0]-camera.position.x,at[1]-camera.position.y,at[2]-camera.position.z);
  let full = 0;
  for (let k = 0; k < 400; k++) {
    if (k % 80 === 0) camera.position.set(R(0,400),2,R(0,400));
    const way = k / 23, step = [.6,1.2,4,30][k % 4];
    camera.position.x += Math.cos(way) * step; camera.position.z += Math.sin(way) * step;
    camera.updateMatrixWorld();
    scene.onBeforeRender(null,scene,camera);
    const want = trees.map(from).filter(d => d < range).sort((a,b) => a - b).slice(0,limit);
    const got = Array.from({ length: mesh.count }, (_,i) => from(mesh.instanceMatrix.array.subarray(i*16+12,i*16+15))).sort((a,b) => a - b);
    assert.equal(got.length,want.length);
    got.forEach((d,i) => assert.ok(Math.abs(d - want[i]) < 1e-9,'not the nearest trees'));
    full += got.length === limit;
  }
  assert.ok(full > 100 && full < 390);
}
console.log('PASS detail distance, nearest cap, color, quality and probe exclusion');
