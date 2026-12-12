// Does the local monotonicity bound certify every cell in the moving
// benchmark? Exceeding the threshold alone does not prove multiple roots.
import assert from 'node:assert/strict';
import {implicitStep17} from './research/moving-17-implicit.mjs';
import {uprightGeometry} from './research/moving-17-upright.mjs';
import {fixture,inputs,measure,audit} from './research/implicit-fixture.mjs';

const stats={};
for(const speed of [-8,8]){
  const {p,y,patches,h}=fixture(speed),dt=.001;
  let state=y,history=h,last=measure(p,y,patches,h);
  let samples=0,above=0,peak=0,lag=0,lagFraction=0,over=0;
  for(let j=0;j<32;j++){
    const {links,torque}=inputs(speed,.4,j>=16);
    const o=implicitStep17(p,state,patches,history,links,dt,torque);
    last=audit(stats,last,p,patches,o,dt,torque);
    state=o.state;history=o.histories;
    const g=uprightGeometry(p,state);
    for(const [i,w] of g.wheels.entries()){
      const b=patches[i],a=history[i];
      const critical=8*Math.sqrt(3)/9*b.v0*Math.min(b.kx,b.ky)*b.tau/(1-b.ratio);
      for(let k=0;k<b.n;k++){
        const B=b.mu*w.contact.N*b.p[k];
        if(B===0)continue;
        samples++;
        if(B>critical)above++;
        peak=Math.max(peak,B);
        const next=B*(b.ratio+(1-b.ratio)*a.z[k]);
        const norm=t=>Math.hypot(a.x[k]+t*a.bx[k],a.y[k]+t*a.by[k]);
        const f=Math.max(norm(-.5),norm(.5));
        assert.ok(f<=B+1e-8);
        if(f>next+1e-8)over++;
        lag=Math.max(lag,f-next);lagFraction=Math.max(lagFraction,f/next-1);
      }
    }
  }
  console.log(JSON.stringify({case:'weakeningScreen',speed,samples,above,peak,over,lag,lagFraction}));
}
console.log(JSON.stringify({case:'weakeningScreenAudit',...stats}));
