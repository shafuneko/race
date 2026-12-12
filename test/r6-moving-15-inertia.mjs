import assert from 'node:assert/strict';
import {dot,cross} from './research/suspension-jacobian.mjs';
import {add,scale,sub} from './research/suspension-dynamics-3d.mjs';
import {movingGeometry,evaluateMoving,movingStep,movingInvariants} from './research/moving-15-inertia.mjs';
const mag=x=>Math.hypot(...x),Z=n=>Array(n).fill(0);
const make=(sloped,damped)=>({mass:1120,inertia:[1800,2100,500],gravity:[0,0,0],
 wheels:[1,-1].flatMap(f=>[1,-1].map(s=>({base:[s*.76,-.24,f*1.25],axis:sloped?[-s*.12,-1,f*.08]:[0,-1,0],mass:45,k:34000,c:damped?2500:0,rest:.09}))),
 rotors:[{axis:[0,0,1],I:.28},...Array.from({length:4},(_,i)=>({axis:[1,0,0],I:[.75,1.3,1.1,1.65][i]}))]});
const state=(q,s,v)=>[2,3,-1,...q,...s,...Z(5),...v,0,0];
let cases=0,steps=0,maxForce=0,maxPower=0,maxRateP=0,maxRateL=0,maxKinetic=0,maxP=0,maxL=0,maxEnergy=0,maxGyro=0,maxFall=0;
function audit(p,y,torque){
 const a=evaluateMoving(p,y,torque),o=movingInvariants(p,y);
 maxForce=Math.max(maxForce,a.forceResidual);maxPower=Math.max(maxPower,Math.abs(a.powerResidual));maxRateP=Math.max(maxRateP,a.momentumRateResidual);maxRateL=Math.max(maxRateL,a.angularRateResidual);maxKinetic=Math.max(maxKinetic,Math.abs(o.kineticError));
 assert.ok(a.forceResidual<1e-8&&Math.abs(a.powerResidual)<1e-7&&a.momentumRateResidual<1e-8&&a.angularRateResidual<1e-7&&Math.abs(o.kineticError)<1e-8);
 return o;
}
for(const sloped of [false,true])for(const driven of [false,true]){
 const p=make(sloped,driven),start=state([.1,.2,-.05,Math.sqrt(1-.0525)],[.02,.12,.05,.07],[3,.4,15,.8,-.6,.4,.2,-.4,.1,.3,600,100,-80,120,-90]),initial=movingInvariants(p,start),errors=[];
 for(const dt of [.002,.001,.0005]){
  let y=start.slice(),ep=0,el=0,ee=0;
  for(let i=0;i<Math.round(.3/dt);i++){
   const torque=driven?[120,-20,15,-35,25]:Z(5);
   y=movingStep(p,y,dt,torque);const o=audit(p,y,torque);
   ep=Math.max(ep,mag(sub(o.P,initial.P)));el=Math.max(el,mag(sub(o.L,initial.L)));ee=Math.max(ee,Math.abs(o.E+o.loss-o.work-initial.E));steps++;
  }
  assert.ok(ep<.01&&el<.03&&ee<.03,JSON.stringify({dt,sloped,driven,ep,el,ee}));
  errors.push(ee);maxP=Math.max(maxP,ep);maxL=Math.max(maxL,el);maxEnergy=Math.max(maxEnergy,ee);cases++;
  console.log(JSON.stringify({case:'movingInertiaRun',dt,sloped,driven,ep,el,ee}));
 }
 assert.ok(errors[2]<Math.max(1e-8,.1*errors[0]),JSON.stringify({sloped,driven,errors}));
}
// Uniform gravity freefall with stationary relative configuration and no spin.
{
 const p=make(true,false);p.gravity=[.7,-9.81,.3];
 const y=state([0,0,0,1],Array(4).fill(.09),Z(15)),a=evaluateMoving(p,y);
 maxFall=mag(sub(a.acc,[...p.gravity,...Z(12)]));assert.ok(maxFall<1e-10);audit(p,y,Z(5));cases++;
}
// Independent analytic torque-free gyro: spherical body, all point masses
// at origin, only engine absolute spin nonzero. Total J=I*w+L*a constant,
// a and w precess about fixed J at angular rate |J|/I.
{
 const p=make(false,false);p.inertia=[500,500,500];p.wheels=p.wheels.map(a=>({...a,base:[0,0,0],rest:0,k:0}));
 const w=[.6,.2,.1],a=[0,0,1],spin=700,L=p.rotors[0].I*spin;
 const start=state([0,0,0,1],Z(4),[0,0,0,...w,...Z(4),spin-dot(a,w),...Array(4).fill(-w[0])]);
 const J=add(scale(w,500),scale(a,L)),axis=scale(J,1/mag(J)),rate=mag(J)/500;
 const rot=(v,t)=>add(add(scale(v,Math.cos(rate*t)),scale(cross(axis,v),Math.sin(rate*t))),scale(axis,dot(axis,v)*(1-Math.cos(rate*t))));
 const instant=evaluateMoving(p,start).acc.slice(3,6),expected=scale(cross(w,scale(a,L)),-1/500);
 assert.ok(mag(sub(instant,expected))<1e-12);
 for(const dt of [.002,.001,.0005]){
  let y=start.slice();
  for(let i=0;i<Math.round(.2/dt);i++){
   y=movingStep(p,y,dt);const t=(i+1)*dt,g=movingGeometry(p,y);
   const err=Math.max(mag(sub(g.w,rot(w,t))),mag(sub(g.rotors[0].axis,rot(a,t))));
   assert.ok(err<1e-8);maxGyro=Math.max(maxGyro,err);audit(p,y,Z(5));steps++;
  }
  cases++;
 }
}
console.log(JSON.stringify({case:'moving15Inertia',cases,steps,maxForce,maxPower,maxRateP,maxRateL,maxKinetic,maxP,maxL,maxEnergy,maxGyro,maxFall}));
console.log('PASS moving mass and gyro inertial reference without ground contact');
