import assert from 'node:assert/strict';
import { parseFactory,parseInput,steering,ownsPad,filter,createControllerGyro } from '../src/input/controller-gyro.js';
const f=new DataView(new ArrayBuffer(37)); f.setUint8(0,2);
for(let j=0;j<3;j++){f.setInt16(7+4*j,4000,true);f.setInt16(9+4*j,-4000,true);f.setInt16(23+4*j,8192,true);f.setInt16(25+4*j,-8192,true);}
f.setInt16(19,200,true);f.setInt16(21,200,true);
const d=new DataView(new ArrayBuffer(100),7,63);d.setInt16(13,-258,true);d.setInt16(19,-8192,true);
const cal=parseFactory(f);
assert.equal(parseInput({reportId:1,data:d},cal).acc[0],-1);
assert.equal(parseInput({reportId:1,data:d},cal).gyro[0],-258*cal.g[0]);
assert.equal(parseInput({reportId:17,data:d},cal),null);
assert.equal(parseFactory(new DataView(new ArrayBuffer(37))),null);
const id={id:'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'};
assert(ownsPad([id])); assert(!ownsPad([id,id])); assert(!ownsPad([{id:'GameSir'}]));
let n=0; const q=steering(), D=Math.PI/180;
const advance=(angle,rate=0)=>{n+=10;q.update({gyro:[0,0,rate*D],acc:[Math.sin(angle*D),Math.cos(angle*D),0],tick:n},n);};
for(let j=0;j<22;j++)advance(0);
assert.equal(q.sample(0,n),0);
for(let j=1;j<=45;j++)advance(j,100);
assert(q.sample(0,n)>.98);assert.equal(q.sample(.5,n),null);assert.equal(q.sample(0,n),null);
for(let j=0;j<90;j++)advance(0);
assert.equal(Math.abs(q.sample(0,n)),0);
for(let j=1;j<=45;j++)advance(-j,-100);
assert(q.sample(0,n)<-.98);
assert.equal(q.sample(0,n+101),null);assert.equal(q.status(),'recenter');
class Bus extends EventTarget {}
const hid=new Bus(),win=new Bus(),doc=new Bus(),dev=Object.assign(new Bus(),filter,{opened:false,async open(){this.opened=true},async close(){this.opened=false},async receiveFeatureReport(i){assert.equal(i,2);return f}});
win.isSecureContext=true;doc.hasFocus=()=>true;
let requests=0;hid.requestDevice=async x=>{requests++;assert.deepEqual(x.filters,[filter,{vendorId:0x057e,productId:0x2009}]);return [dev];};
const p=createControllerGyro({nav:{hid},win,doc,clock:{now:()=>n}});
assert.equal(p.status(),'off');assert.equal(requests,0);assert.equal(p.sample(0),null);
assert.equal(await p.connect(),true);assert.equal(p.status(),'neutral');assert.equal(p.sample(0),null);
const updates=[];
p.onChange(() => updates.push(p.status()));
const still = new DataView(new ArrayBuffer(63)); still.setInt16(21,8192,true);
for (let frame=0; frame<20; frame++) {
  n+=10; still.setUint16(9,frame,true);
  const report=new Event('inputreport');
  Object.defineProperties(report,{device:{value:dev},reportId:{value:1},data:{value:still},timeStamp:{value:n}});
  dev.dispatchEvent(report);
}
assert.equal(p.status(),'ready');
assert.deepEqual(updates,['ready'], 'DS4 calibration completion notifies the settings listener once');
const gone=new Event('disconnect');Object.defineProperty(gone,'device',{value:dev});hid.dispatchEvent(gone);
assert.equal(p.sample(0),null);assert.equal(p.status(),'off');assert.equal(dev.opened,false);
hid.requestDevice=async()=>{throw Error('denied')};
assert.equal(await p.connect(),false);assert.equal(p.status(),'off');
assert.equal(createControllerGyro({nav:{},win,doc}).supported,false);
console.log('PASS: signed USB, one pad, neutral and both signs, stick, stale, disconnect, deny, no API');
