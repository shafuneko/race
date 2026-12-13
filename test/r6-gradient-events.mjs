// Regression cases from the independent cb83c63 audit. The guard may
// request another full solve, never edit an endpoint or its histories.
import assert from 'node:assert/strict';
import {fixture,inputs,measure,zeros,mag} from './research/implicit-fixture.mjs';
import {sub} from './research/suspension-dynamics-3d.mjs';
import {uprightGeometry} from './research/moving-17-upright.mjs';
import {configuration,reduced,endpoint,contacts} from './research/moving-17-discrete-geometry.mjs';
import {gradientInterval17} from './research/moving-17-gradient.mjs';
const out=o=>console.log(JSON.stringify(o));
const base=()=>fixture(0,4,2,'cascade','faces');
const step=(f,T)=>gradientInterval17(f.p,f.y,f.patches,f.h,[],T);
const depth=(p,y)=>Math.max(...uprightGeometry(p,y).wheels.map(w=>w.contact.depth));

// Endpoint geometry in isolation. Match the reviewer, where the
// supplied END velocity differs from the start by 40 rad/s.
{
  const f=base(),{p,y}=f;
  y.fill(0,18,35);y.fill(.09,7,11);y[5]=0;y[6]=1;
  y[1]+=depth(p,y)+.0002;
  const a=configuration(p,y.slice(7,18)),s=reduced(y,a),v=s.v.slice();
  v[5]=40;v[1]=29.348234242904788;
  const end=endpoint(p,a,s,v,.01),c=contacts(p,a,s,end)[3].contact;
  let interior=0;
  for(let j=1;j<64;j++){
    const e=endpoint(p,a,s,v,.01*j/64);
    interior=Math.max(interior,uprightGeometry(p,[...e.state,0,0]).wheels[3].contact.depth);
  }
  assert.ok(c.d0<0&&c.d1<0&&c.N===0&&c.possibleContact&&interior>.003);
  out({case:'audit chord',d0:c.d0,d1:c.d1,interior});
}

// Dynamic version. Choose the vertical speed with a road-free solve
// so both endpoints clear the plane by 0.2 mm. The two half steps must
// detect the interior encounter and apply unilateral contact forces.
for(const [w,T] of [[10,.02],[20,.02],[40,.01]]){
  const f=base(),{p,y}=f;
  y.fill(0,18,35);y.fill(.09,7,11);y[5]=0;y[6]=1;y[23]=w;
  p.gravity=zeros(3);
  for(const k of p.wheels){k.c=0;k.k=0;}
  y[1]+=depth(p,y)+.0002;
  function flight(dt){
    const u=step({...f,p:{...p,road:{...p.road,height:-100}}},dt);
    assert.equal(u.rejected,0);
    return depth(p,u.state);
  }
  y[19]=(flight(T)+.0002)/T;
  const d1=flight(T),inside=flight(T/2);
  const before=structuredClone(f),q=step(f,T);
  assert.deepEqual(f,before);
  assert.ok(depth(p,y)<0&&d1<0&&inside>0&&q.reasons.contact>0);
  const peak=Math.max(...q.steps.flatMap(o=>o.wheels.map(w=>w.contact.N)));
  assert.ok(peak>0&&q.steps.every(o=>Math.abs(o.balance)<1e-7));
  out({case:'interior contact',w,T,d1,inside,peak,rejected:q.reasons});
}

// Large angular momentum. Compare against a world-frame reconstruction
// after every accepted step. Deliberately stress the free steering joints.
let retries=0;
for(const omega of [40,60,80,100])for(const dt of [.01,.002]){
  const f=fixture(0,2,1,'cascade','faces'),{p,y,patches}=f;
  p.road.height=-100;p.gravity=zeros(3);
  for(const k of p.wheels)k.c=0;
  y.fill(.09,7,11);y.fill(0,18,35);
  y[21]=omega;y[22]=.3*omega;y[23]=.1*omega;y.fill(200,29,33);
  const start=measure(p,y,patches,f.h);
  let P=0,L=0,E=0,scaled=0,residual=0,count=0,chart=0,root=0;
  const requested=Math.round(.1/dt);
  for(let i=0;i<requested;i++){
    const a=step(f,dt);
    chart+=a.reasons.chart;root+=a.reasons.root;
    for(const o of a.steps){
      const b=measure(p,o.state,patches,o.histories);
      P=Math.max(P,mag(sub(b.P,start.P)));
      L=Math.max(L,mag(sub(b.L,start.L)));
      E=Math.max(E,Math.abs(b.E-start.E));
      scaled=Math.max(scaled,o.scaled);
      residual=Math.max(residual,o.residual);
      count++;
    }
    f.y=a.state;f.h=a.histories;
  }
  assert.ok(P<1e-7&&L<1e-7&&E<1e-6&&scaled<1);
  retries+=chart;
  out({case:'spin',omega,dt,requested,count,chart,root,P,L,E,residual,scaled});
}
assert.ok(retries>0);

// Same input state at t=6 ms for the coarse, probed and refined solves.
// Track the sign sequence, ignoring only numerically unresolved zeroes.
const slip=y=>y[29]-y[30];
const changes=samples=>{
  const s=samples.filter(v=>Math.abs(v)>1e-9);
  return s.slice(1).reduce((sum,x,i)=>sum+Number(x*s[i]<0),0);
};
for(const material of [false,true]){
  const f=material?fixture(8,8,3,'cascade','parabolic',{transport:'material',substeps:8}):
    fixture(8,8,3,'cascade','faces');
  const {links,torque}=inputs(8,.4,false);
  const advance=(y,h,dt,options)=>gradientInterval17(f.p,y,f.patches,h,links,dt,torque,options);
  for(let j=0;j<3;j++){
    const q=advance(f.y,f.h,.002,{shaftProbes:4});
    f.y=q.state;f.h=q.histories;
  }
  const before=structuredClone(f);
  const coarse=advance(f.y,f.h,.002),q=advance(f.y,f.h,.002,{shaftProbes:4});
  const sample=[slip(f.y),...q.steps.map(o=>slip(o.state))];
  const fine=m=>{
    let {y,h}=f;
    const s=[slip(y)];
    for(let j=0;j<m;j++){
      const r=advance(y,h,.002/m);
      y=r.state;h=r.histories;s.push(slip(y));
    }
    return {end:s.at(-1),changes:changes(s)};
  };
  const four=fine(4),ref=fine(32),error=Math.abs(sample.at(-1)-ref.end);
  assert.ok(Math.abs(slip(coarse.state))<1e-9&&q.reasons.shaft>0);
  assert.equal(changes(sample),1);
  assert.equal(changes(sample),ref.changes);
  assert.ok(sample.at(-1)<0&&error<.01*Math.abs(ref.end));
  assert.throws(()=>advance(f.y,f.h,.002,{shaftProbes:1}),/invalid shaft probes/);
  assert.throws(()=>advance(f.y,f.h,.002,{shaftProbes:4,maxIterations:1}),/did not converge/);
  assert.deepEqual(f,before);
  out({case:'front LSD',material,start:sample[0],coarse:slip(coarse.state),four,ref,
    end:sample.at(-1),error,steps:q.steps.length,rejected:q.reasons});
}
