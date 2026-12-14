// Independent re-aggregation in EXCHANGE coordinates. Never evaluates 02 data.
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cross,dot,inputs,magnitude,readPijHistory,sha256,wheelOrder } from './pij-input.mjs';
import { settings,shardPath,label } from './pij.mjs';
const pin='00e232c39c224c620a86c0f2b3e895bcc4f41215';
const pinnedTree='520405fb15657a9fbb19e63ba0645ccc1d0d8020';
const v0=()=>[0,0,0], diff=(a,b)=>a.map((v,i)=>v-b[i]), plus=(a,b)=>a.map((v,i)=>v+b[i]);
const maxBy=(p,q)=>!p||q.value>p.value?q:p;
const rel=(a,b)=>b>0?a/b:null;
const ssum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const get=(p)=>JSON.parse(readFileSync(p,'utf8'));
function getShard(out,act,axis,wheel) {
  const file=shardPath(out,axis,act.name,wheel);
  if (!existsSync(file)) return null;
  const g=settings[axis], d=get(file);
  assert.deepEqual([d.nx,d.ny,d.us,d.tol],[g.nx,g.ny,g.us,g.tol]);
  assert.equal(d.setting,label(g));
  assert.equal(d.inputSha256,act.sha256);assert.equal(d.name,act.name);assert.equal(d.axis,axis);
  assert.equal(d.wheel,wheel);assert.equal(d.id,wheelOrder[wheel]);
  assert.equal(d.rows.length,act.rec.length);
  for(const [k,r] of d.rows.entries()) {
    assert.equal(r.t,act.rec[k].t); assert.equal(r.dt,act.rec[k].dt);
    assert.ok(r.P>=0&&r.E>=0&&[r.I,r.P,r.W,r.E,...r.J].every(Number.isFinite)&&r.J.length===3);
  }
  return d;
}
function regression(pack,out,name,wheel) {
  assert.ok(name==='F8'||name==='F25');
  const input=readPijHistory(join(pack,'inputs'),name);
  const d=get(join(pack,'regression-'+name+'.json'));
  assert.deepEqual([d.name,d.sha,d.tree,d.inputSha256,d.nx,d.ny,d.us,d.tol],
    [name,pin,pinnedTree,inputs[name].hash,256,96,15.625,.01]);
  assert.equal(d.refs.length,4);
  const config=d.refs[wheel], shard=getShard(out,input,'anchor',wheel);
  if (!shard) return null;
  assert.equal(config.wheel,wheel);
  assert.match(config.sha256,/^[0-9a-f]{64}$/);
  assert.equal(shard.rows.length,config.rows.length);
  const peaks={}, sums={P:0,I:0}, deltas={P:0,I:0}, unequal={P:0,I:0};
  for (let k=0;k<shard.rows.length;k++) {
    const a=shard.rows[k], b=config.rows[k];
    assert.equal(a.t,b.t);assert.equal(a.dt,b.dt);
    for (const q of ['P','I']) {
      const d=a[q]-b[q], value=Math.abs(d);
      deltas[q]+=d;sums[q]+=value;unequal[q]+=Number(!Object.is(a[q],b[q]));
      peaks[q]=maxBy(peaks[q],{value,delta:d,reference:b[q],recomputed:a[q],i:k,t:a.t,dt:a.dt});
    }
  }
  return {name,id:config.wheel,source:config.source,priorSha:d.sha,newSha:shard.sha,
    sums,deltas,unequal,peaks,match:unequal.P===0&&unequal.I===0};
}

function compare(a,b,act,wheel) {
  assert.deepEqual([a.sha,a.tree],[b.sha,b.tree]);
  const Ja=v0(),Jb=v0(), traceJxyz=v0(), traceJxyzScale=v0(), maxAbsNormal={a:0,b:0};
  let traceJ=0,Jscale=0, largest, angular, angles=0, signedBinFlips=v0(), oldExcess=0,newExcess=0;
  const meaningfulSignFlips=v0(), componentPeak=[null,null,null];
  const proj={forwardDelta:0,lateralDelta:0,forwardIntegral:{control:0,reference:0},
    lateralIntegral:{control:0,reference:0}};
  const cancellation={positive:v0(),negative:v0()};
  const scalars={P:{a:0,b:0,abs:0,scale:0},I:{a:0,b:0,abs:0,scale:0}};
  for(let i=0;i<b.rows.length;i++){
    const p=a.rows[i],q=b.rows[i],g=act.rec[i].wheels[wheel].g;
    const d=diff(p.J,q.J), l=magnitude(d), norm=magnitude(q.J), n=cross(g.fwd,g.lat);
    const normP=magnitude(p.J), Pa=Math.abs(dot(n,p.J)),Pb=Math.abs(dot(n,q.J));
    maxAbsNormal.a=Math.max(maxAbsNormal.a,Pa); maxAbsNormal.b=Math.max(maxAbsNormal.b,Pb);
    oldExcess=Math.max(oldExcess,normP-1.1*p.Ndt); newExcess=Math.max(newExcess,norm-1.1*q.Ndt);
    const where={i,t:q.t,dt:q.dt};
    largest=maxBy(largest,{value:l/q.dt,...where,deltaJ:d,anchorJ:q.J,controlJ:p.J});
    if(Math.min(norm,normP)/q.dt>=10){
      angular=maxBy(angular,{value:Math.atan2(magnitude(cross(p.J,q.J)),dot(p.J,q.J))*180/Math.PI,
        ...where,deltaAverageForce:l/q.dt,anchorAverage:magnitude(q.J)/q.dt,controlAverage:magnitude(p.J)/q.dt});
      angles++;
    }
    traceJ+=l;Jscale+=norm;
    for(let j=0;j<3;j++) {
      Ja[j]+=p.J[j];Jb[j]+=q.J[j];traceJxyz[j]+=Math.abs(d[j]);traceJxyzScale[j]+=Math.abs(q.J[j]);
      signedBinFlips[j]+=Number(p.J[j]*q.J[j]<0);
      meaningfulSignFlips[j]+=Number(p.J[j]*q.J[j]<0&&Math.min(Math.abs(p.J[j]),Math.abs(q.J[j]))/q.dt>=10);
      if(q.J[j]>0) cancellation.positive[j]+=q.J[j];
      else cancellation.negative[j]+=q.J[j];
      componentPeak[j]=maxBy(componentPeak[j],{value:Math.abs(d[j])/q.dt,delta:d[j],...where});
    }
    proj.forwardDelta+=Math.abs(dot(d,g.fwd));proj.lateralDelta+=Math.abs(dot(d,g.lat));
    proj.forwardIntegral.control+=dot(p.J,g.fwd);proj.forwardIntegral.reference+=dot(q.J,g.fwd);
    proj.lateralIntegral.control+=dot(p.J,g.lat);proj.lateralIntegral.reference+=dot(q.J,g.lat);
    for(const k of ['I','P']) {
      const s=scalars[k],v=p[k]-q[k];
      s.a+=p[k];s.b+=q[k];s.abs+=Math.abs(v);s.scale+=Math.abs(q[k]);
      s.peak=maxBy(s.peak,{value:Math.abs(v)/q.dt,delta:v,...where});
    }
  }
  for(const s of Object.values(scalars)) {
    s.delta=s.a-s.b; s.relativeNet=rel(Math.abs(s.delta),Math.abs(s.b));
    s.relativeTrace=rel(s.abs,s.scale);
  }
  const deltaJ=diff(Ja,Jb),deltaNorm=magnitude(deltaJ);
  return {id:b.id,comparison:{control:a.setting,reference:b.setting},
    referenceTotals:{J:Jb,P:scalars.P.b,I:scalars.I.b},controlTotals:{J:Ja,P:scalars.P.a,I:scalars.I.a},
    deltaJ,deltaNorm,traceJ,traceJxyz,traceJxyzScale,traceJscale:Jscale,traceJrel:rel(traceJ,Jscale),
    netJrel:rel(deltaNorm,magnitude(Jb)),componentNetSignChanges:Ja.map((x,j)=>x*Jb[j]<0),
    signedBinFlips,meaningfulSignFlips,componentPeak,cancellation,
    maxForceDifference:largest,maxAngleDegrees:angular??null,angleWitnesses:angles,
    proj,scalars,maxAbsNormal,continuousMaxPositiveGap:{control:oldExcess,anchor:newExcess}};
}
function total(w) {
  const Jdiff=ssum(w,x=>x.deltaNorm), Jnet=ssum(w,x=>magnitude(x.referenceTotals.J));
  const Jtrace=ssum(w,x=>x.traceJ), Jmass=ssum(w,x=>x.traceJscale);
  const summary={Jdiff,Jnet,Jtrace,Jmass,JnetRatio:rel(Jdiff,Jnet),JtraceRatio:rel(Jtrace,Jmass)};
  for(const k of ['P','I']){
    const diff=ssum(w,x=>Math.abs(x.scalars[k].delta)), net=ssum(w,x=>Math.abs(x.scalars[k].b));
    const trace=ssum(w,x=>x.scalars[k].abs),scale=ssum(w,x=>x.scalars[k].scale);
    summary[k]={diff,net,trace,scale,netRatio:rel(diff,net),traceRatio:rel(trace,scale)};
  }
  return summary;
}
const [mode,pack,out,...args]=process.argv.slice(2);
assert.ok(pack&&out);
if(mode==='regression') {
  const [name,w]=args;
  assert.ok(['F8','F25'].includes(name));
  const list=w===undefined?[0,1,2,3]:[Number(w)];
  const rows=list.map(w=>regression(pack,out,name,w));
  console.log(JSON.stringify(rows,null,2));
  assert.ok(rows.every(x=>x?.match));
} else {
  assert.equal(mode,'summary');
  const speeds=args.length?args:['F8','F25','F16'];
  const report={};
  for(const name of speeds) {
    const act=readPijHistory(join(pack,'inputs'),name);
    const anchor=wheelOrder.map((_,i)=>getShard(out,act,'anchor',i));
    const current={anchors:anchor.map((a,i)=>{
      if(!a)return null;
      const x={sha:a.sha,tree:a.tree,resultSha256:sha256(readFileSync(shardPath(out,'anchor',name,i))),id:a.id,
        P:a.stats.P,I:a.stats.I,J:a.totals.J,budget:a.totals,peak:a.peak,W:a.stats.W,E:a.stats.E,
        absResidual:a.stats.absResidual,capacity:a.capacity};
      return x;
    }),controls:{}};
    for(const key of Object.keys(settings).filter(k=>k!=='anchor')){
      const rows=[];
      const unavailable=[];
      for(let w=0;w<4;w++) {
        const called=getShard(out,act,key,w);
        // A supplemental fine point is compared with its actual adjacent
        // coarser level, not the old first/coarsest elasticity sample.
        const a=key.endsWith('Fine')?(key==='capFine'?getShard(out,act,'cap',w):anchor[w]):called;
        const b=key.endsWith('Fine')?called:anchor[w];
        if(a&&b) rows.push(compare(a,b,act,w));
        else unavailable.push(wheelOrder[w]);
      }
      // No pooled score for incomplete wheel sets.
      current.controls[key]={rows,unavailable,aggregate:unavailable.length?null:total(rows)};
    }
    report[name]=current;
  }
  console.log(JSON.stringify(report,null,2));
}
