// Node >=22.15. Run from this candidate checkout: node test/bench-r5-carcass-rollback.mjs
// Optionally pin CPU: taskset -c <available CPU> node test/bench-r5-carcass-rollback.mjs
// A loads only the original carcass source from BASE_REF; B uses the worktree. Both exercise the same World.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

if (!process.env.VARIANT) {
  const base=process.env.BASE_REF||'c72cc9ad8139afafba2fedc564d8cf26a6db184f';
  const file=fileURLToPath(import.meta.url);
  const p=(samples,quantile)=>samples.slice().sort((x,y)=>x-y)[Math.ceil(samples.length*quantile)-1];
  for (const opps of [0,1]) {
    const rows=['A','B','B','A'].map(variant=>{
      const env={...process.env,VARIANT:variant,OPPS:String(opps),STEPS:process.env.STEPS||'1300',BASE_REF:base};
      return JSON.parse(execFileSync(process.execPath,[file],{env,encoding:'utf8'}));
    });
    assert.ok(rows.every(r=>r.check.s===rows[0].check.s&&r.check.p===rows[0].check.p), 'state or race trace changed');
    const stats={};
    for (const kind of ['wall','cpu']){
      const a=[...rows[0].samples,...rows[3].samples].map(x=>x[kind]);
      const b=[...rows[1].samples,...rows[2].samples].map(x=>x[kind]);
      const paired=b.map((x,i)=>100*(x/a[i]-1));
      stats[kind]={p50:[p(a,.5),p(b,.5)],p95:[p(a,.95),p(b,.95)],pairedP50Pct:p(paired,.5),pairedP95Pct:p(paired,.95)};
    }
    console.log(JSON.stringify({opps,sha256:rows[0].check.s,msPerTick:stats,rows}));
  }
  process.exit(0);
}

import {performance} from 'node:perf_hooks';import {createHash} from 'node:crypto';import {registerHooks} from 'node:module';
if(process.env.VARIANT==='A'){
  const source=execFileSync('git',['show',`${process.env.BASE_REF}:src/sim/physics/brush/brush-carcass-fast.mjs`],{encoding:'utf8'});
  registerHooks({load(url,ctx,next){return url.endsWith('/brush-carcass-fast.mjs')?{format:'module',source,shortCircuit:true}:next(url,ctx);}});
}
const {World}=await import('../src/sim/world.js');import {LAYOUTS} from '../src/sim/track.js';import {Race} from '../src/sim/race.js';import {AIDriver} from '../src/sim/ai.js';import {buildSpec} from '../src/sim/carspec.js';
const spec=buildSpec('F','RWD',null,'F4_NA','TOY_86');const key=process.env.COURSE||'tsukuba1000';const n=+(process.env.OPPS||0);const length=+(process.env.STEPS||2400);let w, sharedLine;
function init() {
 w=new World(spec,LAYOUTS[key],undefined,{tireMode:process.env.TIRE||'r5'});
 if(sharedLine)w.track._rl=sharedLine;
 w.events=[];
 w.car.auto=true; w.car.tc=true;w.car.abs=true;
 Object.assign(w.car.input,{throttle:0,brake:0,steer:0,clutch:0,handbrake:0});
 if(!n) {w.quickStart();sharedLine=w.track._rl;return;}
 const entrants=[{car:w.car,player:true}];
 for(let k=0;k<n;k++){const a=new AIDriver({seed:k+1,grip:.91});const o=w.addOpp(spec,a);entrants.unshift({car:o.car,o});}
 w.race=new Race(w,{entrants,seed:314,laps:2});sharedLine=w.track._rl;w.race.state='run';for(const o of w.opps){o.ai.hold=false;o.ai.graceT=4;o.ai.laneT=6;}
}
const inputs=Array.from({length},(_,i)=>({throttle:i<1200?.8:.1,brake:i<1200?0:.4,steer:.12*Math.sin(i/170)}));
const ignored=new Set(['track','spec','tr','rl','vp','K','grid','rnd','rng','world','surface']);
function serial(h,o,seen) {
 const t=typeof o;
 if(t==='number'){const a=Buffer.allocUnsafe(8);a.writeDoubleLE(o);h.update(a);return;}
 if(o===null||t==='string'||t==='boolean'||t==='undefined'){h.update(String(o)+';');return}
 if(t!=='object')return;
 if(seen.has(o))return;
 seen.add(o);
 if(ArrayBuffer.isView(o)){h.update(Buffer.from(o.buffer,o.byteOffset,o.byteLength));return;}
 for(const k of Object.keys(o)) if(!ignored.has(k)){h.update(k+':');serial(h,o[k],seen);}
}
function run(digest=false) {
 init();let p=0; const hash=digest?createHash('sha256'):null;
 
 const cpu=process.cpuUsage(),start=performance.now();
 for(let i=0;i<length;i++){
  Object.assign(w.car.input,inputs[i]);w.step();
  if(hash)serial(hash,{player:w.car,cars:w.opps,timing:w.timing,race:w.race,proj:w.proj,carHint:w.carHint},new Set());
  if(i%100===0){p+=w.s;w.events.length=0;}
 }
 const wall=(performance.now()-start)/length,cp=process.cpuUsage(cpu);
 const s=hash?(serial(hash,{player:w.car,cars:w.opps,timing:w.timing,race:w.race},new Set()),hash.digest('hex')):undefined;
 return {wall,cpu:(cp.user+cp.system)/1000/length,s,p};
}
const check=run(true);for(let i=0;i<4;i++)run();const samples=Array.from({length:8},()=>run());console.log(JSON.stringify({check,samples}));