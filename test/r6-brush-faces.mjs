import {runRow} from './research/row-benchmark.mjs';
// Reconstruct the review's tA loading program. The scalar reference below
// follows material labels through the whole schedule without storing a grid,
// taking time steps, calling the brush law or using a particle log as truth.
import assert from 'node:assert/strict';
import {brushPatch,freshHistory,advancePatch,historyEnergy} from './research/moving-history-patch.mjs';
import {fitFaces} from './research/brush-faces.mjs';
import {memorySegment} from './research/brush-memory.mjs';

const H=.002,L=.15,K=1200000,mu=1.1;
const windows=[[10,.3,3000],[10,.3,3000],[-5,-.2,3000],[-5,-.2,3000],
  [0,.1,3000],[80,.5,1000],[10,.05,3000],[10,.05,3000]];
const blank=()=>({F:windows.map(()=>0),plastic:0,release:0,work:0,E:0});
function reference(M){
  const a=blank();
  function track(x,i,age,weight){
    let f=0;
    for(;i<windows.length;i++,age=H){
      const [speed,slip,N]=windows[i],u=speed/L;
      const exit=u===0?Infinity:((u>0?1:0)-x)/u;
      const t=Math.min(age,exit);
      const D=h=>6*mu*N*(x+u*h)*(1-x-u*h);
      const f0=Math.sign(f)*Math.min(Math.abs(f),D(0));
      a.release+=weight*(f*f-f0*f0)/(2*K);
      // D is concave in time. An elastic line inside at both ends
      // stays inside. After an outward crossing it cannot unload.
      const trial=h=>f0+K*slip*h;
      let I;
      if(Math.abs(trial(t))<=D(t)){
        f=trial(t);
        I=.5*t*(f0+f);
      }else{
        const side=Math.sign(trial(t));
        let l=0,r=t;
        for(let j=0;j<53;j++){
          const h=(l+r)/2;
          if(side*trial(h)>D(h))r=h;else l=h;
        }
        // Simpson is exact on the quadratic sliding arc.
        const J=side*(t-l)*(D(l)+4*D((l+t)/2)+D(t))/6;
        f=side*D(t);
        I=l*(f0+trial(l))/2+J;
        a.plastic+=weight*(slip*J+(D(l)**2-D(t)**2)/(2*K));
      }
      a.F[i]+=weight*I/H;
      a.work+=weight*slip*I;
      if(exit<=age)return;
      x+=age*u;
    }
    a.E+=weight*f*f/(2*K);
  }
  // Residence changes discontinuously if a trajectory just grazes
  // an edge before reversal or a stop. Split label quadrature there.
  for(let source=-1;source<windows.length;source++){
    const initial=source===-1,j=initial?0:source;
    const v=windows[j][0],x0=initial||v>0?0:1,slope=initial?1:H*v/L;
    if(!slope)continue;
    let x=x0;
    const cuts=[0,1];
    for(let i=j;i<windows.length;i++){
      if(initial||i>j)x+=H*windows[i][0]/L;
      for(const end of [0,1]){
        const label=(end-x)/slope;
        if(label>0&&label<1)cuts.push(label);
      }
    }
    cuts.sort((a,b)=>a-b);
    for(let i=1;i<cuts.length;i++){
      const d=(cuts[i]-cuts[i-1])/M;
      if(d===0)continue;
      for(let k=0;k<M;k++){
        const t=cuts[i-1]+d*(k+.5);
        track(initial?t:x0,j,initial?H:H*t,Math.abs(slope)*d);
      }
    }
  }
  assert.ok(Math.abs(a.work-a.plastic-a.release-a.E)<1e-11);
  return a;
}

const delta=(a,b)=>Math.max(...a.F.map((f,i)=>Math.abs(f-b.F[i])));
const coarse=reference(4096),ref=reference(8192);
console.log(JSON.stringify({case:'parabolic',...ref,dF:delta(coarse,ref),dPlastic:coarse.plastic-ref.plastic}));
assert.ok(delta(coarse,ref)<.001&&Math.abs(ref.plastic-coarse.plastic)<1e-6);

function patch(nx,ny=1,ratio=1){
  return brushPatch({nx,ny,ratio,transport:'paths',weakening:'cascade',pressure:'faces'});
}
const geom=p=>({fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,angularJ:[[0,0,1],[0,0,0],[0,0,0]],
  rows:p.p.map(()=>({r:[0,0,0],x:[-1,0,0],y:[0,-1,0]}))});
const stats={steps:0,balance:0,cap:0,loss:0,fit:0};
function audit(p,N,o){
  stats.steps++;
  stats.balance=Math.max(stats.balance,Math.abs(o.balance));
  stats.cap=Math.max(stats.cap,o.maxCap,Math.hypot(...o.F)-p.mu*N);
  stats.loss=Math.min(stats.loss,o.plastic,o.release,o.limiter,o.upwind,o.outflow);
  const h=o.history;
  for(let i=0;i<p.n;i++){
    assert.ok(h.z[i]>=0&&h.z[i]<=1+1e-12&&h.w[i]>=0&&h.w[i]<=1+1e-12);
    for(const sign of [-1,1]){
      const bound=p.mu*N*(sign<0?p.left[i]:p.right[i])*(p.ratio+(1-p.ratio)*h.z[i]);
      const stress=Math.hypot(h.x[i]+sign*h.bx[i]/2,h.y[i]+sign*h.by[i]/2);
      stats.cap=Math.max(stats.cap,stress-bound);
    }
  }
}
function run(nx,m){
  const dt=H/m,p=patch(nx),g=geom(p),a=blank();
  let h=freshHistory(p),remap=0,limiter=0,outflow=0;
  for(const [i,[V,s,N]] of windows.entries())for(let j=0;j<m;j++){
    const o=advancePatch(p,h,g,[s,0,V],N,dt);
    audit(p,N,o);
    h=o.history;
    a.F[i]+=o.F[2]/m;
    a.plastic+=o.plastic;a.work+=o.work;a.release+=o.release;
    remap+=o.remap;limiter+=o.limiter;outflow+=o.outflow;
  }
  a.E=historyEnergy(p,h);
  const err=Math.abs(a.plastic-ref.plastic),numerical=limiter+remap;
  assert.ok(outflow<1e-12&&Math.abs(a.E-a.work+a.plastic+a.release+outflow+numerical)<1e-10);
  console.log(JSON.stringify({case:'paths',nx,m,dt,dF:delta(a,ref),err,plastic:a.plastic,work:a.work,release:a.release,
    remap,limiter,numerical,outflow}));
  if(nx===32&&m===16)assert.ok(err<.01*ref.plastic&&delta(a,ref)<1);
  return {err,numerical};
}
for(const m of [1,2,4,8,16,32,64])run(32,m);
for(const joint of [false,true]){
  let last;
  for(const nx of [8,16,32,64,128]){
    const a=run(nx,joint?nx/8:16);
    if(last)assert.ok(a.err<last.err&&a.numerical<last.numerical/2);
    last=a;
  }
}

assert.throws(()=>patch(1),/at least two/);
assert.throws(()=>brushPatch({pressure:'faces'}),/pressure/);
for(const nx of [2,3,8,17,32])for(const ny of [1,3,8,16]){
  const p=patch(nx,ny);
  assert.ok(Math.abs(p.p.reduce((a,b)=>a+b,0)/p.n-1)<1e-12);
}

// Non-collinear loading, arbitrary jumps, motion through both edges in
// one interval, detachment, stopped tread and repeated substeps.
let seed=20261213;
const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
const b=patch(8,3,.75),g=geom(b);
let state=freshHistory(b);
for(let i=0;i<1000;i++){
  const load=i%19===0?0:10000*rand(),dt=10**(-5+3*rand());
  const v=[8*rand()-4,8*rand()-4,i%7===0?0:200*rand()-100];
  const o=advancePatch({...b,substeps:1+i%2},state,g,v,load,dt);
  audit(b,load,o);
  state=o.history;
}
for(let i=0;i<10000;i++){
  const x=3e4*rand()-1.5e4,y=3e4*rand()-1.5e4,bx=5e4*rand()-2.5e4,by=5e4*rand()-2.5e4;
  const L=i%10===0?0:2e4*rand(),R=i%9===0?0:2e4*rand();
  const a=fitFaces(b,x,y,bx,by,L,R);
  const E=(x,y,bx,by)=>.5*((x*x+bx*bx/12)/b.kx+(y*y+by*by/12)/b.ky);
  const err=E(x-a.x,y-a.y,bx-a.bx,by-a.by);
  assert.ok(a.loss>=err-1e-10);
  stats.fit=Math.max(stats.fit,Math.abs(E(x,y,bx,by)-E(a.x,a.y,a.bx,a.by)-a.loss));
  stats.cap=Math.max(stats.cap,Math.hypot(a.x-a.bx/2,a.y-a.by/2)-L,Math.hypot(a.x+a.bx/2,a.y+a.by/2)-R);
}

// Pure pressure ramp with no external work, then discontinuous release.
const q=patch(8),o=memorySegment(q,1200,0,1,1,0,0,1200,.001,600);
assert.ok(Math.abs(o.plastic-.45)<1e-12&&o.temporal===0&&o.release===0);
const jump=memorySegment(q,o.x,o.y,1,1,0,0,0,.001,0);
assert.ok(Math.abs(jump.release-.15)<1e-12&&jump.plastic===0);
console.log(JSON.stringify({case:'faces',...stats}));
assert.ok(stats.cap<1e-8&&stats.balance<1e-9&&stats.loss>=-1e-10&&stats.fit<1e-10);

// With collinear slip and no weakening the material solver integrates
// each affine pressure visit exactly. Time partition is immaterial.
const coarseRow=runRow(patch(32),windows,H,1);
let timeForce=0,timePlastic=0;
for(const m of [2,4,8,16,32,64]){
  const a=runRow(patch(32),windows,H,m);
  timeForce=Math.max(timeForce,delta(a,coarseRow));
  timePlastic=Math.max(timePlastic,Math.abs(a.plastic-coarseRow.plastic));
  assert.ok(Math.abs(a.plastic-ref.plastic)<.01*ref.plastic&&delta(a,ref)<1);
}
assert.ok(timeForce<1e-9&&timePlastic<1e-12);
console.log(JSON.stringify({case:'persistent',timeForce,timePlastic,dF:delta(coarseRow,ref),
  dPlastic:coarseRow.plastic-ref.plastic,release:coarseRow.release,outflow:coarseRow.outflow}));
