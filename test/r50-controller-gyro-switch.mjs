import assert from 'node:assert/strict';
import {switchSample,switchProjection,enableSwitch,switchFilter} from '../src/input/controller-gyro-switch.js';
import {steering,createControllerGyro} from '../src/input/controller-gyro.js';
const frame=new DataView(new ArrayBuffer(52),4,48);
frame.setInt16(36,-123,true);frame.setInt16(46,456,true);
assert.equal(switchSample({reportId:48,data:frame}).acc[0],-123);
assert.equal(switchSample({reportId:63,data:frame}),null);
assert.equal(switchSample({reportId:48,data:new DataView(new ArrayBuffer(47))}),null);
let n=0;
const core=steering(0,true), p=switchProjection(core,()=>n);
const rad=Math.PI/180;
const feed=(a,k=25,pitch=0)=>{for(let j=0;j<k;j++){n+=10;p.update({acc:[4096*Math.cos(a*rad)*Math.cos(pitch*rad),4096*Math.sin(a*rad)*Math.cos(pitch*rad),4096*Math.sin(pitch*rad)],gyro:[0,0,0],tick:n},n)}};
feed(0,20,80);assert.equal(p.capture(),false);
feed(0,20);assert(p.capture());assert.equal(p.status(),'returnCenter');
feed(40,25);assert.equal(p.sample(0,n),null);
feed(4,25);assert.equal(p.status(),'ready');assert(p.sample(0,n)<-.015); // a near-center re-arm never re-zeroes the physical center
feed(0,125);assert.equal(Math.abs(p.sample(0,n)),0);
feed(45,125);assert(p.sample(0,n)<-.99);
feed(-45,125);assert(p.sample(0,n)>.99);
assert.equal(p.sample(-.5,n),null);assert.equal(p.sample(0,n),null);
feed(0,125);assert.equal(p.sample(0,n),null);assert.equal(Math.abs(p.sample(0,n)),0);
assert.equal(p.sample(0,n+101),null);assert.equal(p.status(),'returnCenter');
n+=110;feed(-45,25);assert.equal(p.sample(0,n),null);
feed(0,25);assert.equal(p.status(),'ready');assert.equal(p.sample(0,n),0);
feed(45,125);assert(p.sample(0,n)<-.99);
p.suspend();assert.equal(p.sample(0,n),null);feed(45,25);assert.equal(p.sample(0,n),null);
feed(0,25);assert.equal(p.status(),'ready');
p.reset();assert.equal(p.status(),'neutralPrompt');assert.equal(p.sample(0,n),null);
feed(12,25,30);assert(p.capture());feed(12,25,30);assert.equal(p.peek(n),0);
feed(24,25,30);assert(p.capture());feed(24,25,30);assert.equal(p.peek(n),0);
feed(12,25,30);assert(p.capture());feed(12,25,30);assert.equal(p.peek(n),0);
feed(32,125,45);assert(p.sample(0,n)<-.38);feed(-8,125,20);assert(p.sample(0,n)>.38);
assert.equal(p.peek(n+101),null);assert.equal(p.status(),'ready');
p.reset();feed(0,25,30);assert(p.capture());feed(0,25,30);
for(const direction of [1,-1]){
 for(const a of [45,60,75,90,105,150,179,185,170,120,60]){
   feed(direction*a,125,42);
   assert(p.sample(0,n)*direction<-.98);
   assert(p.peek(n)*direction<-.98);
 }
 feed(0,125,30);assert.equal(p.sample(0,n),0);
 feed(direction*112,125,30);assert(p.sample(0,n)*direction<-.98);
 feed(0,125,30);assert.equal(p.sample(0,n),0);
}
// Beyond one revolution, re-arm instead of guessing a wrap direction.
for(const a of [60,120,180,240,300,350,375])feed(a,125,30);
assert.equal(p.sample(0,n),null);feed(0,25,30);assert.equal(p.sample(0,n),0);
// Invalid near-flat pose still falls back; returning to neutral re-arms.
feed(75,125,82);assert.equal(p.sample(0,n),null);
feed(0,25,30);assert.equal(p.sample(0,n),0);
const ds=steering();let tick=0;
for(let j=0;j<25;j++){tick+=10;ds.update({gyro:[0,0,0],acc:[0,1,0],tick},tick);}
for(let j=0;j<125;j++){tick+=10;ds.update({gyro:[0,0,0],acc:[Math.sin(112*rad),Math.cos(112*rad),0],tick},tick);}
assert.equal(ds.status(),'recenter');assert.equal(ds.sample(0,tick),null);
class Bus extends EventTarget {}
const packetSizes=(id,count)=>[{reportId:id,items:[{reportSize:8,reportCount:count}]}];
const b=Object.assign(new Bus(),switchFilter,{opened:true,collections:[{inputReports:packetSizes(48,48),outputReports:packetSizes(1,47),children:[]}]});
const packets=[];
b.sendReport=async(id,p)=>{packets.push([id,p.length,p[9],p[10]]);const e=new Event('inputreport'),d=new DataView(new ArrayBuffer(14));d.setUint8(12,0x80);d.setUint8(13,p[9]);Object.assign(e,{device:b,reportId:0x21,data:d});b.dispatchEvent(e);};
assert(await enableSwitch(b));assert.deepEqual(packets,[[1,47,64,1],[1,47,3,48]]);
b.collections[0].outputReports=packetSizes(1,48);assert.equal(await enableSwitch(b),false);
console.log('PASS Nintendo signed input, descriptor and ordered ACK, shaped signed calibration, centered/held left/right, stick and stale');
