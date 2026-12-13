// Offline only. Read immutable per-wheel outputs and, optionally, external
// frozen-road JSONs. This file never executes the developer model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHistory } from './history.mjs';

const [inputs, directory, external] = process.argv.slice(2);
const sum = a => a.reduce((s,x)=>s+x,0);
const norm = a => sum(a.map(Math.abs));
const peak = a => a.reduce((j,x,i)=>Math.abs(x)>Math.abs(a[j]) ? i : j,0);
const wheels = [0,1,2,3];
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const check = (x,y,eps=1e-8) => assert.ok(Math.abs(x-y)<=eps,x+' != '+y);
const grids = {
  space: [[64,31.25],[128,31.25],[256,31.25],[512,31.25]],
  time: [[128,125],[128,62.5],[128,31.25],[128,15.625]],
  time256: [[256,31.25],[256,15.625]],
  joint: [[64,125],[128,62.5],[256,31.25]],
};
const key = pair => pair.join('_');

function load({name,sha256,rec}, [nx,us]) {
  const items=wheels.map(wheel=>{
    const q=read(join(directory,[name,nx,us,wheel].join('_')+'.json'));
    assert.equal(q.name,name); assert.equal(q.sha256,sha256);
    assert.equal(q.wheel,wheel); assert.equal(q.nx,nx); assert.equal(q.ny,nx*3/8);
    assert.equal(q.us,us); assert.equal(q.rows.length,rec.length);
    const s=q.stats;
    for(const [i,row] of q.rows.entries()) {
      const r=rec[i];
      assert.equal(row.t,r.t); assert.equal(row.dt,r.dt);
      check(row.Ndt,r.wheels[wheel].N*r.dt,1e-12);
      assert.ok(row.P>=0 && row.E>=0 && Object.values(row).every(Number.isFinite));
      check(row.M*row.dt,row.I,1e-12);
    }
    for (const k of ['W','P','I','absResidual','updates','normal'])
      check(sum(q.rows.map(row=>row[k])),s[k]);
    check(s.E,q.rows.at(-1).E);
    check(s.residual,s.W-s.E-s.P);
    check(sum(q.rows.map(row=>row.residual)),s.residual);
    check(s.targetNormal,s.analyticNormal); check(s.targetNormal,s.stepNormal);
    assert.ok(s.maxStep<=us/1e6+1e-15 && s.maxLoadIntegralError<1e-10 &&
      s.excessN<1e-7 && s.exitE===0 && s.P>0);
    return q;
  });
  const stats=items.map(q=>q.stats);
  const get=k=>stats.map(s=>s[k]);
  const totals={};
  for(const k of ['P','W','E','residual','absResidual','exitE','targetNormal',
    'analyticNormal','stepNormal','normal','absNormalError','slabs','updates','born','left'])
    totals[k]=sum(get(k));
  for(const k of ['excessN','maxShapeMeanError','maxLoadIntegralError','maxAreaMeanError',
    'maxStep','peakMoment']) totals[k]=Math.max(...get(k));
  return {
    nx,ny:nx*3/8,us,accepted:rec.length,...totals,I:get('I'),Pwheel:get('P'),slabsWheel:get('slabs'),
    capacityGap:1.1*(totals.targetNormal-totals.normal),
    series:items.map(q=>q.rows.map(r=>r.I)),
    plastics:items.map(q=>q.rows.map(r=>r.P)),
  };
}

function developer({name,sha256,rec}, [nx,us]) {
  const d=read(join(external,name+'_'+nx+'.json'));
  assert.equal(d.hash,sha256); assert.equal(d.frames,rec.length);
  assert.equal(d.speed,Number(name.slice(1))); assert.equal(d.nx,nx);
  assert.equal(d.ny,nx*3/8); assert.equal(d.h,us/1e6);
  for (const w of wheels) {
    assert.equal(d.series[w].length,d.frames);
    check(sum(d.series[w]),d.M[w]);
  }
  return {nx,ny:d.ny,us,accepted:d.frames,P:d.P,I:d.M,Pwheel:d.rows.map(q=>q.P),
    W:sum(d.rows.map(q=>q.W)),E:sum(d.rows.map(q=>q.E)),residual:d.defect,capacityGap:d.capacityGap,
    excessN:d.stats.cap,slabs:d.visits,left:d.stats.exits,series:d.series};
}

function compare(a,b,rec) {
  const metric=w=>{
    const delta=a.series[w].map((q,i)=>q-b.series[w][i]);
    const rate=delta.map((q,i)=>q/rec[i].dt);
    const j=peak(rate), m=peak(delta);
    const dI=a.I[w]-b.I[w];
    check(dI,sum(delta));
    const dP=a.Pwheel[w]-b.Pwheel[w];
    const item={dI,absI:Math.abs(dI),dP,absP:Math.abs(dP),
      timeL1:norm(delta),timeDenom:norm(b.series[w]),
      peakI:{index:m,t:rec[m].t,dt:rec[m].dt,delta:delta[m]},
      peakM:{index:j,t:rec[j].t,dt:rec[j].dt,delta:rate[j]}};
    if (a.plastics && b.plastics) {
      const dp=a.plastics[w].map((v,i)=>v-b.plastics[w][i]);
      const power=dp.map((q,i)=>q/rec[i].dt), k=peak(power);
      item.plasticL1=norm(dp);
      item.peakPower={index:k,t:rec[k].t,dt:rec[k].dt,delta:power[k]};
    }
    return item;
  };
  const wheel=wheels.map(metric);
  const total=k=>sum(wheel.map(q=>q[k]));
  const deltaP=Math.abs(a.P-b.P), deltaI=total('absI'), timeL1=total('timeL1');
  const p=deltaP/b.P, i=deltaI/norm(b.I), trace=timeL1/total('timeDenom');
  assert.ok([p,i,trace].every(Number.isFinite));
  return {deltaP,deltaI,timeL1,p,i,trace,belowTarget:p<.001&&i<.001,
    peakMomentDifference:Math.max(...wheel.map(q=>Math.abs(q.peakM.delta))),wheel};
}

function report(h) {
  const runs={}, changes={};
  for (const [axis,pairs] of Object.entries(grids)) {
    changes[axis]=[];
    for (const [j,pair] of pairs.entries()) {
      const tag=key(pair);
      runs[tag]??=load(h,pair);
      if (j) {
        const from=key(pairs[j-1]);
        changes[axis].push({from,to:tag,...compare(runs[from],runs[tag],h.rec)});
      }
    }
  }
  const cross={};
  if (external) for (const pair of [[64,125],[256,31.25]]) {
    const tag=key(pair), d=developer(h,pair);
    const {series,...summary}=d;
    cross[tag]={developer:summary,...compare(d,runs[tag],h.rec)};
  }
  for(const r of Object.values(runs)) {delete r.series; delete r.plastics;}
  const finestPass=Object.values(changes).every(axis=>axis.at(-1).belowTarget);
  return {hash:h.sha256,runs,changes,cross,finestPass};
}
const F8=report(readHistory(inputs,'F8')), F25=report(readHistory(inputs,'F25'));
console.log(JSON.stringify({fractionsNotPercent:true,F8,F25},null,2));
// Nonconvergence is a result, not a crash or a reason to discard the log.
