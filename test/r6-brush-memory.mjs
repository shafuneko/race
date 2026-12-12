// Independent audit tB input. Also exercise the two-stage law in the
// vehicle model, including transport of both states on a banked road.
import assert from 'node:assert/strict';
import {brushPatch,freshHistory,advancePatch} from './research/moving-history-patch.mjs';
import {memorySegment} from './research/brush-memory.mjs';
import {audit,fixture,inputs,measure} from './research/implicit-fixture.mjs';
import {implicitStep17} from './research/moving-17-implicit.mjs';
import {uprightGeometry} from './research/moving-17-upright.mjs';

const stats={steps:0,maxBalance:0,maxCap:0,maxUpdated:0,maxRefFraction:0};
const p=brushPatch({nx:1,ny:1,mu:1,transport:'movingPaths',weakening:'cascade'});
const g={fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:.3,
  angularJ:[[0],[0],[0]],rows:[{r:[0,0,0],x:[1],y:[0]}]};
const s=.0125,horizon=.0004;

// Independent continuously sliding scalar solution. Eliminate the force
// through f=B c(z), then use RK4 on (w,z). No numerical projection here.
function reference(B,pulse,m,n){
  const T=.0025;
  let u=[1,1];
  const add=(a,b,h)=>a.map((x,i)=>x+h*b[i]);
  function interval(duration,slip){
    const rate=([w,z])=>{
      const dz=(w-z)/T,v=slip-B*.25*dz/1200000;
      assert.ok(v>0,'reference left positive sliding');
      return [(1/(1+16*v*v)-w)/T,dz];
    };
    if(!duration)return;
    const dt=duration/n;
    for(let i=0;i<n;i++){
      const a=rate(u),b=rate(add(u,a,dt/2)),c=rate(add(u,b,dt/2)),d=rate(add(u,c,dt));
      u=u.map((x,j)=>x+dt*(a[j]+2*b[j]+2*c[j]+d[j])/6);
    }
  }
  const width=pulse?horizon/m:0;
  interval(width,1);interval(horizon-width,s);
  return B*(.75+.25*u[1]);
}
function advance(B,pulse,m,cascade){
  const law=cascade?p:{...p,weakening:'lagged'};
  let h=freshHistory(law);h.x[0]=B;
  for(let j=0;j<m;j++){
    const b=advancePatch(law,h,g,[-(pulse&&j===0?1:s)],B,horizon/m);
    stats.steps++;
    assert.ok(b.maxCap<1e-8&&b.plastic>=0&&Math.abs(b.balance)<1e-10);
    stats.maxBalance=Math.max(stats.maxBalance,Math.abs(b.balance));
    stats.maxCap=Math.max(stats.maxCap,b.maxCap);
    h=b.history;
    if(cascade){
      const excess=Math.abs(h.x[0])-B*(.75+.25*h.z[0]);
      stats.maxUpdated=Math.max(stats.maxUpdated,excess);
      assert.ok(excess<1e-8&&h.w[0]>=0&&h.w[0]<=1);
    }
  }
  return h.x[0];
}
for(const B of [4800,15000]){
  let prev;
  for(const m of [10,40,160,640,2560]){
    const lagged=[false,true].map(pulse=>advance(B,pulse,m,false));
    const f=[false,true].map(pulse=>advance(B,pulse,m,true));
    const errors=f.map((x,i)=>{
      const ref=reference(B,i,m,256);
      assert.ok(Math.abs(reference(B,i,m,512)-ref)<1e-7);
      return Math.abs(x-ref);
    });
    const gap=Math.abs(f[0]-f[1]),oldGap=Math.abs(lagged[0]-lagged[1]);
    const order=prev?Math.log(prev/gap)/Math.log(4):null;
    console.log(JSON.stringify({case:'pulse',B,m,gap,oldGap,order,errors}));
    if(prev)assert.ok(order>.9);
    if(m===2560){
      assert.ok(gap<.1);
      assert.ok(B===15000?oldGap>220:oldGap<.1);
    }
    stats.maxRefFraction=Math.max(stats.maxRefFraction,...errors.map(e=>e/B));
    assert.ok(Math.max(...errors)<.001*B);
    prev=gap;
  }
}

// All cells including pressure peaks, axial and lateral. Start exactly on
// the equilibrium sliding branch. Test the zero-load limit separately.
let points=0,maxSteady=0;
for(const [nx,ny] of [[8,3],[16,3],[16,8],[32,16]]){
  const grid=brushPatch({nx,ny});
  for(const weight of grid.p)for(const multiple of [0,.25,1,1.6,2,3]){
    const B=1.1*1300*9.81/4*multiple*weight;
    for(const [ux,uy] of [[1,0],[0,-1],[.6,.8]])for(const v of [0,.0125,.125,.25,1,30]){
      const w=1/(1+(v/p.v0)**2),D=B*(.75+.25*w);
      const a=memorySegment(p,D*ux,D*uy,w,w,v*ux,v*uy,B,.0005);
      const err=Math.hypot(a.x-D*ux,a.y-D*uy);
      maxSteady=Math.max(maxSteady,err);
      assert.ok(err<1e-7&&a.plastic>=-1e-10);
      if(B>0)assert.ok(Math.abs(a.w-w)<1e-9&&Math.abs(a.z-w)<1e-12);
      else assert.equal(a.z,1);
      points++;
    }
  }
}
assert.throws(()=>brushPatch({weakening:'cascade',transport:'upwind'}),/invalid/);
console.log(JSON.stringify({case:'memory',points,maxSteady,...stats}));

const vehicle={};
let over=0,loaded=0,maxExcess=0;
for(const speed of [-8,8])for(const bank of [0,.08]){
  const f=fixture(speed,8,3,'cascade'),{p:body,patches}=f;
  body.road.n=[Math.sin(bank),Math.cos(bank),0];
  if(bank)patches.forEach(b=>b.substeps=2);
  let {h,y}=f,prior=measure(body,y,patches,h);
  const dt=.001;
  for(let j=0;j<32;j++){
    const {torque,links}=inputs(speed,.4,j>=16);
    const o=implicitStep17(body,y,patches,h,links,dt,torque);
    prior=audit(vehicle,prior,body,patches,o,dt,torque);
    h=o.histories;y=o.state;
    for(const [i,wheel] of uprightGeometry(body,y).wheels.entries()){
      const b=patches[i],a=h[i];
      assert.ok(a.w.every(w=>w>=0&&w<=1+1e-12));
      for(let k=0;k<b.n;k++){
        const D=wheel.contact.N*b.mu*b.p[k]*(b.ratio+(1-b.ratio)*a.z[k]);
        const norm=t=>Math.hypot(a.x[k]+t*a.bx[k],a.y[k]+t*a.by[k]);
        const excess=Math.max(norm(.5),norm(-.5))-D;
        maxExcess=Math.max(maxExcess,excess);
        if(D>0&&!bank)loaded++;
        if(excess>1e-8)over++;
      }
    }
  }
}
assert.equal(over,0);
console.log(JSON.stringify({case:'memoryVehicle',...vehicle,loaded,over,maxExcess}));

// Continuous uniqueness does not imply stability. At the sliding equilibrium
// linearize w,z in time units tau/2. The trace is -2(1+A*g'(s)), det = 1.
// A small activation perturbation gives an exact damped/growing sinusoid.
for(const B of [4800,15000]){
  const speed=.125,equilibrium=.8,T=p.tau/2,epsilon=1e-6;
  const A=B*(1-p.ratio)/(p.kx*p.tau),beta=-1+A*2.56,omega=Math.sqrt(1-beta*beta);
  const exact=q=>Math.exp(beta*q)*Math.sin(omega*q)/omega;
  let prev=Infinity;
  for(const steps of [128,256,512,1024]){
    let x=B*(p.ratio+(1-p.ratio)*equilibrium),w=equilibrium+epsilon,z=equilibrium;
    let max=0;
    for(let j=1;j<=steps;j++){
      const o=memorySegment(p,x,0,z,w,speed,0,B,2*T/steps);
      x=o.x;w=o.w;z=o.z;
      max=Math.max(max,Math.abs((z-equilibrium)/epsilon-exact(2*j/steps)));
    }
    assert.ok(max<.6*prev);
    prev=max;
    console.log(JSON.stringify({case:'linearStability',B,steps,ratePerS:beta/T,max,
      response:(z-equilibrium)/epsilon,expected:exact(2)}));
  }
}
