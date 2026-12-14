// One-way replay only. All quadrature points exist from t=0; no new states,
// switching weights, vehicle solver, or independent reference in this path.
import assert from 'node:assert/strict';
import {dot,cross} from '../suspension-jacobian.mjs';
import {materialTrial} from '../brush-material.mjs';
import {historyEnergy} from '../moving-history-patch.mjs';
import {initial} from './rules.mjs';
import {sha,contract} from './contract.mjs';

function row(p,h,{g,N,u},mid,dt,peers){
  const b=materialTrial(p,h,g,mid,N,dt,peers)(u);
  const I=dot(cross(g.fwd,g.lat),b.moment)*dt,J=b.F.map(x=>x*dt);
  const gap=p.mu*N*dt-b.capacityImpulse;
  const excess=Math.max(b.maxCap,Math.hypot(...b.F)-p.mu*N);
  const wrench=b.work+dt*(dot(b.Q,mid)+u[0]*dot(b.F,g.fwd)+u[1]*dot(b.F,g.lat));
  // Check storage via the independent history reducer as well as the trial.
  const before=historyEnergy(p,h),after=historyEnergy(p,b.history);
  assert.ok(Math.abs(b.energy-after)<1e-9&&Math.abs(after-before+b.plastic-b.work)<1e-9);
  assert.ok(gap>=-1e-9&&(!p.resolution.alignExits||gap<1e-9)&&excess<1e-8);
  assert.ok(b.plastic>=-1e-10&&b.pressureReturn>=-1e-10);
  assert.ok(Math.abs(b.balance)<1e-9&&Math.abs(wrench)<1e-9);
  const next={...b.history,q:h.q.map((x,j)=>x+dt*u[j])};
  return {next,values:{P:b.plastic,I,J,work:b.work,E0:before,E1:after,
    pressureReturn:b.pressureReturn,spinWork:b.spinWork,balance:b.balance,wrench,
    capacity:b.capacityImpulse,gap,excess,segments:b.count,exits:b.exits}};
}

export {row as grid3MaterialAdvance}; // Same numerical update, also used by resumable Phase 3.

export function replay({rec,meta,check},variants){
  const trials=variants.map(v=>{
    const {h,patches}=initial(meta.speed,v);
    const p=patches[0],m=contract.material;
    for(const key of ['length','width','kx','ky','mu','weakening','ratio','pressure'])assert.equal(p[key],m[key]);
    assert.equal(p.carcass.offset,m.offset);
    const settings={...v,pointsSha256:sha(JSON.stringify([h[0].X,h[0].Y]))};
    return {h,patches,log:{meta,settings,settingsSha256:sha(JSON.stringify(settings)),frames:[],
      totals:{P:0,I:[0,0,0,0],J:Array.from({length:4},()=>[0,0,0]),segments:0,exits:0}}};
  });
  for(const {t,dt,mid,wheels} of rec){
    for(const {log} of trials)log.frames.push({t,dt,wheels:[]});
    for(const [i,wheel] of wheels.entries()){
      // Snapshot *before* advancing either trial. The base solver copies
      // peer coordinates for exit times; neither state nor pressure is pooled.
      const prior=trials.map(a=>a.h[i]);
      let count;
      for(const [k,{h,patches,log}] of trials.entries()){
        const peers=log.settings.peer?prior.filter((_,j)=>j!==k):undefined;
        assert.equal(!!peers,prior.length>1);
        const {next,values:v}=row(patches[i],prior[k],wheel,mid,dt,peers);
        h[i]=next;
        count??=v.segments;
        assert.equal(v.segments,count,'union clock');
        log.frames.at(-1).wheels.push(v);
        const a=log.totals;
        a.P+=v.P;a.I[i]+=v.I;
        for(let j=0;j<3;j++)a.J[i][j]+=v.J[j];
        a.segments+=v.segments;a.exits+=v.exits;
      }
    }
  }
  check();
  return trials.map(a=>a.log);
}
