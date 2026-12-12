import assert from 'node:assert/strict';
import {dot,mul} from './research/suspension-jacobian.mjs';
import {sub,scale} from './research/suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightInvariants} from './research/moving-17-upright.mjs';
import {shaftImpulse17,splitShaftStep} from './research/moving-17-shaft-impulse.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
const Z=n=>Array(n).fill(0),mag=x=>Math.hypot(...x);
const make=road=>({mass:1120,inertia:[1800,2100,500],gravity:road?[0,-9.81,0]:[0,0,0],road:road?{n:[0,1,0],height:0}:null,diagnosticPatch:road?{mu:1.1,viscosity:1500,length:.15,width:.19,nx:5,ny:3}:null,
 engine:{axis:[0,0,1],Ia:.28,Ip:.14},wheels:[1,-1].flatMap(f=>[1,-1].map(side=>({base:[side*.76,-.24,f*1.25],guide:[-side*.08,-1,f*.04],mass:45,k:34000,c:road?2500:0,rest:.09,radius:.3,tireK:220000,hcAlpha:1800/(220000*.015),camber:side*.02,gain:side*1.5,Iu:.35,Ia:1.2,Ip:.6})))});
const state=(road,speed)=>[0,road?.56:2,0,0,0,Math.sin(.02),Math.cos(.02),.02,.03,.04,.05,...Z(5),.08,-.05,.5,-.2,speed,.2,-.15,.1,.05,-.1,.03,.08,150,...[1,.8,1.1,.9].map(k=>k*speed/.3),.1,-.1,0,0];
const network=(gear,split,brake)=>drivetrainLinks({gear,split,clutch:300,center:120,front:80,rear:100,brakes:brake?[400,450,650,700]:[0,0,0,0]});
let configs=0,cases=0,steps=0,maxImpulseP=0,maxImpulseL=0,maxBalance=0,maxMomentum=0,maxProjected=0,maxNegative=0,maxIterations=0,maxEnergy=0,maxFreeP=0,maxFreeL=0,stick=0,slip=0;
function audit(p,old,o){
 const a=uprightInvariants(p,old),b=uprightInvariants(p,o.state),ep=mag(sub(a.P,b.P)),el=mag(sub(a.L,b.L)),e=Math.abs(b.E-a.E+o.physical+o.numerical);
 assert.ok(ep<1e-8&&el<1e-7&&e<1e-8&&o.momentumResidual<1e-8&&o.residual<1e-12&&o.physical>=-1e-9&&o.numerical>=0);
 assert.deepEqual(o.state.slice(0,18),old.slice(0,18));assert.equal(o.state[35],old[35]);
 for(const r of o.rows){
  assert.ok(Math.abs(r.lambda)<=r.cap+1e-12&&r.lambda*r.slip>=-1e-9);
  if(r.cap>0){if(Math.abs(r.slip)<1e-8)stick++;else slip++;}
  maxNegative=Math.max(maxNegative,-r.lambda*r.slip);
 }
 maxImpulseP=Math.max(maxImpulseP,ep);maxImpulseL=Math.max(maxImpulseL,el);maxBalance=Math.max(maxBalance,e);maxMomentum=Math.max(maxMomentum,o.momentumResidual);maxProjected=Math.max(maxProjected,o.residual);maxIterations=Math.max(maxIterations,o.iterations);
}
// Independent single-link solution using analytic impulse clipping. Test
// stopping inside capacity and sliding at capacity in both directions.
for(const speed of [-12,0,12])for(const capacity of [0,10,1e6])for(const dt of [.0005,.002]){
 const p=make(false),y=state(false,speed),g=uprightGeometry(p,y),row=[...Z(11),1,...Z(5)],a=[0,1,0,0,0];
 const inv=(await import('./research/suspension-jacobian.mjs')).solveSPD(g.M,row),den=dot(row,inv);
 const expected=Math.max(-dt*capacity,Math.min(dt*capacity,dot(row,g.v)/den));
 const o=shaftImpulse17(p,y,[{a,capacity}],dt);
 assert.ok(Math.abs(o.rows[0].lambda-expected)<1e-12&&mag(sub(o.state.slice(18,35),g.v.map((x,i)=>x-expected*inv[i])))<1e-10);audit(p,y,o);configs++;
}
for(const road of [false,true])for(const speed of [-8,8])for(const split of [0,.4,1])for(const dt of [.002,.001,.0005]){
 const p=make(road),initial=state(road,speed),ref=uprightInvariants(p,initial);let y=initial,physical=0,numerical=0,energy=0;
 for(let j=0;j<Math.round(.06/dt);j++){
  const t=j*dt,T=[t<.03?90:-20,0,0,0,0,4,-4],links=network(speed>0?6:-6,split,t>=.03),old=y.slice();
  const o=splitShaftStep(p,y,dt,T,links);audit(p,o.smooth,o);assert.deepEqual(y,old);
  y=o.state;physical+=o.physical;numerical+=o.numerical;
  const b=uprightInvariants(p,y),e=Math.abs(b.E+b.loss-b.work-ref.E);energy=Math.max(energy,e);
  if(!road){maxFreeP=Math.max(maxFreeP,mag(sub(b.P,ref.P)));maxFreeL=Math.max(maxFreeL,mag(sub(b.L,ref.L)));assert.ok(mag(sub(b.P,ref.P))<1e-3&&mag(sub(b.L,ref.L))<1e-3);}
  steps++;
 }
 assert.ok(physical>0&&numerical>=0&&energy<(road?2:.05),JSON.stringify({road,speed,split,dt,energy,physical,numerical}));
 maxEnergy=Math.max(maxEnergy,energy);cases++;
 console.log(JSON.stringify({case:'shaftSplitRun',road,speed,split,dt,energy,physical,numerical,finalV:y.slice(18,35)}));
}
assert.ok(stick>0&&slip>0);
const p=make(false),y=state(false,8),old=y.slice();
assert.throws(()=>shaftImpulse17(p,y,[{a:[0,0,0,0,0],capacity:1}],.001),/invalid shaft link/);assert.deepEqual(y,old);
console.log(JSON.stringify({case:'movingShaftImpulse',configs,cases,steps,maxImpulseP,maxImpulseL,maxBalance,maxMomentum,maxProjected,maxNegative,maxIterations,maxEnergy,maxFreeP,maxFreeL,stick,slip}));
console.log('PASS split moving 17-velocity drivetrain impulse and energy audit');
