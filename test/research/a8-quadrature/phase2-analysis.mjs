// Reusable reduction of verified P/I data. No solver calls or dt weighting.
import assert from 'node:assert/strict';
import {contract} from './contract.mjs';
import {ratio} from './compare.mjs';

const sum=a=>a.reduce((s,v)=>s+v,0);
const absSum=a=>sum(a.map(Math.abs));
const split=a=>({net:sum(a),positive:sum(a.filter(x=>x>0)),negative:sum(a.filter(x=>x<0)),L1:absSum(a)});
const normalize=(a,b)=>{const r=ratio(a,b);return {...r,percent:r.relative===null?null:100*r.relative};};
function peak(v,frames){
  const index=v.reduce((i,x,j)=>Math.abs(x)>Math.abs(v[i])?j:i,0), {t,dt}=frames[index];
  return {index,t,dt,signed:v[index],absolute:Math.abs(v[index])};
}
export function wheelComparison(l,r,clock,w,series=false){
  assert.equal(l.length,r.length);
  assert.equal(l.length,clock.length);
  const li=l.map(v=>v.I),ri=r.map(v=>v.I),di=li.map((v,i)=>v-ri[i]),dp=l.map((v,i)=>v.P-r[i].P);
  const c=split(li), ref=split(ri),dd=split(di), p=sum(l.map(x=>x.P)),q=sum(r.map(x=>x.P));
  const average=di.map((d,i)=>d/clock[i].dt);
  return {wheel:contract.wheels[w],I:{candidate:c,reference:ref,delta:c.net-ref.net,
    smallNet:Math.abs(ref.net)<=.1*ref.L1,...normalize(Math.abs(c.net-ref.net),Math.abs(ref.net))},
    plastic:{candidate:p,reference:q,delta:p-q,...normalize(Math.abs(p-q),q),
      trace:split(dp),peak:peak(dp,clock)},
    trace:{...normalize(dd.L1,ref.L1),signed:dd,peakImpulse:peak(di,clock),peakAverageMoment:peak(average,clock),
      preBrakeL1:absSum(di.filter((_,i)=>clock[i].t<.4)),brakeL1:absSum(di.filter((_,i)=>clock[i].t>=.4))},
    J:null,...(series?{intervals:clock.map(({t,dt},i)=>({t,dt,dI:di[i],dP:dp[i],dAverageMoment:average[i],dJ:null}))}:{})};
}
export function score(l,r,series=false){
  assert.deepEqual([l.meta.speed,l.meta.inputSha256],[r.meta.speed,r.meta.inputSha256],'different input');
  const a=l.frames,b=r.frames;assert.equal(a.length,b.length);
  a.forEach((f,i)=>{
    assert.equal(f.t,b[i].t,'clock start');assert.equal(f.dt,b[i].dt,'clock width');
    assert.equal(f.wheels.length,4);assert.equal(b[i].wheels.length,4);
  });
  const perWheel=contract.wheels.map((_,w)=>wheelComparison(a.map(x=>x.wheels[w]),b.map(x=>x.wheels[w]),a,w,series));
  const comb=k=>normalize(sum(perWheel.map(x=>x[k].absolute)),sum(perWheel.map(x=>x[k].denominator)));
  const d=l.totals.P-r.totals.P;
  return {plastic:{delta:d,...normalize(Math.abs(d),r.totals.P)},yaw:comb('I'),trace:comb('trace'),perWheel,J:null};
}
export function wheelScalars(q){
  return {['P:'+q.wheel]:q.plastic.absolute,['I:'+q.wheel]:q.I.absolute,['trace:'+q.wheel]:q.trace.absolute,
    ['peakI:'+q.wheel]:q.trace.peakImpulse.absolute,['peakM:'+q.wheel]:q.trace.peakAverageMoment.absolute};
}
export function scalars(q){
  return {P:q.plastic.absolute,I:q.yaw.absolute,trace:q.trace.absolute,
    peakI:Math.max(...q.perWheel.map(w=>w.trace.peakImpulse.absolute)),
    peakM:Math.max(...q.perWheel.map(w=>w.trace.peakAverageMoment.absolute)),
    ...Object.assign({},...q.perWheel.map(wheelScalars))};
}
const eps=1e-12;
export function decision(delta,observedShifts){
  const a=delta.anchor,vals=Object.values(delta),radius=Math.max(...Object.values(observedShifts)),twice=2*radius;
  const label=vals.every(x=>Math.abs(x)<=eps)?'equal':a>twice+eps&&Math.min(...vals)>eps?'improved':
    a<-twice-eps&&Math.max(...vals)<-eps?'worsened':'undetermined';
  const reversal=Math.min(...vals)<-eps&&Math.max(...vals)>eps;
  return {delta,observedShifts,radius,twice,label,reversal};
}
export const standard=x=>x.phase===0&&x.alignExits&&!x.peer&&x.seconds===.000125;
const guards=contract.wheels.flatMap(w=>['I:'+w,'trace:'+w]);
const panels=['P','I','trace'];
const names=['F8','F25'];
export function rankings(data,all){
  const tables={}, pairs=[], outcomes=[],reversals=[];
  function compare(name,candidate,control){
    const d=data[name],a=d.candidates[candidate],b=d.candidates[control];
    return Object.fromEntries(Object.keys(a.norms.anchor).map(key=>{
      const q=Object.fromEntries(['anchor','space','time'].map(axis=>[axis,b.norms[axis][key]-a.norms[axis][key]]));
      const widths=Object.fromEntries(['space','time'].map(axis=>[axis,d.shiftNorms[axis][key]]));
      // Targeted cap values, if any, inform exactly one wheel's norm.
      // They never form a new full-wheel aggregate or replace another wheel.
      if(Object.hasOwn(d.targetedShiftNorms,key)){
        q.capWheel=b.targetedNorms[key]-a.targetedNorms[key];widths.capWheel=d.targetedShiftNorms[key];
      }
      return [key,decision(q,widths)];
    }));
  }
  for(const count of [96,192,384]){
    const cases=all.filter(x=>x.points===count&&standard(x)),keys=cases.map(x=>x.id).sort();
    const grids=cases.filter(x=>x.layout==='grid').map(x=>x.id).sort();
    tables[count]={keys,grids};
    for(const n of names)for(let j=0;j<keys.length;j++)for(const b of keys.slice(j+1)){
      for(const [key,q] of Object.entries(compare(n,keys[j],b)))if(q.reversal)reversals.push({n,count,key,a:keys[j],b,...q});
    }
    for(const a of keys){
      const q=[];
      for(const b of grids)if(a!==b){
        const evidence=Object.fromEntries(names.map(n=>[n,compare(n,a,b)]));
        const aggregateWins=names.every(n=>panels.every(k=>evidence[n][k].label==='improved'));
        const harms=names.flatMap(n=>guards.filter(k=>evidence[n][k].label==='worsened').map(k=>n+'/'+k));
        const blockers=names.flatMap(n=>[...panels,...guards].flatMap(metric=>{
          const v=evidence[n][metric];
          if(v.label!=='worsened')return [];
          const minimumReferenceNormToErase=-v.delta.anchor/2; // triangle inequality, not an accuracy estimate
          return [{name:n,control:b,metric,minimumReferenceNormToErase,radius:v.radius,
            separation:v.radius>0?minimumReferenceNormToErase/v.radius:null}];
        }));
        const p={count,candidate:a,control:b,aggregateWins,harms,blockers,evidence};
        pairs.push(p);q.push(p);
      }
      const impediments=q.flatMap(v=>v.blockers).sort((a,b)=>(b.separation??Infinity)-(a.separation??Infinity));
      outcomes.push({count,candidate:a,clearsAggregateMetrics:q.length>0&&q.every(v=>v.aggregateWins),
        qualifiedWithinMeasuredAxes:q.length>0&&q.every(v=>v.aggregateWins)&&impediments.length===0,
        observedBlocker:impediments[0]??null,disposition:!q.length?'control only':
          impediments.length?'observed counterexample; do not recommend':
            'unresolved; not an all-axis recommendation',
        sameCountTests:q.length,fullAnchorCapacityUncertainty:false});
    }
  }
  return {tables,pairs,outcomes,reversals,
    awaitingFullValidation:outcomes.filter(v=>v.qualifiedWithinMeasuredAxes).map(v=>v.candidate),
    scope:'Observed comparison only; no complete all-wheel anchor capacity radius. Other candidates not certified.'};
}
