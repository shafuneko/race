import assert from 'node:assert/strict';
import { capturePhysicsDebug, forceHue } from '../src/game/physics-debug.js';
import { V3, Q } from '../src/sim/dmath.js';
const v=(x=0,y=0,z=0)=>new V3(x,y,z);
const wheel=(i, fx,fy,Fz,contact)=>({i,fx,fy,Fz,contact, fwd:v(0,0,1),lat:v(1,0,0),n:v(0,1,0),
  cp:v(i,.1,2),wc:v(i,.5,2),hp:v(i,1,2),R:.3});
const wheels=[wheel(0,-2100,-600,3600,true),wheel(1,-1900,1200,3100,true),
  wheel(2,3e6,2e6,0,false),wheel(3,-1100,100,2200,true)];
const car={spec:{dims:[4.2,1.8],wheelbase:2.4,frontWeight:.5},pos:v(20,.5,30),fwd:v(0,0,1),q:new Q(),force:v(700,-40,-4500),previewTire:'r5',wheels,speed:20};
const world={car,track:{},t:2.3};
const s=capturePhysicsDebug(world);
assert.deepEqual(s.sum,[700,8900,-5100]);
assert.deepEqual(s.chassis,[700,-40,-4500]);
assert.deepEqual(s.wheels[0].force,[-600,3600,-2100]);
assert.deepEqual(s.wheels[0].mount,[20,1.5,32]);
assert.deepEqual(s.wheels[2].force,[0,0,0]);
assert.equal(s.wheels[2].loaded,false);assert.equal(s.model,'R5');
assert.equal(s.box.cx,20);assert.equal(s.box.hx,.9);
wheels[0].cp.x=999;wheels[0].fx=200;world.t=5;car.force.y=300;
assert.deepEqual(s.wheels[0].patch,[0,.1,2]);
assert.deepEqual(s.chassis,[700,-40,-4500]);assert.equal(s.t,2.3);
assert.throws(()=>{s.wheels[0].patch[0]=200},TypeError);
assert.deepEqual([0,4000,8000,18000].map(forceHue),[188,48,4,4]);
assert(forceHue(100)<forceHue(0));assert(forceHue(5000)<forceHue(4000));
console.log('PASS physics inspector captures immutable solver forces, zeros unloaded contacts, keeps chassis and tire sums separate, and uses absolute color scale');
