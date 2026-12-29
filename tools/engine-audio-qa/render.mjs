import { firingOrderMain, firingPreset } from '../../src/game/enginesound/firing-order.js';
import { buildSpec } from '../../src/sim/carspec.js';
import { readFileSync,writeFileSync,mkdirSync,existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { engineWorkletMain } from '../../src/game/enginesound/worklet.js';
import { mechWorkletMain } from '../../src/game/enginesound/mech.js';
import { MECH } from '../../src/game/enginesound/mechpresets.js';
import { ENGINE_SOUNDS } from '../../src/game/enginesound/presets.js';
import { EXHAUST_IRS } from '../../src/game/enginesound/irs.js';
import { CARS } from '../../src/sim/cars.js';
import { ENGINES } from '../../src/sim/engines.js';
const sr=48000, B=128, N=sr*8, out=process.env.OUTPUT || 'qa-audio/raw';mkdirSync(out,{recursive:true});
let Proc; globalThis.sampleRate=sr; globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null}}};globalThis.registerProcessor=(s,c)=>{Proc=c};
const cabin = existsSync(new URL('../../src/game/enginesound/cabin.js',import.meta.url)) ? (await import('../../src/game/enginesound/cabin.js')).cabinTransfer : null;
const carSpec={ S15:CARS.NIS_S15, GT86:CARS.TOY_86, '720S':CARS.MCL_720S, V8:{...CARS.KAZE_GT,wheelbase:2.57,engine:'F'}, ROTARY:{...CARS.KAZE_GT,wheelbase:2.57,engine:'F'} };
const engines={S15:['I4_TURBO',4],GT86:['F4_NA',4],'720S':['V8_FLAT_TT',8], V8:['V8_CROSS',8], ROTARY:['R2_ROTARY',null]};
function hist(t,e){
 const interp=(a,b,f)=>a+(b-a)*Math.max(0,Math.min(1,f));
 if(t<.7)return [e.idle,.08,.02,0,0];
 if(t<1.7){const f=t-.7;return [interp(e.idle,3600,f),interp(.08,.64,f),.65,0,e.turbo ? .43*f*f:0];}
 if(t<3.1)return [3600,.64,.65,0,e.turbo?.43:0];
 if(t<4.9){const f=(t-3.1)/1.8;return [interp(3600,e.redline,f),1,1,0,e.turbo?interp(.43,1,f):0];}
 if(t<5.35)return [e.redline+100,.8,1,Math.floor(t*32)%2,e.turbo?1:0];
 if(t<6.65){const f=(t-5.35)/1.3;return [interp(e.redline,3200,f),0,0,0,e.turbo?.75*Math.exp(-8*f):0];}
 if(t<7.55){const f=(t-6.65)/.9;return [interp(3200,5200,f),.86,.94,0,e.turbo?.85*f:0];}
 return [interp(5200,3000,(t-7.55)/.45),0,0,0,0];
}
const module = new WebAssembly.Module(readFileSync(new URL('../firing-order/firing-order.wasm', import.meta.url)));
const ids = { S15:'NIS_S15', GT86:'TOY_86', '720S':'MCL_720S' };
const report={sr, block:B, variants:[], exterior:1, cockpit:0, duration:N/sr, steady:[2.1,3.0,3600]};
for(const [model,fn,div,nc] of [['classic',engineWorkletMain,1,2],['mech',firingOrderMain,1,2],['lite',mechWorkletMain,2,3]]){
 if(process.env.MODELS&&!process.env.MODELS.split(',').includes(model))continue;
 for(const [label,[key,cyl]] of Object.entries(engines)){
  if(process.env.ENGINES&&!process.env.ENGINES.split(',').includes(label))continue;
  const e=Object.values(ENGINES).find(v=>v.sound===key);
  if(!e)throw Error(key);
  for(const [view,ext] of [['outside',1],['cockpit',0]]){
   if(process.env.SELECTION&&!process.env.SELECTION.split(',').includes(label+':'+view))continue;
   // A fresh worklet scope resets its internal noise seed for every clip.
   new Function('return ('+fn.toString()+')();')();
   const fo = model==='mech';
   const p=new Proc({processorOptions:{div,module}});
   if (fo) {
    const motor=Object.keys(ENGINES).find(k=>ENGINES[k].sound===key);
    const spec=buildSpec('F','RWD',null,motor,ids[label]??'KAZE_GT');
    p.port.onmessage({data:firingPreset(spec)});
   } else {
    const preset=model==='classic'?{...ENGINE_SOUNDS[key],redline:e.redline}:{...MECH[key](),redline:e.redline,idle:e.idle,levelMax:24};
    p.port.onmessage({data:{type:'preset',p:structuredClone(preset)}});
   }
   const render=new Float32Array(N*nc),ch=Array.from({length:nc},()=>new Float32Array(B));
   const names=['rpm','load','throttle','cut','boost'], params=Object.fromEntries([...names,'ext'].map(k=>[k,[0]]));params.ext[0]=ext;
   if (fo) {
    for (const {name} of Proc.parameterDescriptors) params[name] ??= [0];
    params.mic[0]=ext?0:2;
   }
   const times=[]; const usageStart=process.cpuUsage(); let pk=0, power=0, maxStep=0;const prev=new Array(nc).fill(0);
   for(let i=0;i<N;i+=B){
    const h=hist(i/sr,e);for(let j=0;j<names.length;j++)params[names[j]][0]=h[j];
    const t=performance.now();p.process([], [ch], params);times.push(performance.now()-t);
    for(let k=0;k<B;k++)for(let j=0;j<nc;j++){
     const x=ch[j][k];if(!Number.isFinite(x))throw Error('NaN '+key+' '+model+' '+i);
     render[(i+k)*nc+j]=x;pk=Math.max(pk,Math.abs(x));power+=x*x;maxStep=Math.max(maxStep,Math.abs(x-prev[j]));prev[j]=x;
    }
   }
   const file=[label,model,view].join('-');writeFileSync(out+'/'+file+'.f32',Buffer.from(render.buffer));
   const cpu=process.cpuUsage(usageStart); const elapsed=times.reduce((a,b)=>a+b,0),sorted=times.slice(10).sort((a,b)=>a-b), rms=Math.sqrt(power/render.length);
   if(!(pk<4&&rms>1e-4))throw Error(file+' peak/RMS invalid');
   report.variants.push({file,label,key,cyl,model,view,nc,pk,rms,maxStep,realtimePct:elapsed/(N/sr*10),p95ms:sorted[Math.floor(sorted.length*.95)],cpuPct:(cpu.user+cpu.system)/(N/sr*10000),bad:p.dsp?.bad??0, studio:fo, ...(model==='lite'&&cabin?{transfer:cabin(carSpec[label],ext===0)}:{})});
  }
 }
}
writeFileSync(out+'/metrics.json',JSON.stringify(report,null,2));
writeFileSync(out+'/ir-D.json',JSON.stringify(EXHAUST_IRS.D));
if(EXHAUST_IRS.D_DRY)writeFileSync(out+'/ir-D_DRY.json',JSON.stringify(EXHAUST_IRS.D_DRY));
