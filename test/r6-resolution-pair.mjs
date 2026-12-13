// Report the numerical sensitivity of two recorded trajectories.
// A failing comparison must return nonzero even if both ledgers closed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const args=process.argv.slice(2);
assert.equal(args.length,2,'supply coarse and fine JSON files');
const [a,b]=args.map(path=>JSON.parse(readFileSync(path,'utf8')));
for(const key of ['speed','T','sw','fixed','scheme','load','bank','split']){
  assert.equal(a.cfg[key],b.cfg[key],key);
}
assert.equal(a.law,b.law);
assert.equal(a.cfg.offset??'nominal',b.cfg.offset??'nominal','carcass offset');
assert.equal(a.cfg.massFactor??1,b.cfg.massFactor??1,'sprung mass');
for(const o of [a,b]){
  assert.ok(o.plastic>0&&Math.abs(o.elapsed-o.cfg.T)<1e-12&&o.stats.steps>0);
  assert.ok(o.wheels.length===4&&o.velocity.length===3);
  assert.ok([...o.velocity,...o.wheels,o.plastic].every(Number.isFinite));
}
const varied=['nx','ny','phase','layout','dt','seconds','travel','angle','accuracy','probes','floatClock','alignExits']
  .filter(k=>JSON.stringify(a.cfg[k])!==JSON.stringify(b.cfg[k]));
assert.ok(varied.length>0,'identical resolution settings');
const sign=x=>Math.abs(x)<1e-9?0:Math.sign(x);
const change=(x,y)=>y===0?(x===0?0:null):Math.abs((x-y)/y);
const plastic=change(a.plastic,b.plastic);
const dv=a.velocity.map((v,i)=>v-b.velocity[i]);
const speed=Math.hypot(...b.velocity);
const velocity=speed?Math.hypot(...dv)/speed:(Math.hypot(...dv)===0?0:null);
const components=a.velocity.map((v,i)=>change(v,b.velocity[i]));
const wheels=a.wheels.map((x,i)=>({coarse:x,fine:b.wheels[i],same:sign(x)===sign(b.wheels[i])}));
const checks={plastic:plastic<.005,velocity:velocity!==null&&velocity<.02,lateral:components[0]!==null&&components[0]<.02,
  spin:wheels.every(w=>w.same)};
if(a.cfg.fixed&&a.wheelHistory&&b.wheelHistory){
  const types=w=>[w.stopped>0,w.reverse>0];
  checks.events=a.wheelHistory.every((w,i)=>types(w).every((v,j)=>v===types(b.wheelHistory[i])[j]));
}
console.log(JSON.stringify({varied,plastic,velocity,components,dv,wheels,checks}));
if(!Object.values(checks).every(Boolean))process.exitCode=1;
