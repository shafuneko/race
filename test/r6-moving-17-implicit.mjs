import assert from 'node:assert/strict';
import {implicitStep17} from './research/moving-17-implicit.mjs';
import {hcStep} from './research/normal-impact-hc.mjs';
import {uprightGeometry,uprightStep} from './research/moving-17-upright.mjs';
import {sub} from './research/suspension-dynamics-3d.mjs';
import {fixture,inputs,measure,check,audit,zeros,mag} from './research/implicit-fixture.mjs';

const stats={};
function vertical(){
  const f=fixture(0,2,1);
  f.y=[0,.54,0,0,0,0,1,...zeros(30)];
  for(const w of f.p.wheels)Object.assign(w,{guide:[0,-1,0],gain:0,camber:0});
  return f;
}
// Four vertical free sliders decouple into scalar normal impacts. No
// prescribed force, free velocity or compliance state from the integrator.
for(const dt of [.00025,.001,.004,.008])for(const u0 of [-4,-.5,0,1,5])
for(const d0 of [-.002,0,.01]){
  const {p,y,patches,h}=vertical();
  p.gravity=zeros(3);y[1]-=d0;y.fill(u0,24,28);
  for(const w of p.wheels)w.k=w.c=0;
  const {tireK:k,hcAlpha:alpha,mass:m}=p.wheels[0];
  const ref=hcStep({dt,k,alpha,m,d0,u0}),o=implicitStep17(p,y,patches,h,[],dt);
  audit(stats,measure(p,y,patches,h),p,patches,o,dt,zeros(7));
  const g=uprightGeometry(p,o.state);
  for(const [i,w] of g.wheels.entries()){
    check(stats,'scalarN',w.contact.N-ref.N,1e-6);
    check(stats,'scalarSpeed',g.v[6+i]-ref.u,1e-9);
    check(stats,'scalarDepth',w.contact.depth-ref.d,1e-10);
  }
  check(stats,'freeBody',mag(g.v.slice(0,6)),1e-9);
}
// Static gravity, spring preload and tire compression on each free guide.
{
  const {p,y,patches,h}=vertical(),w=p.wheels[0],g=-p.gravity[1];
  const s=w.rest-p.mass*g/(4*w.k),d=(p.mass/4+w.mass)*g/w.tireK;
  y.fill(s,7,11);y[1]+=s-d;
  const o=implicitStep17(p,y,patches,h,[],.008);
  audit(stats,measure(p,y,patches,h),p,patches,o,.008,zeros(7));
  check(stats,'static',mag(sub(o.state,y)),1e-10);
}

// Independent smooth equations (RK4, 62.5 us) during free flight. Include
// internal steer/drive torque, asymmetric guides, camber gain and inertia.
{
  const {p,y,patches,h}=fixture(8,2,1),T=[120,-20,10,-30,15,8,-6];
  y[1]=2;p.gravity=zeros(3);p.wheels.forEach(w=>w.c=0);
  const start=measure(p,y,patches,h),errors=[];
  let ref=y;
  for(let j=0;j<640;j++)ref=uprightStep(p,ref,.0000625,T);
  for(const dt of [.004,.002,.001,.0005,.00025]){
    let q=y,b=h,last=start;
    for(let j=0;j<Math.round(.04/dt);j++){
      const o=implicitStep17(p,q,patches,b,[],dt,T);
      last=audit(stats,last,p,patches,o,dt,T);q=o.state;b=o.histories;
      check(stats,'freeP',mag(sub(last.P,start.P)),1e-7);
      check(stats,'freeL',mag(sub(last.L,start.L)),1e-7);
    }
    const dv=mag(sub(q.slice(18,21),ref.slice(18,21))),dw=mag(sub(q.slice(21,24),ref.slice(21,24)));
    const energy=Math.abs(last.E-start.E-last.work);
    errors.push({dv,dw,energy});
    console.log(JSON.stringify({case:'implicitFlight',dt,dv,dw,energy}));
  }
  for(let j=1;j<errors.length;j++)for(const k of ['dv','dw','energy'])
    assert.ok(errors[j][k]<.7*errors[j-1][k]);
}

// Two distinct nonlinear solution methods at the same inputs.
for(const speed of [-8,8])for(const dt of [.0005,.002,.008])for(const brake of [true,false]){
  const {p,y,patches,h}=fixture(speed),{links,torque}=inputs(speed,.4,brake);
  const before=structuredClone({p,y,patches,h,links,torque});
  const solve=method=>implicitStep17(p,y,patches,h,links,dt,torque,{method});
  const a=solve('broyden'),b=solve('newton');
  for(const o of [a,b])audit(stats,measure(p,y,patches,h),p,patches,o,dt,torque);
  check(stats,'rootSpeed',mag(sub(a.state.slice(18,35),b.state.slice(18,35))),1e-7);
  for(let i=0;i<4;i++)check(stats,'rootForceN',mag(sub(a.tire[i].F,b.tire[i].F)),1e-5);
  assert.deepEqual({p,y,patches,h,links,torque},before);
}

// Force real iteration exhaustion and check nested histories and inputs.
// Reject malformed inputs before an accepted state can be returned.
{
  const {p,y,patches,h}=fixture(),{links,torque}=inputs(8,.4,true);
  const initial=structuredClone({p,y,patches,h,links,torque});
  assert.throws(()=>implicitStep17(p,y,patches,h,links,.004,torque,{maxIterations:1}),/did not converge/);
  assert.deepEqual({p,y,patches,h,links,torque},initial);
  for(const change of [
    f=>f.y[6]=0,f=>f.p.road.n[1]=.9,f=>f.p.wheels[1].hcAlpha=-1,
    f=>delete f.h[2].x[0],f=>f.h[3].z[0]=1.1,f=>f.h[2].u[0]=NaN,
    f=>f.links[0].capacity=-1,f=>f.torque.pop(),f=>f.patches[1].mu=-.1,
    f=>f.patches[0].p.fill(2),f=>f.patches[3].carcass.C[0]=-1,f=>f.patches[0].transport='bad'
  ]){
    const f=structuredClone(initial);change(f);
    const before=structuredClone(f);
    assert.throws(()=>implicitStep17(f.p,f.y,f.patches,f.h,f.links,.001,f.torque),/invalid/);
    assert.deepEqual(f,before);
  }
}
console.log(JSON.stringify({case:'implicit17',...stats}));
