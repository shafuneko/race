// One-way diagnostic. Hold the entire accepted support, load, slip
// and carcass rate history fixed while changing the tire quadrature.
// A replay wrench is never returned to the vehicle.
import assert from 'node:assert/strict';
import {fixture,inputs} from './research/implicit-fixture.mjs';
import {gradientInterval17} from './research/moving-17-gradient.mjs';
import {uprightGeometry} from './research/moving-17-upright.mjs';
import {patchRows,advancePatch,freshHistory} from './research/moving-history-patch.mjs';
import {materialTrial} from './research/brush-material.mjs';

const speed=Number(process.argv[2]??8),frames=Number(process.argv[3]??800);
const grids=(process.argv[4]??'8,16').split(',').map(Number);
const common=process.argv[5]==='common';
assert.ok(common||process.argv[5]===undefined);
assert.ok(grids[0]===8&&grids.length>1&&grids.every(n=>Number.isSafeInteger(n/8)&&n>0));
assert.ok(Number.isSafeInteger(frames/2)&&frames>0);
const make=nx=>fixture(speed,nx,nx*3/8,'none','parabolic',{transport:'material',ratio:1,
  resolution:{scheme:'tread',load:'continuous',seconds:.000125,travel:.08,angle:.1,alignExits:true}});
const {p,patches,y:initial,h:seed}=make(8);
const tests=grids.map(nx=>{
  const b=make(nx).patches[0];
  return {nx,b,labels:patches.map(()=>freshHistory(b)),plastic:0,visits:0,maxForce:0,maxMoment:0,
    forceIntegral:0,momentIntegral:0,maxBalance:0};
});
let y=initial,h=seed,prev=uprightGeometry(p,initial).wheels,live=0,steps=0,rejected=0;
for(let j=0;j<frames;j++){
  const {torque,links}=inputs(speed,.4,j>=frames/2);
  const result=gradientInterval17(p,y,patches,h,links,.001,torque);
  rejected+=result.rejected;
  for(const o of result.steps){
    const end=uprightGeometry(p,o.state).wheels;
    for(const [i,w] of o.wheels.entries()){
      const g=patchRows(patches[i],w,p.road.n),t=o.tire[i];
      g.N0=prev[i].contact.N;g.N1=end[i].contact.N;
      live+=t.plastic;
      // Snapshot the full set before advancing any history. Use the
      // first replay grid as reference when its clock changes as well.
      const positions=tests.map(a=>a.labels[i]);
      let base;
      for(const a of tests){
        const q=common?materialTrial(a.b,a.labels[i],g,o.mid,w.contact.N,o.dt,
          positions.filter(z=>z!==a.labels[i]))(t.history.u):
          advancePatch(a.b,a.labels[i],g,o.mid,w.contact.N,o.dt,t.history.u);
        a.labels[i]=q.history;
        base??=q;
        if(common)assert.equal(q.count,base.count);
        if(a.nx===8&&!common){
          assert.deepEqual(q.F,t.F);
          assert.deepEqual(q.moment,t.moment);
          assert.equal(q.plastic,t.plastic);
        }
        const df=Math.hypot(...q.F.map((x,k)=>x-base.F[k]));
        const dm=Math.hypot(...q.moment.map((x,k)=>x-base.moment[k]));
        a.plastic+=q.plastic;
        a.visits+=q.count;
        a.maxForce=Math.max(a.maxForce,df);
        a.maxMoment=Math.max(a.maxMoment,dm);
        a.forceIntegral+=df*o.dt;
        a.momentIntegral+=dm*o.dt;
        a.maxBalance=Math.max(a.maxBalance,Math.abs(q.balance));
        assert.ok(q.plastic>=-1e-10&&q.maxCap<1e-8&&a.maxBalance<1e-9);
      }
    }
    y=o.state;h=o.histories;prev=end;steps++;
  }
}
if(!common)assert.equal(tests[0].plastic,live);
console.log(JSON.stringify({speed,frames,steps,rejected,live,common,results:tests.map(({b,labels,...q})=>q)}));
