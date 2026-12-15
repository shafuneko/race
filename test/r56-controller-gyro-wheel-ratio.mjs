import assert from 'node:assert/strict';
import {steering} from '../src/input/controller-gyro.js';
import {switchProjection} from '../src/input/controller-gyro-switch.js';
import {gyroWheelCommand} from '../src/input/gyro-wheel-ratio.js';
const spec={maxSteer:.6,steerRatio:12};
for(const gain of [.25,1,2,4]){
 const x=gyroWheelCommand(-21,gain,spec);
 assert.equal(x.wheelDegrees,-21*gain);
 assert.equal(x.steer,x.wheelDegrees/(.6*12*180/Math.PI));
}
assert.equal(gyroWheelCommand(-220,4,spec).steer,-1);
assert.equal(gyroWheelCommand(220,4,spec).steer,1);
assert.equal(gyroWheelCommand(null,1,spec),null);
const D=Math.PI/180;let t=0;
const p=switchProjection(steering(0,true),()=>t);
const feed=(a,k=125)=>{for(let j=0;j<k;j++){t+=10;p.update({acc:[Math.cos(a*D)*.82,Math.sin(a*D)*.82,.57236],gyro:[0,0,0],tick:t},t);}};
feed(0,20);assert(p.capture());feed(0,20);
for(const sign of [1,-1]){
 for(const a of [45,60,90,105,170,185,235,290,350,400,465,520,575,640,720,640,575,520,465,400,350,290,235,185,170,105,60,0]){
   feed(sign*a);assert(Math.abs(p.sampleDegrees(0,t)+sign*a)<.08,[sign,a,p.sampleDegrees(0,t)]);
 }
}
feed(70);assert.equal(p.sampleDegrees(0,t+101),null);feed(70,25);assert.equal(p.sampleDegrees(0,t),null);feed(0,25);assert.equal(p.sampleDegrees(0,t),0);
for(const a of [45,100,155,200])feed(a);assert.equal(p.sampleDegrees(0,t+101),null);assert.equal(p.status(),'neutralPrompt'); // Cannot know the winding after losing multi-turn samples.
console.log('PASS continuous signed wheel degrees both directions to 720°, unwind, weighted lock and stale guard');
