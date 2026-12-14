// Pure reduction: consumes interval impulses (never multiply them by dt).
// No imports from any tire implementation or reference solver.
import assert from 'node:assert/strict';
import {contract,steps,sha} from './contract.mjs';

const sum=a=>a.reduce((x,y)=>x+y,0);
const norm1=a=>sum(a.map(Math.abs));
const xyz=[0,1,2];
const wheels=[0,1,2,3];
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
const near=(x,y,label)=>assert.ok(Number.isFinite(y)&&Math.abs(x-y)<1e-8,label+' totals');
export function ratio(absolute,denominator){
  const r=absolute/denominator;
  return {absolute,denominator,relative:denominator>0&&Number.isFinite(r)?r:null};
}

export function validate(log){
  const {meta,frames,totals}=log;
  assert.deepEqual(meta.contract,contract,'base, coordinates, units, wheel order or material');
  assert.match(meta.inputSha256,/^[a-f0-9]{64}$/);
  assert.ok([8,25].includes(meta.speed));
  assert.equal(frames.length,steps[meta.speed],'frame count');
  const hasJ=totals.J!==undefined;
  let t=0;
  for(const frame of frames){
    assert.equal(frame.t,t,'non-contiguous start time');
    assert.ok(Number.isFinite(frame.dt)&&frame.dt>0,'dt');
    assert.equal(frame.wheels.length,4,'wheel count');
    for(const v of frame.wheels){
      assert.ok(Number.isFinite(v.I)&&Number.isFinite(v.P)&&v.P>=-1e-10,'invalid interval');
      assert.ok(hasJ?vector(v.J):v.J===undefined,'incomplete tangential impulse series');
    }
    t+=frame.dt;
  }
  assert.ok(Math.abs(t-.8)<1e-11,'duration');
  assert.equal(totals.I.length,4);
  if(hasJ)assert.equal(totals.J.length,4);
  near(sum(frames.map(f=>sum(f.wheels.map(v=>v.P)))),totals.P,'plastic');
  for(const i of wheels){
    near(sum(frames.map(f=>f.wheels[i].I)),totals.I[i],'yaw');
    if(hasJ){
      assert.ok(vector(totals.J[i]));
      for(const j of xyz)near(sum(frames.map(f=>f.wheels[i].J[j])),totals.J[i][j],'tangent');
    }
  }
}

export function reference(bytes,hash,commit,tree){
  assert.equal(sha(bytes),hash,'reference file SHA-256');
  const r=JSON.parse(bytes);
  assert.match(commit,/^[a-f0-9]{40}$/);
  assert.match(tree,/^[a-f0-9]{40}$/);
  assert.equal(r.code.sha,commit,'reference commit');
  assert.equal(r.code.tree,tree,'reference tree');
  validate(r);
  return r;
}

function signed(a){
  return {sum:sum(a),positive:sum(a.filter(x=>x>0)),negative:sum(a.filter(x=>x<0))};
}

function peak(a,frames){
  const index=a.reduce((k,x,i)=>Math.abs(x)>Math.abs(a[k])?i:k,0);
  return {index,t:frames[index].t,dt:frames[index].dt,value:a[index]};
}

export function compare(candidate,ref,series=true){
  validate(candidate);validate(ref);
  assert.equal(candidate.meta.inputSha256,ref.meta.inputSha256,'recording SHA-256');
  assert.equal(candidate.meta.speed,ref.meta.speed,'speed');
  const a=candidate.frames,b=ref.frames;
  for(const [k,f] of a.entries()){
    assert.equal(f.t,b[k].t,'different start time at '+k);
    assert.equal(f.dt,b[k].dt,'different dt at '+k);
  }
  const tangent=candidate.totals.J!==undefined&&ref.totals.J!==undefined;
  const perWheel=wheels.map(i=>{
    const left=a.map(f=>f.wheels[i]),right=b.map(f=>f.wheels[i]);
    const A=left.map(v=>v.I),B=right.map(v=>v.I),D=A.map((x,k)=>x-B[k]);
    const P=left.map((v,k)=>v.P-right[k].P);
    const J=tangent?left.map((v,k)=>xyz.map(j=>v.J[j]-right[k].J[j])):null;
    const total=sum(A)-sum(B);
    const force=tangent?ratio(sum(J.map(j=>Math.hypot(...j))),sum(right.map(v=>Math.hypot(...v.J)))):null;
    return {
      wheel:contract.wheels[i],
      plastic:{delta:sum(P),...ratio(Math.abs(sum(P)),sum(right.map(v=>v.P)))},
      yaw:{candidate:signed(A),reference:signed(B),delta:total,...ratio(Math.abs(total),Math.abs(sum(B)))},
      trace:{...ratio(norm1(D),norm1(B)),error:signed(D),peak:peak(D,a),
        candidatePeak:peak(A,a),referencePeak:peak(B,a)},
      force,forceDelta:tangent?xyz.map(j=>sum(J.map(v=>v[j]))):null,
      ...(series?{intervals:a.map(({t,dt},k)=>({t,dt,dP:P[k],dI:D[k],dJ:tangent?J[k]:null}))}:{})
    };
  });
  const combine=key=>ratio(sum(perWheel.map(w=>w[key].absolute)),sum(perWheel.map(w=>w[key].denominator)));
  const delta=candidate.totals.P-ref.totals.P;
  return {plastic:{delta,...ratio(Math.abs(delta),ref.totals.P)},yaw:combine('yaw'),
    trace:combine('trace'),force:tangent?combine('force'):null,perWheel};
}
