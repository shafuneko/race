import assert from 'node:assert/strict';
import {implicitStep17} from './research/moving-17-implicit.mjs';
import {sub} from './research/suspension-dynamics-3d.mjs';
import {fixture,inputs,measure,check,audit,mag} from './research/implicit-fixture.mjs';

if(process.argv[3]&&process.argv[3]!=='faces')throw Error('unknown patch variant');
const faces=process.argv[3]==='faces';
const stats={runs:0};
function trajectory({speed,split=.4,dt,nx=8,ny=3,duration=.032,bank=0}){
  const f=faces?fixture(speed,nx,ny,'cascade','faces'):fixture(speed,nx,ny),{p,patches}=f;
  p.road.n=[Math.sin(bank),Math.cos(bank),0];
  let {h,y}=f,last=measure(p,y,patches,h);
  const initial=last.E,N=Math.round(duration/dt);
  assert.ok(N%2===0&&Math.abs(N*dt-duration)<1e-12);
  let geometry=0,peakGeom=0,peakUncorrected=0,energyDrift=0,peakLoad=0,iterations=0,evals=0;
  const terms={};
  for(let j=0;j<N;j++){
    const {links,torque}=inputs(speed,split,j>=N/2);
    const o=implicitStep17(p,y,patches,h,links,dt,torque);
    last=audit(stats,last,p,patches,o,dt,torque);
    for(const [k,x] of Object.entries(o.terms))terms[k]=(terms[k]??0)+x;
    geometry+=Object.values(o.geometry).reduce((s,x)=>s+x,0);
    peakGeom=Math.max(peakGeom,Math.abs(geometry));
    const raw=last.E-initial+last.loss-last.work;
    peakUncorrected=Math.max(peakUncorrected,Math.abs(raw));
    energyDrift=Math.max(energyDrift,Math.abs(raw+geometry));
    check(stats,'cumulativeJ',raw+geometry,1e-6);
    for(const b of o.tire)peakLoad=Math.max(peakLoad,mag(b.F));
    iterations=Math.max(iterations,o.iterations);evals+=o.evaluations;
    h=o.histories;y=o.state;
  }
  stats.runs++;
  const V=y.slice(18,21),w=y.slice(21,24);
  const numerical=terms.angularTime+terms.massTime+terms.suspensionTime+terms.normalTime+
    terms.carcassTemporal+terms.temporal+terms.upwind;
  const dissipation=terms.plastic+terms.carcassDamping+terms.normalDamping+terms.suspensionDamping+terms.shaftPhysical;
  check(stats,'partitionJ',last.loss-dissipation-numerical-terms.release-terms.outflow,1e-7);
  const summary={speed,dt,nx,ny,N,bank,split,V,w,iterations,evals,peakGeom,peakUncorrected,
    energyDrift,numerical,dissipation,release:terms.release,outflow:terms.outflow,geometry,faces,plastic:terms.plastic,upwind:terms.upwind,shaft:terms.shaftPhysical,peakTangent:peakLoad};
  console.log(JSON.stringify({case:'driveBrake',...summary}));
  return summary;
}
function comparison(label,series){
  const delta=series.slice(1).map((r,i)=>({
    dV:mag(sub(r.V,series[i].V)),dw:mag(sub(r.w,series[i].w)),
    dPlastic:Math.abs(r.plastic-series[i].plastic)
  }));
  console.log(JSON.stringify({case:label,delta}));
  return delta;
}

// Identical physical interval and exactly aligned switch at t=16 ms.
const mode=process.argv[2]??'time';
if(mode==='time'){
  for(const speed of [-8,8]){
    const a=[.008,.004,.002,.001,.0005,.00025].map(dt=>trajectory({speed,dt}));
    const delta=comparison('time',a);
    for(const k of ['dV','dw'])assert.ok(delta.at(-1)[k]<delta[0][k]);
    assert.ok(a.at(-1).peakGeom<a[0].peakGeom&&a.at(-1).numerical<a[0].numerical);
  }
}else if(mode==='space'){
  for(const speed of [-8,8]){
    const a=[4,8,16,32].map(nx=>trajectory({speed,dt:.001,nx,ny:nx/2}));
    comparison('space',a);
  }
}else if(mode==='joint'){
  for(const speed of [-8,8]){
    const a=[4,8,16,32].map(nx=>trajectory({speed,dt:.016/nx,nx,ny:nx/2}));
    comparison('joint',a);
  }
}else if(mode==='stress'){
  for(const speed of [-45,-.01,0,.01,45])for(const split of [0,.4,1])for(const dt of [.001,.004,.008])
    trajectory({speed,split,dt,bank:split===.4?.08:-.06,duration:.016});
}else throw Error('unknown test mode');
console.log(JSON.stringify({case:'implicitRefinement',mode,...stats}));
