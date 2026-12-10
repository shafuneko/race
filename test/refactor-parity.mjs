// Compare against the original unmodified project: node test/refactor-parity.mjs /path/to/original/real-racing
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
if (!process.argv[2]) throw new Error('Pass the original project root');
const load = async (root) => {
  const [w,s,i,t] = await Promise.all(['src/sim/world.js','src/sim/carspec.js','src/game/input.js','src/sim/track.js'].map(f=>import(new URL(f,root))));
  t.setOffTrack('real'); return {...w,...s,...i};
};
const [base,next]=await Promise.all([load(pathToFileURL(resolve(process.argv[2])+'/')),load(new URL('../',import.meta.url))]);
function state(c,ctl,w) {
  const {surface,spec,axles,driveAxles,...rest}=c;
  const noW=({w,...o})=>o;
  return {...rest,axles:axles.map(noW),driveAxles:driveAxles.map(noW),ctl:{f:ctl.f,raw:ctl.raw,betaS:ctl.betaS,device:ctl.device},world:{t:w.t,s:w.s,d:w.d}};
}
// Exact Object.is comparison, including NaN, -0, undefined and private control history.
function equal(a,b) {
  if(Object.is(a,b))return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  const keys=Object.keys(a); if(keys.length!==Object.keys(b).length)return false;
  return keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}
const layout={id:'parity',name:'parity',jp:'parity',theme:'highway',walls:'tight',wallGap:30,curbs:false,run:'paved',version:1,segments:[['S',300],['A',45,-180],['S',300],['A',45,-180]],elevation:[[0,0],[100,0]],bank:[[0,0],[100,0]],halfWidth:[[0,22],[100,22]],startS:10,spawnS:20,quickS:20,quickV:30,sectors:[300,600],gravel:[],paved:[]};
function make(m,id,device,mode,drive){
  const w=new m.World(m.buildSpec('F',drive,null,'I6_NA',id),layout),c=w.car,ctl=new m.Controls();
  c.auto=true;c.abs=mode!=='raw';c.tc=mode!=='raw';c.driftAssist=mode==='drift';
  ctl.device=device;ctl.settings={steerAssist:mode!=='raw',assistLevel:'std'};w.quickStart();return {w,c,ctl};
}
let total=0;
for(const [id,drive] of [['TOY_86','RWD'],['NIS_S15','RWD'],['MCL_720S','RWD'],['KAZE_GT','RWD'],['KAZE_GT','AWD'],['KAZE_GT','FWD']])for(const device of ['keyboard','gamepad','touch'])for(const mode of ['raw','grip','drift']){
  const a=make(base,id,device,mode,drive),b=make(next,id,device,mode,drive),hash=createHash('sha256');
  for(let n=0;n<6000;n++){
    const steer=n<1200?0:n<2200?-0.8:n<3200?0.6:n<4300?0:n<5000?-0.6:0;
    const throttle=n<1200?1:n<1800?0:n<4300?0.6:0,brake=n>=1200&&n<1800?0.4:n>=5000?0.9:0;
    for(const {w,c,ctl} of [a,b]){Object.assign(ctl.raw,{steer,throttle,brake,handbrake:n>=4400&&n<4500?1:0,clutch:0});ctl.apply(c,0.001);w.step();}
    const x=state(a.c,a.ctl,a.w),y=state(b.c,b.ctl,b.w);
    assert.ok(equal(x,y),`${id}/${drive}/${device}/${mode} step ${n}`);
    if(n%100===0)hash.update(JSON.stringify(x));total++;
  }
  console.log(`${id}/${drive}/${device}/${mode}: 6000 steps identical ${hash.digest('hex').slice(0,16)}`);
}
console.log(`PASS: ${total} steps, exact state equality (Object.is, no tolerance).`);
