// Closed form for a convected scalar Coulomb brush. Compare force,
// trail and irreversible power separately, including both rolling signs.
import assert from 'node:assert/strict';
import {brushPatch,freshHistory,advancePatch,historyEnergy} from './research/moving-history-patch.mjs';

function exact(V,slip){
  const A=1e6*Math.abs(slip)*.15/Math.abs(V),B=9*3300;
  if(!A)return {force:0,moment:0,power:0};
  // z=2|Y|/W. Outside [0,c], even freshly arrived material slides.
  // I0, I1 and I2 integrate b, 1/b and 1/b^2 from 0 to c.
  const c=Math.sqrt(Math.max(0,1-A/B)),h=Math.atanh(c);
  const I0=B*(c-c**3/3),I1=h/B,I2=(h+c/(1-c*c))/(2*B*B);
  const deficit=(I0-3*A*c+3*A*A*I1-A**3*I2)/6;
  const force=Math.sign(slip)*(3300-deficit);
  const moment=-Math.sign(V*slip)*.15*A*(c-3*A*I1+3*A*A*I2-
    A**3*(c/(4*(1-c*c)**2)+3*(c/(1-c*c)+h)/8)/B**3)/12;
  return {force,moment,power:slip*force};
}
function steady(nx,V,slip,seconds,phase=0,alignExits=true){
  const ny=3*nx/8;
  const p=brushPatch({nx,ny,transport:'material',pressure:'parabolic',weakening:'none',ratio:1,
    resolution:{scheme:'tread',seconds,travel:.05,angle:.02,alignExits}});
  const g={R:.3,fwd:[1,0,0],lat:[0,1,0],axle:[0,1,0],
    J:[[0,0],[1,0],[0,0]],angularJ:[[0,0],[0,1],[0,0]]};
  const dt=.001,period=Math.round(.15/Math.abs(V)/dt);
  assert.ok(Math.abs(dt*period*Math.abs(V)-.15)<1e-14);
  let h=freshHistory(p),force=0,moment=0,power=0,initial=0;
  h.X=h.X.map(x=>x-phase*p.length/nx);
  for(let i=0;i<3*period;i++){
    if(i===period)initial=historyEnergy(p,h);
    const o=advancePatch(p,h,g,[-slip,V/.3],3000,dt);
    assert.ok(o.maxCap<1e-8&&Math.abs(o.balance)<1e-9&&o.plastic>=-1e-12);
    if(alignExits)assert.ok(Math.abs(o.capacityImpulse-3300*dt)<1e-10);
    h=o.history;
    if(i>=period){
      force+=o.F[1]/(2*period);
      moment+=o.moment[2]/(2*period);
      power+=o.plastic/(2*period*dt);
    }
  }
  const storage=(historyEnergy(p,h)-initial)/(2*period*dt);
  assert.ok(Math.abs(force*slip-power-storage)<1e-8);
  return {force,moment,power,storage};
}
for(const [V,slip] of [[7.5,.3],[-7.5,-.3],[7.5,2]]){
  const ref=exact(V,slip),series=[];
  for(const nx of [8,16,32,64,128]){
    const q=steady(nx,V,slip,.000125);
    const force=Math.abs(q.force/ref.force-1),moment=Math.abs(q.moment-ref.moment),
          power=Math.abs(q.power/ref.power-1);
    series.push({nx,force,moment,power});
  }
  const fine=series.at(-1);
  console.log(JSON.stringify({V,slip,ref,series}));
  assert.ok(fine.force<.001&&fine.power<.001&&fine.moment<.05);
  if(slip===2)assert.ok(series.every(a=>a.force<1e-12&&a.power<1e-12));
}
const local=steady(32,7.5,2,.000125,0,false);
assert.ok(3300-local.force>.1);
console.log(JSON.stringify({local}));
const phase=[0,.125,.25,.375].map(x=>steady(32,7.5,.3,.000125,x));
console.log(JSON.stringify({phase}));

// A turning, reversing load sequence with individual exits. The event
// mesh must transport the same labels as local splitting, including
// contact loss. The two stress approximations may differ.
const config={nx:8,ny:3,transport:'material',pressure:'parabolic',weakening:'none',ratio:1};
const r={scheme:'tread',seconds:.001,travel:.2,angle:.05,load:'continuous'};
const p=brushPatch({...config,resolution:{...r,alignExits:true}});
const unaligned=brushPatch({...config,resolution:r});
let history=freshHistory(p),prior=0,seed=116,peak=0,balance=0,exits=0;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
for(let j=0;j<500;j++){
  const V=90*(rand()-.5),gamma=1.6*(rand()-.5),yaw=8*(rand()-.5),dt=.004*rand()+.0001;
  const load=j%13===0?0:8000*rand();
  const g={R:.3,fwd:[1,0,0],lat:[0,1,0],axle:[0,Math.cos(gamma),Math.sin(gamma)],
    J:[[1,0,0,0],[0,1,0,0],[0,0,0,0]],angularJ:[[0,0,0,0],[0,0,1,0],[0,0,0,1]],
    d0:prior/220000,d1:load/220000,N0:prior,N1:load};
  const v=[4*rand()-2,4*rand()-2,V/.3*Math.cos(gamma),V/.3*Math.sin(gamma)+yaw];
  const N=(prior+load)/2;
  const q=advancePatch(p,history,g,v,N,dt),z=advancePatch(unaligned,history,g,v,N,dt);
  assert.deepEqual(q.history.X,z.history.X);
  assert.deepEqual(q.history.Y,z.history.Y);
  assert.equal(q.exits,z.exits);
  assert.ok(q.maxCap<1e-8&&q.plastic>=-1e-11);
  peak=Math.max(peak,Math.abs(q.capacityImpulse-dt*N*p.mu));
  balance=Math.max(balance,Math.abs(q.balance));
  history=q.history;prior=load;exits+=q.exits;
}
assert.ok(peak<1e-10&&balance<1e-10&&exits>1000);
console.log(JSON.stringify({steps:500,exits,peak,balance}));
