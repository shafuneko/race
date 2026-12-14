import assert from 'node:assert/strict';
import {initial,jobs} from './rules.mjs';
import {contract,sha,steps} from './contract.mjs';
import {compare,reference} from './compare.mjs';

function manufactured(values){
  const speed=8,dt=.8/steps[speed],I=[0,0,0,0],J=I.map(()=>[0,0,0]);
  let t=0,P=0;
  const frames=Array.from({length:steps[speed]},(_,k)=>{
    const wheels=I.map((_,i)=>{
      const [p,x,f]=values[k]?.[i]??[0,0,0];
      P+=p;I[i]+=x;J[i][0]+=f;
      return {P:p,I:x,J:[f,0,0]};
    });
    const frame={t,dt,wheels};
    t+=dt;
    return frame;
  });
  return {meta:{contract,inputSha256:'a'.repeat(64),speed},
    code:{sha:'1'.repeat(40),tree:'2'.repeat(40)},frames,totals:{P,I,J}};
}

export function checks(){
  const variants=Object.values(jobs()).flat();
  const ids=new Set(),kink={};
  for(const v of variants){
    assert.ok(!ids.has(v.id));ids.add(v.id);
    const {patches,h}=initial(8,v),y=h[0].Y.map(z=>2*z/patches[0].width);
    assert.equal(y.length,v.points);
    assert.notEqual(h[0].x,h[1].x);
    // Non-smooth witness, not a material law. This pressure-weighted hinge
    // has exact mean 1/8 under uniform y in [-1,1].
    if(['transverse-16x12','equal4-16x12'].includes(v.id)){
      kink[v.id]=y.reduce((sum,u)=>sum+Math.max(0,u)*(1-u*u),0)/y.length-1/8;
    }
    const degree={grid:1,transverse:3,interlaced:3,stretch:3,equal4:5,discrepancy:1}[v.layout];
    for(let i=0;i<=degree;i++){
      const moment=y.reduce((a,b)=>a+b**i,0)/y.length;
      assert.ok(Math.abs(moment-(i%2?0:1/(i+1)))<1e-13,v.id+' y^'+i);
    }
  }
  assert.ok(Math.abs(kink['transverse-16x12'])<1e-13&&kink['equal4-16x12']<0);
  const r=manufactured([[[2,1,1],[1,-2,-1]],[[1,-1,-1]]]);
  const a=manufactured([[[3,3,4],[1,-3,-1]],[[1,-3,-1]]]);
  const same=compare(r,r),shift=compare(a,r);
  for(const k of ['plastic','yaw','trace','force'])assert.equal(same[k].absolute,0);
  assert.equal(shift.plastic.relative,.25);
  assert.equal(shift.yaw.relative,.5);
  assert.equal(shift.trace.relative,1.25);
  assert.equal(shift.force.relative,1);
  assert.equal(shift.perWheel[0].yaw.relative,null);
  assert.equal(shift.perWheel[0].trace.error.negative,-2);
  assert.equal(shift.perWheel[0].trace.error.positive,2);
  assert.equal(shift.perWheel[0].intervals[0].dI,2);
  const cancel=compare(manufactured([[[1,2,0],[1,-2,0]]]),manufactured([[[1,1,0],[1,-1,0]]]));
  assert.equal(cancel.yaw.absolute,2);
  assert.equal(cancel.force.relative,null);
  const tiny=compare(manufactured([[[1,1,0]]]),manufactured([[[1,1e-15,0]]]));
  assert.equal(tiny.yaw.denominator,1e-15);
  assert.equal(tiny.yaw.absolute,1-1e-15);
  assert.ok(tiny.yaw.relative>1e14);
  const zero=compare(a,manufactured([]));
  assert.equal(zero.yaw.relative,null);
  assert.equal(zero.plastic.relative,null);
  const missing=structuredClone(r);
  delete missing.totals.J;
  for(const f of missing.frames)for(const w of f.wheels)delete w.J;
  assert.equal(compare(a,missing).force,null);
  const bad=[
    x=>x.meta.inputSha256='b'.repeat(64),x=>x.meta.contract.base.sha='0'.repeat(40),
    x=>x.meta.contract.base.tree='0'.repeat(40),x=>x.meta.contract.units.I='N m',
    x=>x.meta.contract.wheels.reverse(),x=>x.meta.contract.material.offset='shear',
    x=>x.meta.contract.material.weakening='lagged',x=>x.meta.contract.material.mu=1,
    x=>x.meta.contract.coordinates.I='body yaw',x=>x.frames[0].t=.001,
    x=>x.frames[0].dt+=.000001,x=>x.frames.pop(),x=>x.totals.P+=1,
    x=>x.totals.I[2]+=1,x=>x.totals.I[2]=null,x=>x.totals.J[2][1]+=1,x=>x.frames[5].wheels[0].I=NaN,
    x=>delete x.frames[0].wheels[0].J
  ];
  for(const mutate of bad){
    const x=structuredClone(r);
    mutate(x);assert.throws(()=>compare(a,x));
  }
  // Even if both clocks are contiguous and end at .8, boundaries must match.
  const x=structuredClone(r);
  x.frames[0].dt/=2;x.frames[1].t/=2;x.frames[1].dt*=1.5;
  assert.throws(()=>compare(a,x),/different dt/);
  const bytes=Buffer.from(JSON.stringify(r)),hash=sha(bytes),{sha:commit,tree}=r.code;
  assert.deepEqual(reference(bytes,hash,commit,tree),r);
  assert.throws(()=>reference(bytes,'0'.repeat(64),commit,tree),/SHA-256/);
  assert.throws(()=>reference(bytes,hash,tree,tree),/commit/);
  assert.throws(()=>reference(bytes,hash,commit,commit),/tree/);
  return {variants:ids.size,kink,rejected:bad.length+4,checks:'moments, self, known bias, cancellation, small/zero denominators, missing J, incompatible references'};
}
