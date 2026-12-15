import assert from 'node:assert/strict';
import {steering} from '../src/input/controller-gyro.js';
import {switchProjection} from '../src/input/controller-gyro-switch.js';
const rad=Math.PI/180;
for(const [degrees,frames] of [[90,9],[-90,9],[180,18],[-180,18],[220,22],[-220,22]])for(const pitch of [0,27]){
 let t=0,tick=0, core=steering(0,true), projection=switchProjection(core,()=>t);
 const input=(angle,speed=0,scale=1,delta=1000/60,p=pitch,offset=0)=>{
  t+=delta;const a=(angle+offset)*rad,b=p*rad;
  projection.update({acc:[Math.cos(a)*Math.cos(b)*4096*scale,Math.sin(a)*Math.cos(b)*4096*scale,Math.sin(b)*4096*scale],gyro:[0,0,-speed*rad],tick:tick++&255},t);
 };
 for(let i=0;i<20;i++)input(0);
 assert(projection.capture());
 for(let i=0;i<20;i++)input(0);
 for(let i=1;i<=frames;i++){
  input(degrees*i/frames,degrees/frames*60,i%2?1.33:.70,1000/60,pitch,i%2?30:-30);
  const value=projection.sampleDegrees(0,t);
  assert(value!==null, 'fresh velocity must not be cut off by transient linear acceleration');
  assert(Math.abs(value+degrees*i/frames)<.001,[degrees,pitch,i,value]);
 }
 input(degrees);
 assert(Math.abs(projection.sampleDegrees(0,t)+degrees)<.001);
 for(let i=1;i<=frames;i++){
  input(degrees*(1-i/frames),-degrees/frames*60,1.35);
  assert(Math.abs(projection.sampleDegrees(0,t)+degrees*(1-i/frames))<.001);
 }
 input(0);assert(Math.abs(projection.sampleDegrees(0,t))<.001);
 assert.equal(projection.sampleDegrees(0,t+101),null,'true packet gap remains blocked');
}
{
 let t=0,i=0, core=steering(0,true);
 const input=(a,w,ms=16)=>{t+=ms;core.update({acc:a,gyro:w,tick:i++&255},t);};
 for(let k=0;k<20;k++)input([0,1,0],[0,0,0]);
 for(let k=0;k<35;k++)input([0,1.4,0],[0,0,0]);
 assert.equal(core.sampleDegrees(0,t),null,'prolonged unobservable gravity must not stay live');
 core.reset();for(let k=0;k<20;k++)input([0,1,0],[0,0,0]);
 // Pitch about the transformed X axis until the roll axis is nearly vertical.
 for(let k=1;k<=10;k++){const a=k*8*rad;input([0,Math.cos(a),Math.sin(a)],[500*rad,0,0]);}
 assert.equal(core.sampleDegrees(0,t),null,'near-flat posture remains unsafe');
}
console.log('PASS fast NS roll during disturbed gravity, both signs across ±180°, reclined pose, center unwind, real timeout and near-flat safety');
