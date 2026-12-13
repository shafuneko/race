import assert from 'node:assert/strict';
import {traceLabel,normalPath} from './research/brush-material.mjs';
import {brushPatch,freshHistory,advancePatch,historyEnergy} from './research/moving-history-patch.mjs';
import {dot} from './research/suspension-jacobian.mjs';
import {memorySegment} from './research/brush-memory.mjs';
const out=o=>console.log(JSON.stringify(o));
const fixed=(nx,ny)=>brushPatch({nx,ny,transport:'material',pressure:'parabolic',weakening:'none',ratio:1});
assert.throws(()=>fixed(1,8));
assert.throws(()=>brushPatch({nx:8,ny:4,transport:'material',pressure:'parabolic',weakening:'none'}));
const a=.075,b=.095;
let seed=84321;
const rnd=()=>2*((seed=seed*16807%2147483647)/2147483647)-1;
let maxPos=0,maxArea=0,maxLoad=0,side=0,turns=0;
for(let i=0;i<12000;i++){
  const x=a*rnd(),y=b*rnd(),d=.06*rnd(),k=d*rnd()/.3;
  const z=traceLabel(x,y,d,k,a,b);
  const back=traceLabel(z.x,z.y,-d,-k,a,b);
  maxPos=Math.max(maxPos,Math.hypot(x-back.x,y-back.y));
  if(z.parts.length===1){
    // Independent exponential solution with an explicit instantaneous center.
    const R=d/k;
    if(Math.abs(k)>1e-4){
      const X=x*Math.cos(k)-(y+R)*Math.sin(k),Y=x*Math.sin(k)+(y+R)*Math.cos(k)-R;
      maxPos=Math.max(maxPos,Math.hypot(z.x-X,z.y-Y));
    }
  }else{
    turns++;
    if(Math.abs(z.y-y)>b)side++;
  }
  if(i<1200){
    // Volume preservation includes periodic relabelling away from seams.
    const e=5e-8,px=traceLabel(x+e,y,d,k,a,b),py=traceLabel(x,y+e,d,k,a,b);
    const mx=traceLabel(x-e,y,d,k,a,b),my=traceLabel(x,y-e,d,k,a,b);
    const det=((px.x-mx.x)*(py.y-my.y)-(py.x-my.x)*(px.y-mx.y))/(4*e*e);
    maxArea=Math.max(maxArea,Math.abs(det-1));
  }
  const d0=rnd(),d1=rnd();
  if(Math.max(d0,d1)>0){
    const nodes=normalPath({d0,d1},2200,1+i%16);
    let mean=0;
    for(let j=1;j<nodes.length;j++)mean+=(nodes[j].t-nodes[j-1].t)*(nodes[j].N+nodes[j-1].N)/2;
    maxLoad=Math.max(maxLoad,Math.abs(mean-2200));
  }
}
out({turns,side,maxPos,maxArea,maxLoad});
assert.ok(turns>1000&&side>10&&maxPos<1e-12&&maxArea<1e-8&&maxLoad<1e-7);
// Both endpoints below the upper edge, arc apex outside it.
const graze=traceLabel(.03,b-.0002,.06,.12,a,b);
assert.ok(graze.parts.some(p=>p.exit));
assert.equal(traceLabel(a,0,0,0,a,b).parts[0].exit,false);
assert.equal(traceLabel(-a,0,.01,0,a,b).parts[0].T,0);

// Local coordinates agree with world axes. v = [center x, center y,
// axle rate, vertical spin]. J and angularJ supply their dual wrench.
const g=gamma=>({J:[[1,0,0,0],[0,1,0,0],[0,0,0,0]],fwd:[1,0,0],lat:[0,1,0],R:.3,
  axle:[0,Math.sqrt(1-gamma*gamma),gamma],angularJ:[[0,0,0,0],[0,0,1,0],[0,0,0,1]]});
const t={steps:0,exits:0,cap:0,work:0,balance:0,pressureReturn:0};
function step(p,h,geom,v,N,dt){
  const o=advancePatch(p,h,geom,v,N,dt);
  t.steps++;t.exits+=o.exits;
  t.cap=Math.max(t.cap,o.maxCap,Math.hypot(...o.F)-N*p.mu);
  t.work=Math.max(t.work,Math.abs(o.work+dt*dot(v,o.Q)));
  t.balance=Math.max(t.balance,Math.abs(o.balance),Math.abs(historyEnergy(p,o.history)-o.energy));
  t.pressureReturn=Math.max(t.pressureReturn,Math.abs(o.pressureReturn));
  assert.ok(o.pressureReturn>=-1e-12&&o.pressureReturn<=o.plastic+1e-12&&o.release===0);
  assert.ok(o.plastic>=0&&o.remap===0&&o.limiter===0&&o.outflow===0&&o.temporal===0);
  return o;
}
// One full pass replaces every label. In steady translation, at u from
// the leading edge, f=min(A u, B u (1-u)). Integrate exactly in u,
// use independent composite midpoint quadrature in the transverse axis.
const s=.32,V=10,N=3000,L=.15,H=L/V;
function reference(n){
  const A=1.2e6*s*H;
  let sum=0;
  for(let j=0;j<n;j++){
    const v=(j+.5)/n,B=36*1.1*N*v*(1-v),c=Math.max(0,1-A/B);
    sum+=A*c*c/2+B*(1/6-c*c/2+c**3/3);
  }
  return sum/n;
}
const exact=reference(65536);
assert.ok(Math.abs(reference(32768)-exact)<1e-5);
const drive=(n,m)=>{
  const p=fixed(n,n/2),dt=H/m;
  let h=freshHistory(p),force=0,plastic=0;
  for(let i=0;i<2*m;i++){
    const o=step(p,h,g(0),[-s,0,V/.3,0],N,dt);
    if(i>=m){force+=o.F[0]/m;plastic+=o.plastic;}
    h=o.history;
  }
  const err=Math.abs(force-exact),dW=Math.abs(plastic-exact*s*H);
  assert.ok(Math.abs(plastic-force*s*H)<1e-9);
  return {n,m,force,err,dW};
};
let prev=Infinity;
for(const n of [8,16,32,64]){
  const r=drive(n,128);
  out({exact,...r});
  assert.ok(r.err<prev);prev=r.err;
}
assert.ok(prev/exact<.001);
const fine=drive(16,512);
let first;
for(const m of [8,16,32,64,128]){
  const r=drive(16,m),error=Math.abs(r.force-fine.force);
  if(!first)first=error;
  out({time:m,error});
  if(m===128)assert.ok(error<first/10);
}
assert.ok(t.pressureReturn<1e-10);
// Nonzero twist, both signs of roll, oblique slip, contact events.
const p=fixed(12,6);
// Same loading path for two stresses. For a fixed strength law the
// compliance distance cannot grow under normal-cone return.
const distance=(q,r)=>Math.hypot((q.x-r.x)/Math.sqrt(p.kx),(q.y-r.y)/Math.sqrt(p.ky));
let growth=0;
for(let j=0;j<12000;j++){
  const bound=j%7?1.1*2.25*(1300*9.81/4)*3*Math.abs(rnd()):0;
  const sx=rnd(),sy=rnd(),T=.004*Math.abs(rnd());
  const advance=q=>memorySegment(p,q.x,q.y,1,1,sx,sy,bound,T);
  const random=()=>({x:25000*rnd(),y:25000*rnd()});
  const u=random(),v=random();
  growth=Math.max(growth,distance(advance(u),advance(v))-distance(u,v));
}
assert.ok(growth<1e-10);
out({pairs:12000,growth});
let h=freshHistory(p);
for(let j=0;j<500;j++){
  const d0=rnd(),d1=rnd(),N=3000*Math.max(0,d0,d1);
  const geo={...g(.6*rnd()),d0,d1},v=[rnd(),rnd(),100*rnd(),10*rnd()];
  h=step(p,h,geo,v,N,.001).history;
}
assert.ok(t.cap<1e-8&&t.balance<1e-10&&t.work<1e-10);
out(t);

// Re-audit tA. Both lateral ordinates see equal pressure, reducing this
// particular 2D quadrature to the auditor's scalar row. The independent
// reference reports the discrete pressure-jump subset separately.
const ref=.7835606183143098+.00010121890865221252;
const windows=[[10,.3,3000],[10,.3,3000],[-5,-.2,3000],[-5,-.2,3000],[0,.1,3000],
  [80,.5,1000],[10,.05,3000],[10,.05,3000]];
for(const [rule,phases] of [['midpoint',[0]],['gauss2',[-1/Math.sqrt(12),1/Math.sqrt(12)]]]){
  let previous=Infinity;
  for(const m of [4,16,64,256]){
    const b=fixed(32,2);
    let plastic=0,pressureReturn=0;
    for(const phase of phases){
      let h=freshHistory(b);
      h.X=h.X.map(x=>x+phase*b.length/b.nx);
      for(const [speed,slip,N] of windows)for(let k=0;k<m;k++){
        const q=step(b,h,g(0),[-slip,0,speed/.3,0],N,.002/m);
        plastic+=q.plastic/phases.length;pressureReturn+=q.pressureReturn/phases.length;h=q.history;
      }
    }
    out({schedule:'tA',rule,m,plastic,pressureReturn,error:plastic-ref});
    if(m>=16)assert.ok(Math.abs(plastic/ref-1)<.01);
    if(rule==='gauss2')assert.ok(Math.abs(plastic-ref)<previous);
    previous=Math.abs(plastic-ref);
  }
}
