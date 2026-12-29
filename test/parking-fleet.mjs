import assert from 'node:assert/strict';
import * as T from 'three';
import { parkingFleet } from '../src/game/commuter-view.js';

const cars=Array.from({length:40},(_,i)=>{
  const p=new T.Vector3(0,0,-15-i);
  return {type:i%4, color:new T.Color(), matrix:new T.Matrix4().setPosition(p),
    bounds:new T.Sphere(p,2.85)};
});
for(const low of [false,true]) {
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,1,.1,8000);
  parkingFleet(scene,cars,low);
  const count=()=>scene.children.reduce((n,m)=>n+m.count,0);
  function refresh() {
    camera.updateMatrixWorld();
    scene.onBeforeRender(null,scene,camera);
  }
  camera.layers.enable(2);
  refresh();
  assert.equal(count(),low?10:28);
  assert.ok(scene.children.every(m=>m.material.defines.PARKED_CAR===1 && !m.castShadow));
  camera.rotation.y=Math.PI;
  refresh();
  assert.equal(count(),0);
  camera.rotation.y=0;
  camera.position.z=125;
  refresh();
  assert.equal(count(),low?0:28);
  camera.position.z=250;
  refresh();
  assert.equal(count(),0);
  camera.position.z=0;
  camera.layers.set(0);
  refresh();
  assert.equal(count(),0);
}
console.log('PASS parking camera turns, range, caps, lights and reflection exclusion');
