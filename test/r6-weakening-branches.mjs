// A falsification test for uniqueness of the *continuous* weakening law.
// Compare two converging families of admissible previous histories against
// independent ODE solutions on distinct outer branches. No rate selection
// or modification of the constitutive law is made here.
import assert from 'node:assert/strict';
import {brushPatch,freshHistory,advancePatch} from './research/moving-history-patch.mjs';

const p=brushPatch({nx:1,ny:1,mu:1});
const {kx:K,tau,ratio:r,v0}=p,A=v0*125/63,B=A*K*tau/(1-r),s=v0*13/126;
const target=v=>1/(1+(v/v0)**2);
const residual=(v,z)=>v+A*target(v)-s-A*z;
const roots=[1/7,1/2,13/9].map(x=>v0*x);
const stats={steps:0,maxBalance:0,maxCap:0,maxLagN:0};
for(const [i,v] of roots.entries()){
  const u=v/v0,slope=1-2*(A/v0)*u/(1+u*u)**2;
  assert.ok(i===1?slope<0:slope>0);
  // f=B at this instant. K(s-v) is the stress rate, and f*v the
  // nonnegative plastic power. All three satisfy energy and flow.
  const df=K*(s-v),dz=(target(v)-1)/tau;
  assert.ok(v>0&&Math.abs(residual(v,1))<1e-14&&Math.abs(df-B*(1-r)*dz)<1e-8);
  assert.ok(Math.abs(B*df/K+B*v-B*s)<1e-10);
}
const critical=8*Math.sqrt(3)/9*v0*K*tau/(1-r);
assert.ok(B>critical);

// RK4 on z with a bracketed algebraic solve at every stage. In this
// short interval the outer roots remain separated by the given brackets.
const horizon=.00025;
function reference(high,m){
  function derivative(z){
    let lo=high?v0:0,hi=high?2*v0:v0/4;
    assert.ok(residual(lo,z)<0&&residual(hi,z)>0);
    for(let it=0;it<60;it++){
      const mid=(lo+hi)/2;
      if(residual(mid,z)>0)hi=mid;else lo=mid;
    }
    return (target((lo+hi)/2)-z)/tau;
  }
  let z=1;
  const h=horizon/m;
  for(let j=0;j<m;j++){
    const a=derivative(z),b=derivative(z+a*h/2),c=derivative(z+b*h/2),d=derivative(z+c*h);
    z+=h*(a+2*b+2*c+d)/6;
  }
  return B*(r+(1-r)*z);
}
const refs=[false,true].map(high=>reference(high,512));
for(const [i,high] of [false,true].entries())assert.ok(Math.abs(reference(high,256)-refs[i])<1e-8);
const g={fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:.3,
  angularJ:[[0],[0],[0]],rows:[{r:[0,0,0],x:[1],y:[0]}]};
for(const transport of ['upwind','linearRemap','paths','movingPaths']){
  const b={...p,transport};
  let prev=Infinity;
  for(const m of [8,32,128,512,2048]){
    const dt=horizon/m,delta=K*dt*(roots[2]-s);
    // Initial stress is admissible at the previous load B+delta. The
    // two data sets differ by O(dt), approach the same limiting state
    // and have identical prescribed load B and slip thereafter.
    const end=[0,delta].map(extra=>{
      let h=freshHistory(b);h.x[0]=B+extra;
      for(let j=0;j<m;j++){
        const o=advancePatch(b,h,g,[-s],B,dt);
        assert.ok(Math.abs(o.balance)<1e-10&&o.plastic>=0&&o.maxCap<1e-8);
        stats.maxBalance=Math.max(stats.maxBalance,Math.abs(o.balance));
        stats.maxCap=Math.max(stats.maxCap,o.maxCap);
        h=o.history;
        stats.maxLagN=Math.max(stats.maxLagN,h.x[0]-B*(r+(1-r)*h.z[0]));
        stats.steps++;
      }
      return h.x[0];
    });
    const gap=end[0]-end[1],error=Math.max(...end.map((x,i)=>Math.abs(x-refs[i])));
    assert.ok(error<prev);
    prev=error;
    console.log(JSON.stringify({case:'branchLimit',transport,m,delta,gap,error,end}));
  }
  assert.ok(prev<.1);
}
console.log(JSON.stringify({case:'weakeningBranches',B,critical,s,roots,refs,gap:refs[0]-refs[1],...stats}));
