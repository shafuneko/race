// Same units for step differences, mixed differences and comparison norms.
// None of the upsampled runs is a reference. No dt multiplication here.
import assert from 'node:assert/strict';
import {matrix,transmission} from './grid3-protocol.mjs';
const sum=x=>x.reduce((s,y)=>s+y,0);
const l1=x=>sum(x.map(Math.abs));
const h=x=>Math.hypot(...x);
const totals=x=>[0,1,2].map(j=>sum(x.map(r=>r[j])));
const parts=x=>({net:sum(x),positive:sum(x.filter(v=>v>0)),negative:sum(x.filter(v=>v<0)),L1:l1(x)});
const ratio=(a,b)=>({absolute:a,denominator:b,fraction:b>0?a/b:null,percent:b>0?100*a/b:null});
const maxAt=(v,frames)=>{const k=v.reduce((j,x,i)=>Math.abs(x)>Math.abs(v[j])?i:j,0);return {index:k,t:frames[k].t,dt:frames[k].dt,signed:v[k],absolute:Math.abs(v[k])};};
export function metrics(current,anchor=null,series=false){
  const w=transmission.wheelOrder;
  const rows=current,pre=rows.map(q=>q.t<.4);
  let iP=0,rP=0;
  const wheels=w.map((id,j)=>{
    const q=rows.map(x=>x.wheels[j]), z=anchor?.map(x=>x.wheels[j]);
    const dI=q.map(x=>x.I),dP=q.map(x=>x.P),dJ=q.map(x=>x.J);
    const I=parts(dI),P=parts(dP),J=totals(dJ),jTrace=sum(dJ.map(h));
    const rI=z?parts(z.map(x=>x.I)):null, rJ=z?totals(z.map(x=>x.J)):null;
    const rawI=z?parts(q.map((x,k)=>x.I+z[k].I)):null,rawJ=z?totals(q.map((x,k)=>x.J.map((d,l)=>d+z[k].J[l]))):null;
    const refJTrace=z?sum(z.map(x=>h(x.J))):null,refP=z?sum(z.map(x=>x.P)):null,refPTrace=z?l1(z.map(x=>x.P)):null;
    const average=dI.map((x,k)=>x/rows[k].dt), jAvg=dJ.map((x,k)=>h(x)/rows[k].dt);
    const peak=maxAt(jAvg,rows);
    iP+=P.net;rP+=refP??0;
    const subsection=on=>{
      const taken=q.filter((_,k)=>pre[k]===on);
      return {P:parts(taken.map(x=>x.P)),I:parts(taken.map(x=>x.I)),J:totals(taken.map(x=>x.J)),Jtrace:sum(taken.map(x=>h(x.J)))};
    };
    return {id,P:{...P,peak:maxAt(dP,rows),ratio:z?ratio(Math.abs(P.net),Math.abs(refP)):null,
        traceRatio:z?ratio(P.L1,refPTrace):null,reference:refP,candidate:z?refP+P.net:null},
      I:{...I,reference:rI,candidate:rawI,smallNet:z?Math.abs(rI.net)<=matrix.smallNetFraction*rI.L1:null,
        ratio:rI?ratio(Math.abs(I.net),Math.abs(rI.net)):null,traceRatio:rI?ratio(I.L1,rI.L1):null,
        peakImpulse:maxAt(dI,rows),peakAverageMoment:maxAt(average,rows)},
      J:{vector:J,parts:[0,1,2].map(i=>parts(dJ.map(v=>v[i]))),norm:h(J),trace:jTrace,
        candidate:rawJ,reference:rJ,referenceTrace:refJTrace,smallNet:z?h(rJ)<=matrix.smallNetFraction*refJTrace:null,
        ratio:z?ratio(h(J),h(rJ)):null,traceRatio:z?ratio(jTrace,refJTrace):null,
        peakAverageForce:{...peak,vector:dJ[peak.index].map(v=>v/peak.dt)}},
      preBrake:subsection(true),braking:subsection(false),
      ...(series?{series:rows.map(({t,dt},i)=>({t,dt,dP:dP[i],dI:dI[i],dJ:dJ[i],
        dAverageMoment:average[i],dAverageForce:dJ[i].map(v=>v/dt)}))}:{})};
  });
  const Iabs=sum(wheels.map(x=>Math.abs(x.I.net))), Itrace=sum(wheels.map(x=>x.I.L1));
  const Jnorm=sum(wheels.map(x=>x.J.norm)), Jtrace=sum(wheels.map(x=>x.J.trace));
  const Ptrace=sum(wheels.map(x=>x.P.L1));
  const a={P:iP,absP:Math.abs(iP),Ptrace,Iabs,Itrace,Jnorm,Jtrace};
  return {aggregate:a,
    ratios:anchor?{P:ratio(Math.abs(iP),Math.abs(rP)),Ptrace:ratio(Ptrace,sum(wheels.map(x=>x.P.traceRatio.denominator))),
      I:ratio(Iabs,sum(wheels.map(x=>x.I.ratio.denominator))),Itrace:ratio(Itrace,sum(wheels.map(x=>x.I.traceRatio.denominator))),
      J:ratio(Jnorm,sum(wheels.map(x=>x.J.ratio.denominator))),Jtrace:ratio(Jtrace,sum(wheels.map(x=>x.J.traceRatio.denominator)))}:null,
    wheels};
}
export function difference(x,y,withSeries=false){
  assert.equal(x.inputSha256,y.inputSha256,'matched input');
  return metrics(linear([[1,x],[-1,y]]),y.rows,withSeries);
}
export function linear(terms){
  const base=terms[0][1], n=base.rows.length;
  for(const [w,x] of terms){
    assert.ok(Number.isFinite(w));assert.equal(x.inputSha256,base.inputSha256);assert.equal(x.rows.length,n);
  }
  return base.rows.map(({t,dt,wheels},k)=>{
    for(const [,x] of terms){assert.equal(x.rows[k].t,t);assert.equal(x.rows[k].dt,dt);}
    return {t,dt,wheels:wheels.map(({id},j)=>{
      const a=terms.map(([v,r])=>[v,r.rows[k].wheels[j]]);
      for(const [,w] of a)assert.equal(w.id,id);
      return {id,P:sum(a.map(([w,v])=>w*v.P)),I:sum(a.map(([w,v])=>w*v.I)),J:[0,1,2].map(l=>sum(a.map(([w,v])=>w*v.J[l])))};
    })};
  });
}
function quot(a,b,floor){
  if(Math.min(Math.abs(a),Math.abs(b))<=floor)return {order:null,why:'small difference denominator or numerator'};
  if(a*b<0)return {order:null,why:'opposite signed successive increments'};
  const p=Math.log2(Math.abs(a/b));
  return {order:p,why:p<=0?'non-decreasing increment; not convergence':'observed increment ratio only'};
}
export const normScalars=r=>({absP:r.aggregate.absP,Ptrace:r.aggregate.Ptrace,I:r.aggregate.Iabs,Itrace:r.aggregate.Itrace,
  J:r.aggregate.Jnorm,Jtrace:r.aggregate.Jtrace,
  ...Object.assign({},...r.wheels.map(w=>({
    ['P:'+w.id]:Math.abs(w.P.net),['I:'+w.id]:Math.abs(w.I.net),['Itrace:'+w.id]:w.I.L1,['Ipeak:'+w.id]:w.I.peakAverageMoment.absolute,
    ['J:'+w.id]:w.J.norm,['Jtrace:'+w.id]:w.J.trace,['Jpeak:'+w.id]:w.J.peakAverageForce.absolute,
  })) )});
const floor=k=>k.includes('P')?matrix.floors.P:k.startsWith('I')?matrix.floors.I:matrix.floors.J;
const factor=(x,y,k)=>{
  const f=floor(k);
  if(Math.min(x,y)<=f)return {value:null,status:'small denominator or numerator'};
  if(y>matrix.directionalDominanceFactor*x)return {value:y/x,status:'width larger'};
  if(x>matrix.directionalDominanceFactor*y)return {value:y/x,status:'length larger'};
  return {value:y/x,status:'mixed or comparable'};
};
export function directions(runs,includeSeries=true){
  const take=n=>{assert.ok(runs[n],n+' required');return runs[n];};
  const diff=(a,b)=>difference(take(a),take(b),includeSeries);
  const rects=matrix.rects.map(({name,g:[a,b,c,d]})=>{
    const dx0=diff(b,a),dy0=diff(c,a),dx1=diff(d,c),dy1=diff(d,b),joint=diff(d,a);
    const mix=metrics(linear([[1,take(d)],[-1,take(b)],[-1,take(c)],[1,take(a)]]),null,includeSeries);
    const x=normScalars(dx0),y=normScalars(dy0);
    return {name,nodes:[a,b,c,d],dx0,dy0,dx1,dy1,joint,mix,
      dominance:Object.fromEntries(Object.keys(x).map(k=>[k,factor(x[k],y[k],k)]))};
  });
  const [coarse,middle,fine]=matrix.diagonal, first=diff(middle,coarse),second=diff(fine,middle);
  const d1=normScalars(first),d2=normScalars(second);
  const orders={
    norm:Object.fromEntries(Object.keys(d1).map(k=>[k,quot(d1[k],d2[k],floor(k))])),
    signedP:quot(first.aggregate.P,second.aggregate.P,matrix.floors.P),
    signedWheels:first.wheels.map((w,j)=>{const v=second.wheels[j];return {id:w.id,
      P:quot(w.P.net,v.P.net,matrix.floors.P),I:quot(w.I.net,v.I.net,matrix.floors.I),
      J:w.J.vector.map((x,i)=>quot(x,v.J.vector[i],matrix.floors.J))};}),
  };
  const sensitivity={};
  for(const parent of matrix.diagnosticBases){
    const target=parent==='grid-12x16'?diff('grid-12x32',parent):diff(parent,'grid-24x16'), ref=normScalars(target);
    for(const suffix of ['half','phase','quarter','opposite-phase']){
      const v=runs[parent+'-'+suffix];if(!v)continue;
      const d=diff(parent+'-'+suffix,parent), a=normScalars(d);
      const flags=Object.keys(a).filter(k=>ref[k]>floor(k)&&a[k]/ref[k]>=matrix.diagnosticInfluenceFraction);
      sensitivity[parent+'-'+suffix]={parent,comparison:d,referenceDirectionalNorms:ref,flags};
    }
  }
  return {kind:'frozen paired-change diagnostics, not errors to a reference',rects,diagonal:{first,second,orders},
    exceptions:matrix.exceptions.map(([a,b])=>({a,b,comparison:diff(a,b)})),sensitivity};
}
