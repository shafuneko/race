import assert from 'node:assert/strict';
import {brushPatch,freshHistory,historyEnergy} from './research/moving-history-patch.mjs';
import {carcassPatch,freshCarcass,totalPatchEnergy,advanceCarcass} from './research/moving-patch-carcass.mjs';
let cases=0,maxForce=0,maxRate=0,maxBalance=0;
for(const dt of [.00025,.001,.004])for(const load of [0,1e9])for(const sx of [-.5,0,.5]){
 const p=carcassPatch(brushPatch({nx:8,ny:3})),h=freshCarcass(freshHistory(p));
 h.x.fill(120);h.y.fill(-90);h.q=[.002,-.001];
 const sy=.3,v=[-sx,-sy,0],g={fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,angularJ:[[0,0,1],[0,0,0],[0,0,0]],rows:Array.from({length:p.n},()=>({r:[0,0,0],x:[1,0,0],y:[0,1,0]}))};
 const k=[p.kx,p.ky],s=[sx,sy],old=[120,-90],{K,C}=p.carcass;
 const u=k.map((a,i)=>load===0?-K[i]*h.q[i]/(C[i]+dt*K[i]):(old[i]+dt*a*s[i]-K[i]*h.q[i])/(C[i]+dt*(K[i]+a)));
 const f=u.map((a,i)=>load===0?0:old[i]+dt*k[i]*(s[i]-a));
 const before=JSON.stringify(h),o=advanceCarcass(p,h,g,v,load,dt);
 const ef=Math.hypot(o.F[2]-f[0],o.F[0]-f[1]),eu=Math.hypot(o.history.u[0]-u[0],o.history.u[1]-u[1]);
 assert.ok(ef<1e-7&&eu<1e-10&&Math.abs(o.balance)<1e-8);assert.equal(JSON.stringify(h),before);
 maxForce=Math.max(maxForce,ef);maxRate=Math.max(maxRate,eu);maxBalance=Math.max(maxBalance,Math.abs(o.balance));cases++;
}
console.log(JSON.stringify({case:'movingCarcassAnalytic',cases,maxForce,maxRate,maxBalance}));
console.log('PASS stationary elastic and unloaded carcass analytic limits');
