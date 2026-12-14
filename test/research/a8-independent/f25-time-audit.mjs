// Independent arithmetic audit of selected F25 rear+x only, no solver imports.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
const [pack,out,executed,tree,...other]=process.argv.slice(2);
assert.ok(pack&&out&&/^[0-9a-f]{40}$/.test(executed)&&/^[0-9a-f]{40}$/.test(tree)&&!other.length);
const read=p=>readFileSync(p),hash=b=>createHash('sha256').update(b).digest('hex'), parse=p=>JSON.parse(read(p));
const data=read(join(pack,'inputs/F25.json')), input=hash(data), {rec}=JSON.parse(data);
assert.equal(input,'8e252b0567bc9c8b343681cb248cc45e9f8c29425b11649ed6708e635a3c717a');
assert.equal(rec.length,801);
const src=parse(join(pack,'SOURCES.json')), wheel=2, id='rear+x',mu=1.1;
const configs={
 time:[256,96,31.25,.01],anchor:[256,96,15.625,.01],timeFine:[256,96,7.8125,.01],
 space:[128,48,15.625,.01],spaceFine:[512,192,15.625,.01],cap:[256,96,15.625,.0025],
 t3p90625:[256,96,3.90625,.01],t1p953125:[256,96,1.953125,.01],
 s512t7p8125:[512,192,7.8125,.01],cap2p5t7p8125:[256,96,7.8125,.0025],
 replayAnchor:[256,96,15.625,.01],s512t3p90625:[512,192,3.90625,.01],
 s1024t7p8125:[1024,384,7.8125,.01],cap2p5t3p90625:[256,96,3.90625,.0025],
};
const priors=['time','anchor','timeFine','space','spaceFine','cap'], time=['time','anchor','timeFine','t3p90625','t1p953125'];
const plus=(a,b)=>a+b,norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const diff=(a,b)=>a.map((x,k)=>x-b[k]), positive=x=>Math.max(0,x),negative=x=>Math.min(0,x);
function add(values){
 let s=0,c=0;
 for(const x of values){const y=s+x;c+=Math.abs(s)>=Math.abs(x)?(s-y)+x:(x-y)+s;s=y;}
 return s+c;
}
const peak=(a,v,r,i,extra={})=>!a||v>a.v?{v,t:r.t,dt:r.dt,i,...extra}:a;
const records={},audits={},bibliography={};
for(const [axis,settings] of Object.entries(configs)){
 const old=priors.includes(axis),p=old?join(pack,'prior',axis+'.json'):join(out,axis+'.json');
 const proof=join(out,'receipts',axis+'.done');
 if(!old&&(!existsSync(p)||!existsSync(proof)))continue;
 const b=read(p),sha=hash(b),r=JSON.parse(b);
 let origin;
 if(old){
  const q=src.runs.find(x=>x.path==='prior/'+axis+'.json');
  assert.equal(q.sha256,sha);assert.deepEqual([r.sha,r.tree],[src.execution.sha,src.execution.tree]);origin=q.source;
 }else{
  const q=Object.fromEntries(read(proof).toString().trim().split('\n').map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
  assert.equal(q.exit,'0');assert.equal(q.sha256,sha);
  assert.equal(r.schema,'r5-a8-f25-time-v1');assert.deepEqual([r.sha,r.tree],[executed,tree]);origin='new';
 }
 assert.deepEqual([r.name,r.wheel,r.id,r.inputSha256,r.axis],['F25',wheel,id,input,axis]);
 assert.deepEqual([r.nx,r.ny,r.us,r.tol],settings);assert.equal(r.rows.length,801);
 assert.ok(r.capacity.boundN<=r.tol&&r.capacity.maxUnderRatio<=1&&r.capacity.leaves===r.stats.updates&&r.stats.excessN<1e-7);
 const maxima={},o={continuousOver:0,discreteOver:0,zeroLoad:0};
 let formerE=0;
 for(const [i,a] of r.rows.entries()){
  const q=rec[i], {g,u,N}=q.wheels[wheel],{fwd:f,lat:l}=g,n=cross(f,l),v=g.J.map(s=>dot(s,q.mid)),omega=g.angularJ.map(s=>dot(s,q.mid));
  assert.equal(a.t,q.t);assert.equal(a.dt,q.dt);assert.equal(a.Ndt,N*q.dt);
  assert.ok(a.J.length===3&&[...a.J,a.I,a.P,a.W,a.E,a.normal,a.absResidual].every(Number.isFinite));
  assert.ok(a.P>=0&&a.E>=0&&a.normal>=0&&a.absResidual>=0);
  if(N===0){assert.equal(norm(a.J)+Math.abs(a.I)+a.P+Math.abs(a.W)+a.E,0);o.zeroLoad++;}
  const sx=-dot(v,f)-u[0],sy=-dot(v,l)-u[1],O=dot(omega,n);
  const X=sx*dot(f,a.J),Y=sy*dot(l,a.J),M=O*a.I;
  const Werr=Math.abs(a.W-(X+Y-M)),Jnorm=norm(a.J),Jnormal=Math.abs(dot(a.J,n));
  assert.ok(Werr<=5e-8+1e-10*(Math.abs(X)+Math.abs(Y)+Math.abs(M)+Math.abs(a.W)));
  assert.ok(Jnormal<=Math.max(1e-8,1e-12*Jnorm));
  const ledger=a.W-a.P-(a.E-formerE);formerE=a.E;assert.equal(ledger,a.residual);
  const continuous=Jnorm-mu*a.Ndt,discrete=Jnorm-mu*a.normal,allowance=(2/3)*r.tol*a.areaDt;
  assert.ok(discrete-allowance<=5e-8);
  o.continuousOver+=Number(continuous>0);o.discreteOver+=Number(discrete>0);
  for(const [k,z] of Object.entries({work:Werr,normal:Jnormal,ledger:Math.abs(ledger),
   unaccounted:Math.abs(ledger)-a.absResidual,continuous,discrete,discreteBeyondEnvelope:discrete-allowance})){
   maxima[k]=peak(maxima[k],z,q,i,k==='ledger'?{signed:ledger}:{});
  }
 }
 assert.ok(maxima.unaccounted.v<5e-8);
 const agg={};
 for(const k of ['I','W','P','absResidual']){
  const a=r.rows.map(x=>x[k]), plain=a.reduce(plus,0), compensated=add(a), n=a.length*Number.EPSILON/2;
  assert.equal(plain,r.stats[k]);agg[k]={compensated,plain,difference:compensated-plain,
   roundingOutputSumBound:(n/(1-n))*add(a.map(Math.abs))};
 }
 let step=null;
 if(!old){
  assert.equal(r.timing.length,801);
  const sum=k=>r.timing.reduce((z,q)=>z+q[k],0);
  const stats=k=>{
   const d=r.timing.map(x=>x[k]),H=add(d.map(x=>x.areaH)),H2=add(d.map(x=>x.areaH2));
   return {count:d.reduce((z,x)=>z+x.count,0),minH:Math.min(...d.filter(x=>x.count).map(x=>x.minH)),
    maxH:Math.max(...d.map(x=>x.maxH)),areaH:H,areaH2:H2,effectiveH:H2/H};
  };
  const p=stats('parent'),l=stats('leaf');
  assert.equal(l.count,r.stats.updates);assert.equal(sum('splits'),r.capacity.splits);assert.equal(p.count+sum('splits'),l.count);
  for(const [i,x] of r.timing.entries()){
   assert.equal(x.parent.count+x.splits,x.leaf.count);assert.equal(x.leaf.count,r.rows[i].updates);
   assert.ok(Math.abs(x.leaf.areaH-r.rows[i].areaDt)<5e-10);
  }
  step={parent:p,leaf:l,entryCuts:sum('entryCuts'),exitCuts:sum('exitCuts'),splitParents:sum('splitParents'),splits:sum('splits')};
 }
 audits[axis]={...o,maxima,agg,step};
 bibliography[axis]={origin,sha,sourceSha:r.sha,sourceTree:r.tree,settings,rows:r.rows.length,cap:r.capacity,
  runtime:r.runtime,counts:{materialUpdates:r.stats.updates,born:r.stats.born,left:r.stats.left,
    actualFlux:r.stats.injected,expectedFlux:r.stats.expected,exitE:r.stats.exitE,slabs:r.stats.slabs,maxStep:r.stats.maxStep}};
 records[axis]=r;
}
assert.ok(priors.every(k=>records[k]));
let regression=null;
if(records.replayAnchor){
 assert.deepEqual(records.replayAnchor.rows,records.anchor.rows);
 assert.deepEqual(records.replayAnchor.stats,records.anchor.stats);
 assert.deepEqual(records.replayAnchor.capacity,records.anchor.capacity);
 regression={exact:true,rows:801,compared:'all previous output numeric fields, stats and capacity certificate'};
}
const wins=[['whole',0,.8],['coast',0,.4],['brake',.4,.8],['brakeFirst50ms',.4,.45],['lateBrake',.6,.8],
 ...Array.from({length:16},(_,i)=>['bin'+String(i).padStart(2,'0'),i/20,(i+1)/20])];
const snap=x=>{const e=Math.round(x*20)/20;return Math.abs(x-e)<=5e-12?e:x;};
function frac(r,a,b){
 const t=snap(r.t),e=snap(r.t+r.dt);
 if(e===t)return t>=a&&(t<b||t===.8&&b===.8)?1:0;
 return Math.max(0,Math.min(b,e)-Math.max(a,t))/(e-t);
}
const weights=Object.fromEntries(wins.map(([k,a,b])=>[k,rec.map(q=>frac(q,a,b))]));
for(let i=0;i<801;i++)assert.ok(Math.abs(add(wins.slice(5).map(([k])=>weights[k][i]))-1)<1e-12);
const bases=Object.entries(records);
const aggregate=(rows,weights)=>{
 const I=weights.map((w,i)=>w*rows[i].I);
 return {I:add(I),Ipositive:add(I.map(positive)),Inegative:add(I.map(negative)),Iabs:add(I.map(Math.abs)),
  P:add(weights.map((w,i)=>w*rows[i].P)),J:[0,1,2].map(k=>add(weights.map((w,i)=>w*rows[i].J[k])))};
};
const totals=Object.fromEntries(wins.map(([k])=>[k,Object.fromEntries(bases.map(([a,r])=>[a,aggregate(r.rows,weights[k])]))]));
const straddles=Object.fromEntries(wins.map(([k])=>[k,weights[k].flatMap((f,i)=>f>0&&f<1?[
 {i,t:rec[i].t,dt:rec[i].dt,fraction:f,maxAbsAcrossSettings:Math.max(...bases.map(([,r])=>Math.abs(r.rows[i].I)))}]:[])]));
const pairs=[...time.slice(1).map((x,i)=>[time[i],x]),['space','anchor'],['anchor','spaceFine'],
 ['timeFine','s512t7p8125'],['t3p90625','s512t3p90625'],['s512t7p8125','s1024t7p8125'],
 ['anchor','cap'],['timeFine','cap2p5t7p8125'],['t3p90625','cap2p5t3p90625'],
 ['spaceFine','s512t7p8125'],['s512t7p8125','s512t3p90625'],['cap','cap2p5t7p8125'],['cap2p5t7p8125','cap2p5t3p90625']];
function comparePair(a,b,weights){
 const x=records[a].rows,y=records[b].rows, di=[],dp=[],dj=[];
 let maxMeanMomentDelta;
 for(const [i,w] of weights.entries()){
  if(!w)continue;
  const q=y[i],I=q.I-x[i].I;
  maxMeanMomentDelta=peak(maxMeanMomentDelta,Math.abs(I)/q.dt,q,i,{signed:I/q.dt,rangeFraction:w});
  di.push(w*I);dp.push(w*(q.P-x[i].P));dj.push(diff(q.J,x[i].J).map(z=>z*w));
 }
 return {control:a,refined:b,deltaI:add(di),positiveDeltaI:add(di.map(positive)),negativeDeltaI:add(di.map(negative)),
  L1DeltaI:add(di.map(Math.abs)),maxMeanMomentDelta,deltaP:add(dp),L1DeltaP:add(dp.map(Math.abs)),
  deltaJ:[0,1,2].map(i=>add(dj.map(z=>z[i]))),L1DeltaJ:add(dj.map(norm))};
}
const comparisons=Object.fromEntries(wins.map(([k])=>[k,Object.fromEntries(
 pairs.filter(([a,b])=>records[a]&&records[b]).map(([a,b])=>[a+'->'+b,comparePair(a,b,weights[k])]))]));
const mixed=(q,x,y)=>q[x]&&q[y]?{coarse:x,fine:y,deltaI:q[y].deltaI-q[x].deltaI}:null;
const interactions=Object.fromEntries(wins.map(([k])=>{
 const q=comparisons[k];
 return [k,{
  spaceTime15to7:mixed(q,'anchor->spaceFine','timeFine->s512t7p8125'),
  capTime15to7:mixed(q,'anchor->cap','timeFine->cap2p5t7p8125'),
  spaceTime7to3:mixed(q,'timeFine->s512t7p8125','t3p90625->s512t3p90625'),
  capTime7to3:mixed(q,'timeFine->cap2p5t7p8125','t3p90625->cap2p5t3p90625'),
 }];
}));
const trend=Object.fromEntries(wins.map(([k])=>{
 const c=comparisons[k], d=time.slice(1).map((x,i)=>c[time[i]+'->'+x]?.deltaI??null);
 return [k,{sequence:time,us:time.map(k=>configs[k][2]),deltaI:d,
  order:d.slice(1).map((x,i)=>x&&d[i]?Math.log2(Math.abs(d[i]/x)):null),
  sameSign:d.slice(1).map((x,i)=>x===null||d[i]===null?null:x*d[i]>0)}];
}));
const range=x=>[Math.min(...x),Math.max(...x)];
const observedAll=range(bases.map(([a])=>totals.whole[a].I)),observedTime=range(time.filter(k=>records[k]).map(k=>totals.whole[k].I));
const roundingOutputSum=Math.max(...Object.values(audits).map(x=>x.agg.I.roundingOutputSumBound));
// Broad physical bound, never a numerical accuracy claim. Pressure has
// integral S²=36/25 and E_S(x²+y²)=(A²+B²)/5 on the normalized patch.
let loadSq=0;
for(const r of rec){
 const {N,g}=r.wheels[wheel];if(!N)continue;
 const a=g.d0>0?0:g.d0/(g.d0-g.d1),b=g.d1>0?1:g.d0/(g.d0-g.d1);
 const L=g.d0>0?g.N0:0,R=g.d1>0?g.N1:0,m=N/(b-a),w=L+R?Math.min(.5,m/(L+R)):.5,H=(m-.5*w*(L+R))/(1-w);
 loadSq+=r.dt*(b-a)*(w*(L*L+L*H+H*H+H*H+H*R+R*R)/3+(1-2*w)*H*H);
}
const loadInt=add(rec.map(r=>r.dt*r.wheels[wheel].N)),leverRMS=Math.sqrt((.075**2+.095**2)/5);
const G=mu*leverRMS*loadInt+0.5*Math.abs(1/1.2e6-1/1e6)*mu**2*(36/25)*loadSq;
const full=comparisons.whole,itr=interactions.whole,tr=trend.whole;
const swing=k=>Math.abs(full[k]?.deltaI??0), interaction=k=>Math.abs(itr[k]?.deltaI??0);
let conditional=null,extraTriggers={};
if(tr.deltaI.every(Number.isFinite)&&full['timeFine->s512t7p8125']&&full['timeFine->cap2p5t7p8125']){
 const tOK=tr.sameSign.slice(-2).every(Boolean)&&tr.order.slice(-2).every(p=>p>=.65&&p<=1.35);
 const last=tr.deltaI.at(-1),fine=totals.whole.t1p953125.I;
 const B={time:tOK ? .65/(1-.65)*Math.abs(last):null,
  space:2*Math.max(...['space->anchor','anchor->spaceFine','timeFine->s512t7p8125',
                       't3p90625->s512t3p90625','s512t7p8125->s1024t7p8125'].map(swing)),
  capacity:2*Math.max(...['anchor->cap','timeFine->cap2p5t7p8125','t3p90625->cap2p5t3p90625'].map(swing)),
  resolvedSpaceTime:2*Math.max(interaction('spaceTime15to7'),interaction('spaceTime7to3')),
  resolvedCapTime:2*Math.max(interaction('capTime15to7'),interaction('capTime7to3')),
  outputSumRounding:roundingOutputSum};
 const radius=tOK?add(Object.values(B)):null;
 conditional={fine,oneTermLinearExtrapolation:tOK?fine+last:null,B,radius,
  interval:radius===null?null:[fine-radius,fine+radius],
  timeCondition:'last two orders in [0.65,1.35], same signs, assumed unseen contraction <=0.65',
  otherConditions:'2x observed maxima for space, cap and measured mixed axes; no certification',
  unbounded:['space–cap and higher interactions','arithmetic inside ray updates','unobserved asymptotic changes'],
  status:'conditional scale excluding unbounded terms; rigorous numerical error interval undetermined'};
 const f=(axis,inter)=>({axisMagnitude:swing(axis),absMixed:interaction(inter),
  thresholdTime:Math.abs(last),trigger:swing(axis)>Math.abs(last)||interaction(inter)>.5*swing(axis)});
 extraTriggers={space:f('timeFine->s512t7p8125','spaceTime15to7'),capacity:f('timeFine->cap2p5t7p8125','capTime15to7')};
}
console.log(JSON.stringify({schema:'r5-a8-f25-time-audit-v1',input,ID:id,wheel,
 bibliography,audits,regression,windows:wins,straddles,totals,comparisons,interactions,trend,extraTriggers,
 observedAll,observedTime,roundingOutputSum,conditional,analyticGrossModelBound:{interval:[-G,G],loadInt,loadSq,leverRMS,
 purpose:'continuum physical capacity bound only, not numerical accuracy'}},null,2));
