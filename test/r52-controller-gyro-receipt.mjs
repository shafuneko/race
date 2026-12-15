import assert from 'node:assert/strict';
import {openSwitchStream,switchFilter} from '../src/input/controller-gyro-switch.js';
const descriptor=(reportId,reportCount)=>[{reportId,items:[{reportSize:8,reportCount}]}];
const d=Object.assign(new EventTarget(),switchFilter,{opened:false,collections:[{inputReports:descriptor(48,48),outputReports:descriptor(1,47),children:[]}]});
const receipt=()=>({reports:{},commands:{},valid:0,shape:0,zero:0,accel:0,gyro:0,duplicate:0});
const r=receipt();
function emit(reportId,data){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,data,reportId}));}
function frame(t,acc,len=48){const a=new DataView(new ArrayBuffer(len));a.setUint8(0,t);if(acc)a.setInt16(38,acc,true);emit(48,a);}
d.sendReport=async()=>assert.fail('passive stream must not send');
assert.equal(await openSwitchStream(d,r,async()=>{d.opened=true;frame(1,0);frame(1,0,47);frame(2,4096);frame(2,4096);frame(3,4096);frame(4,4096);return true;}),true);
assert.deepEqual(r.reports,{'open:0x30/48':5,'open:0x30/47':1});
assert.deepEqual([r.valid,r.zero,r.shape,r.duplicate],[3,1,1,1]);
assert.deepEqual(r.commands,{});
const n=receipt();
d.sendReport=async(_,p)=>{const a=new DataView(new ArrayBuffer(14));a.setUint8(13,p[9]);emit(0x21,a);};
assert.equal(await openSwitchStream(d,n),false);
assert.deepEqual(n.commands,{64:'NACK'});assert.deepEqual(n.reports,{'40:0x21/14':1});
console.log('PASS pre-open receipt, valid passive stream, shape/zero/duplicate, exact NACK');
