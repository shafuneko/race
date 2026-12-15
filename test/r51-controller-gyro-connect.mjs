import assert from 'node:assert/strict';
import {openSwitchStream,switchFilter} from '../src/input/controller-gyro-switch.js';
const desc=(reportId,reportCount)=>[{reportId,items:[{reportSize:8,reportCount}]}];
function mock(kind){
 const d=Object.assign(new EventTarget(),switchFilter,{opened:true,collections:[{inputReports:desc(0x30,48),outputReports:desc(1,47),children:[]}]});
 if(kind==='passiveNoOutput')d.collections[0].outputReports=[];
 let stream=kind==='passive'||kind==='passiveNoOutput'||kind==='zeros', tick=0;const writes=[];
 function emit(reportId,data){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,data,reportId}));}
 const timer=setInterval(()=>{if(!stream)return;const data=new DataView(new ArrayBuffer(48));data.setUint8(0,tick++&255);if(kind!=='zeros')data.setInt16(38,4096,true);emit(0x30,data);},15);
 d.sendReport=async(id,p)=>{
   assert.equal(id,1);writes.push(p[9]);
   if(kind==='coldNoAck'){stream=true;return;}
   if(kind==='zeros')return;
   if(kind==='coldFinalNoAck'&&p[9]===3){stream=true;return;}
   const a=new DataView(new ArrayBuffer(14));a.setUint8(12,128);a.setUint8(13,p[9]);emit(0x21,a);
 };
 return {d,writes,close:()=>clearInterval(timer)};
}
for(const [kind,wanted,packets]of [['passive',true,[]],['passiveNoOutput',true,[]],['coldFinalNoAck',true,[64,3]],['coldNoAck',true,[64]],['ackNoStream',false,[64,3]],['zeros',false,[64]]]){
 const x=mock(kind);try{assert.equal(await openSwitchStream(x.d),wanted);assert.deepEqual(x.writes,packets);}finally{x.close();}
}
console.log('PASS passive zero writes / cold valid no ACK / ACK without data rejected / zero frames rejected');
