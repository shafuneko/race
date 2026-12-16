import assert from 'node:assert/strict';
import { Scene } from 'three';
import { Smoke } from '../src/game/fx.js';

const fx = new Smoke(new Scene(), 2);
const wheels = [{contact:true, surf:0, slipVel:0, Fz:2500, cp:{x:0,y:0,z:0}}];
const car = {wheels, vel:{x:0,y:0,z:0}, speed:12};
const versions = () => ['position','psize','pcol','palpha'].map(k=>fx.geo.attributes[k].version);
const random = Math.random;
let calls=0;
Math.random = () => { calls++; return .5; };
try {
  fx.update(car, .02, 720);
  assert.deepEqual(versions(), [0,0,0,0]);
  assert.equal(calls, 1, 'idle tire still consumes its usual random draw');
  assert.equal(fx.mat.uniforms.scale.value, 648);

  wheels[0].slipVel=10;
  fx.update(car, .03, 540);
  assert.deepEqual(versions(), [1,1,1,1], 'new visible dust needs all attributes');
  assert.ok(fx.a[0]>0);
  const rgb=Array.from(fx.col);
  const a=fx.a[0];

  wheels[0].slipVel=0;
  fx.update(car, .02, 540);
  assert.deepEqual(versions(), [2,2,1,2], 'fade needs no RGB upload');
  assert.deepEqual(Array.from(fx.col),rgb);
  assert.ok(fx.a[0] < a);

  fx.life[0]=.005;
  fx.update(car, .02, 540);
  assert.deepEqual(versions(), [3,3,1,3], 'crossing expiration uploads alpha zero');
  assert.equal(fx.a[0],0);
  fx.update(car, .02, 540);
  assert.deepEqual(versions(), [3,3,1,3]);

  wheels[0].surf=3;
  fx.update(car, .03, 540);
  assert.deepEqual(versions(), [4,4,2,4], 'rough-surface re-emission updates RGB');
  assert.ok(fx.a[1]>0);

  wheels[0].surf=0;
  wheels[0].slipVel=10;
  fx.update(car, .03, 540);
  assert.deepEqual(versions(), [5,5,3,5], 'ring slot reused with fresh RGB');
  assert.equal(fx.head,1);
} finally { Math.random=random; }

console.log('Smoke uploads: idle, emission, fade, expiration, re-emission, wrap pass');
