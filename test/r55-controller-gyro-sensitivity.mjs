import assert from 'node:assert/strict';
import {shapeNsGyro} from '../src/input/gyro-sensitivity.js';
const old=a=>Math.max(0,Math.min(1,(a-3)/42));
const result=[5,10,20,45].map(a=>[a,old(a),shapeNsGyro(old(a))]);
let previous=0;
for(let a=0;a<=60;a+=.25){
 const x=old(a),y=shapeNsGyro(x);
 assert(y>=previous&&y<=x&&y<=1);previous=y;
 if(x)assert.equal(shapeNsGyro(-x),-y);
 assert.equal(shapeNsGyro(x,1),x);
}
assert.equal(shapeNsGyro(null),null);assert.equal(shapeNsGyro(0),0);assert.equal(shapeNsGyro(1),1);
assert(shapeNsGyro(old(10))<.065);
console.log(JSON.stringify(result));
