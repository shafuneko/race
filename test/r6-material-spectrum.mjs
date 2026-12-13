// Distinguish a terminal traction sample from a time average. Probe a
// prescribed local slip only. No filtering is applied to a vehicle state.
import assert from 'node:assert/strict';
import {brushPatch} from './research/moving-history-patch.mjs';
import {memorySegment} from './research/brush-memory.mjs';

const out=o=>console.log(JSON.stringify(o));
const p=brushPatch({transport:'material',weakening:'cascade',pressure:'parabolic'});
const B=1.1*2.25*1300*9.81/4,s=p.v0/Math.sqrt(3);
const D=z=>B*(p.ratio+(1-p.ratio)*z);
const target=v=>1/(1+(v/p.v0)**2);

// Independent continuous sliding reference. Along this axial trajectory
// f=D(z), so the two-state ODE is explicit as long as vp stays positive.
function reference(n){
  const h=1/n,a=2/p.tau;
  let minSpeed=Infinity,lo=Infinity,hi=-Infinity,sum=0;
  function rate(w,z){
    const dz=a*(w-z),vp=s-B*(1-p.ratio)*dz/p.ky;
    minSpeed=Math.min(minSpeed,vp);
    return [a*(target(vp)-w),dz];
  }
  let w=1,z=1;
  for(let j=0;j<n;j++){
    const [a1,b1]=rate(w,z);
    const [a2,b2]=rate(w+h*a1/2,z+h*b1/2);
    const [a3,b3]=rate(w+h*a2/2,z+h*b2/2);
    const [a4,b4]=rate(w+h*a3,z+h*b3);
    const old=D(z);
    w+=h*(a1+2*a2+2*a3+a4)/6;
    z+=h*(b1+2*b2+2*b3+b4)/6;
    if(j>=.6*n){
      lo=Math.min(lo,D(z));hi=Math.max(hi,D(z));
      sum+=(old+D(z))*h/2;
    }
  }
  assert.ok(minSpeed>0);
  return {n,minSpeed,amplitude:(hi-lo)/2,mean:sum/.4};
}
function sample(b,n,T,start,slip){
  let q={y:b,w:1,z:1},lo=Infinity,hi=-Infinity,sum=0;
  const h=T/n;
  for(let j=0;j<n;j++){
    q=memorySegment(p,0,q.y,q.z,q.w,0,slip((j+.5)*h),b,h);
    if(j>=start){
      lo=Math.min(lo,q.y);hi=Math.max(hi,q.y);
      sum+=q.iy;
    }
  }
  return {amplitude:(hi-lo)/2,mean:sum/((n-start)*h),end:q.y};
}
const r=reference(500000),rr=reference(1000000);
out({r,rr});
assert.ok(Math.abs(r.mean-rr.mean)<1e-4&&Math.abs(r.amplitude-rr.amplitude)<1e-4);
for(const n of [500,1000,2000,4000,8000,16000,32000,64000,128000,256000]){
  const o=sample(B,n,1,3*n/5,()=>s);
  const error=o.amplitude/rr.amplitude-1;
  out({n,...o,error});
  if(n===500)assert.ok(error<-.5);
  if(n>=64000)assert.ok(Math.abs(error)<.01&&Math.abs(o.mean/rr.mean-1)<.01);
}

for(const Hz of [1000,4000,16000,64000]){
  const samples=[40,160];
  if(Hz===64000){
    samples.push(640,2560);
    if(process.argv.includes('--fine'))samples.push(10240);
  }
  for(const perCycle of samples){
    const n=.04*Hz*perCycle;
    const run=A=>sample(7837.1,n,.04,n/2,t=>.05+A*Math.cos(2*Math.PI*Hz*t));
    const a=run(2),b=run(0);
    out({Hz,perCycle,n,terminal:a.end-b.end,mean:a.mean-b.mean,relative:a.mean/b.mean-1});
    if(Hz===64000)assert.ok(Math.abs(a.mean/b.mean-1)>.005);
  }
}
