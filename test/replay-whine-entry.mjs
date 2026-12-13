import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';
const trace=[];
const param=(id,value=0)=>({value,
 setTargetAtTime(...a){trace.push([id,'target',...a]);},
 setValueAtTime(...a){trace.push([id,'value',...a]);},
 cancelScheduledValues(...a){trace.push([id,'cancel',...a]);},
});
const empty=Object.fromEntries(['frequency','gain','delayTime','pan'].map(k=>[k,param('ignored')]));
const a=new Proxy({
 ctx:{currentTime:1,state:'running'}, _driveAudio:true, ext:1, _setDrive(){}, _setCoastRelease(){}, _tvMode(){},
 whOsc:{frequency:param('osc')}, whBP:{frequency:param('band')}, whGain:{gain:param('gain')}, eOsc:{frequency:param('engine')},
 _replayWhineDirect:false, replayCutOutput:null, liveCutOutput:null,
},{get:(o,k)=>k==='sim'?null:k in o?o[k]:empty});
const legacy={rpm:4100, throttleEff:.58, engineT:110, speed:8, spec:{wheelRadius:.315},wheels:[]};
const modern={...legacy,replayShaft:{gear:1,shaft:450}};
const frame=(car,gain=0)=>{
 a.ctx.currentTime+=.016;
 a.whGain.gain.value=gain;
 trace.length=0;
 CarAudio.prototype.update.call(a,car,false);
 return trace.filter(x=>x[0]!=='ignored');
};
const exactHz=450/Math.PI/2*19;
const v=frame(legacy);
assert.equal(v.find(x=>x[0]==='gain')[2],0,'legacy and TV still silence');
assert.equal(v.find(x=>x[0]==='osc')[1],'target');
const tv=frame(legacy,.004);
assert.equal(tv.find(x=>x[0]==='osc')[1],'target','no TV pitch preparation');
const first=frame(modern);
assert.deepEqual(first.filter(x=>x[0]==='osc'||x[0]==='band').slice(0,4),[
 ['osc','cancel',a.ctx.currentTime],['band','cancel',a.ctx.currentTime],
 ['osc','value',exactHz,a.ctx.currentTime],['band','value',exactHz,a.ctx.currentTime]]);
assert.equal(first.find(x=>x[0]==='gain').at(-1),.08);
assert.deepEqual(first.find(x=>x[0]==='engine').slice(0,3),v.find(x=>x[0]==='engine').slice(0,3));
const second=frame(modern,.005);
assert.equal(second.find(x=>x[0]==='osc')[1],'target','no repeated prime');
frame(legacy,.005);
const fast=frame(modern,1e-9);
assert.equal(fast.find(x=>x[0]==='osc')[1],'target','even tiny existing fade prevents a snap');
frame(legacy,0);
const neutral=frame({...modern,replayShaft:{gear:0,shaft:0}});
assert.equal(neutral.find(x=>x[0]==='osc')[1],'target');
assert.equal(neutral.find(x=>x[0]==='gain')[2],0);
const engage=frame(modern);
assert.equal(engage.find(x=>x[0]==='osc')[1],'target','rolling gear engagement preserves stock glide');
CarAudio.prototype._muteDrive.call(a,a.ctx.currentTime);
assert.equal(frame(modern).find(x=>x[0]==='osc'&&x[1]==='value')[2],exactHz);
for(let i=0;i<20;i++){
 const z=frame({...legacy,gear:1,gearRatio:()=>14.8666,inputShaft:()=>30});
 assert.equal(z.find(x=>x[0]==='osc')[1],'target','live does not prime');
}
console.log('PASS first silent direct prime, original TV/fade/legacy/live, neutral engagement and paused re-entry');
