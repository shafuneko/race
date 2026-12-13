// Re-audit of cb83c63. Reference values from independent scalar material
// points with continuous parabolic pressure, 2000 labels and h=2e-7 s.
import assert from 'node:assert/strict';
import {brushPatch} from './research/moving-history-patch.mjs';
import {materialRow,advanceRow} from './research/material-row.mjs';
import {memorySegment} from './research/brush-memory.mjs';

const out=o=>console.log(JSON.stringify(o));
const patch=nx=>brushPatch({nx,ny:1,transport:'paths',pressure:'faces',weakening:'cascade'});
const p=patch(32);
assert.throws(()=>advanceRow(p,materialRow(p),0,0,0,0,.001,-1));
let maxBalance=0,maxCap=0,maxRelease=0,steps=0;
for(const [name,V,reference,windows] of [
  ['ramp',10,.5739163014140721,[[.2,3,3],[.2,3,1],[.2,1,1],[.2,1,3],[.2,3,3]]],
  ['rampStill',0,.04843947121877968,[[.2,3,3],[0,3,1],[0,1,1],[.2,1,1]]]
])for(const nx of [8,32,128])for(const m of [4,16,64]){
  let plastic=0,release=0;
  const b=patch(nx);
  for(const phase of [.5-1/Math.sqrt(12),.5+1/Math.sqrt(12)]){
    let h=materialRow(b,phase);
    for(const [s,a,c] of windows){
      const load=j=>1000*(a+(c-a)*j/m);
      for(let j=0;j<m;j++){
        const v=advanceRow(b,h,V,s,0,load(j),.002/m,load(j+1));
        h=v.history;
        plastic+=v.plastic/2;
        release+=v.release/2;
        maxBalance=Math.max(maxBalance,Math.abs(v.balance));
        maxCap=Math.max(maxCap,v.capExcess,Math.hypot(...v.F)-b.mu*(load(j)+load(j+1))/2);
        assert.ok(v.plastic>=-1e-13&&v.outflow===0);
        steps++;
      }
    }
  }
  maxRelease=Math.max(maxRelease,Math.abs(release));
  const error=plastic/reference-1;
  out({name,nx,m,plastic,release,error});
  if(nx===32&&m===16)assert.ok(Math.abs(error)<.01);
}
assert.ok(maxBalance<1e-11&&maxCap<1e-9&&maxRelease<1e-12);

// With a fixed total extension and a shrinking yield circle every joule
// removed from the spring is plastic work. Includes anisotropic stiffness.
let analytic=0;
for(const a of [0,.3,1,Math.PI/2])for(const N of [0,1,500,2999]){
  const f=3000*Math.cos(a),g=3000*Math.sin(a);
  const b=memorySegment(p,f,g,1,1,0,0,3000,.0005,N);
  const dU=.5*((f*f-b.x*b.x)/p.kx+(g*g-b.y*b.y)/p.ky);
  analytic=Math.max(analytic,Math.abs(b.plastic-dU));
  assert.ok(b.release<1e-12&&b.plastic>=0&&Math.hypot(b.x,b.y)<=N+1e-10);
}
assert.ok(analytic<1e-12);
// A discontinuous jump at the start still has a separate ledger entry.
const jump=memorySegment(p,3000,0,1,1,0,0,0,.001);
assert.equal(jump.release,3000**2/(2*p.kx));
assert.equal(jump.plastic,0);

const B=7837.1,s=p.v0/Math.sqrt(3);
const advance=(q,N,h)=>memorySegment(p,q.x,q.y,q.z,q.w,0,s,N,h);
let q={x:0,y:B,z:1,w:1};
for(let k=0;k<200;k++)q=advance(q,B,1e-4);
assert.ok(q.z<.9);
let capGap=0,forceGap=0;
for(const dt of [1e-3,1e-4,1e-5,1e-6,1e-8]){
  const at=N=>advance(advance(q,N,dt),B,1e-4);
  const zero=at(0);
  let last=Infinity;
  for(const eps of [1,.01,1e-4,1e-6,1e-8]){
    const tiny=at(eps),diff=Math.abs(tiny.cap-zero.cap);
    assert.ok(diff<=last+1e-10);
    last=diff;
    if(eps===1e-6){
      capGap=Math.max(capGap,diff);
      forceGap=Math.max(forceGap,Math.abs(tiny.y-zero.y));
    }
  }
}
assert.ok(capGap<1e-6&&forceGap<1e-6);
out({steps,maxBalance,maxCap,maxRelease,analytic,capGap,forceGap});
