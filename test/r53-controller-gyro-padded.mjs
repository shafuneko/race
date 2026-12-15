import assert from 'node:assert/strict';
import {switchSample,paddedSwitchInput,openSwitchStream,switchFilter} from '../src/input/controller-gyro-switch.js';
const caps=(id,reportCount)=>[{reportId:id,items:[{reportSize:8,reportCount}]}];
const mk=(inBytes=361,outBytes=48)=>Object.assign(new EventTarget(),switchFilter,{opened:true,collections:[{inputReports:caps(48,inBytes),outputReports:caps(1,outBytes),children:[]}]});
const a=new DataView(new ArrayBuffer(365),4,361);
a.setInt16(36,-129,true);a.setInt16(46,432,true);
assert.equal(switchSample({reportId:48,data:a}),null);
assert.equal(switchSample({reportId:48,data:a},true).acc[0],-129);
assert.equal(switchSample({reportId:49,data:a},true),null);
assert.equal(switchSample({reportId:48,data:new DataView(new ArrayBuffer(360))},true),null);
assert(paddedSwitchInput(mk()));assert(!paddedSwitchInput(mk(361,47)));
assert(!paddedSwitchInput(Object.assign(mk(),{vendorId:1})));
function emit(d,reportId,data){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,reportId,data}));}
function frames(d,on){for(let i=0;i<3;i++){const data=new DataView(new ArrayBuffer(361));data.setUint8(0,i+1);if(on)data.setInt16(38,4096,true);emit(d,48,data);}}
const live=mk();live.sendReport=async()=>assert.fail('valid passive mode must not write');
assert(await openSwitchStream(live,undefined,async()=>{frames(live,true);return true;}));
const cold=mk(), writes=[];
cold.sendReport=async(id,p)=>{writes.push([id,p.length,p[9],p[10],p[47]]);const a=new DataView(new ArrayBuffer(14));a.setUint8(12,128);a.setUint8(13,p[9]);emit(cold,0x21,a);if(p[9]===3)frames(cold,true);};
assert(await openSwitchStream(cold,undefined,async()=>{frames(cold,false);return true;}));
assert.deepEqual(writes,[[1,48,64,1,0],[1,48,3,48,0]]);
const mismatch=mk(361,47);mismatch.sendReport=async()=>assert.fail('mismatched descriptor must not write');
assert.equal(await openSwitchStream(mismatch,undefined,async()=>{frames(mismatch,true);return true;}),false);
const none=mk();none.sendReport=async()=>assert.fail('never send without seeing the padded family');
assert.equal(await openSwitchStream(none),false);
console.log('PASS padded parser, narrow descriptor, passive zero writes, guarded zero-to-live full setup, no observations fail closed');
