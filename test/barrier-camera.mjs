import assert from 'node:assert/strict';
import {barrierCameraPan as p} from '../src/game/enginesound/barrier-camera.js';
// Nominal east-left track and a forward then rear-looking +Z/-Z camera.
assert.equal(p(1,1,0,0,1),-1); assert.equal(p(-1,1,0,0,1),1);
assert.equal(p(1,1,0,0,-1),1); assert.equal(p(-1,1,0,0,-1),-1);
assert.ok(Math.abs(p(1,1,0,1,0))<1e-9);
assert.ok(Math.abs(p(1,1,0,1,1)+Math.SQRT1_2)<1e-9);
assert.equal(p(-1,1,0,0,0),1);
assert.equal(p(1,NaN,0,0,1),-1);
// Rotate whole setup 90 degrees, relative answer remains the same.
assert.equal(p(-1,0,-1,-1,0),-1);
console.log('PASS relative wall direction preserves forward and mirrors rear, guards degenerate view');
