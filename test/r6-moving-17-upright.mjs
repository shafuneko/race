import assert from 'node:assert/strict';
import {dot,cross,mul,transposeMul} from './research/suspension-jacobian.mjs';
import {rotate,add,sub,scale} from './research/suspension-dynamics-3d.mjs';
import {uprightGeometry,evaluateUpright,uprightInvariants,uprightStep} from './research/moving-17-upright.mjs';
const Z=n=>Array(n).fill(0),mag=x=>Math.hypot(...x),unit=x=>scale(x,1/mag(x));
const quat=(a,t)=>[...scale(unit(a),Math.sin(t/2)),Math.cos(t/2)];
const product=(a,b)=>[...add(add(scale(a.slice(0,3),b[3]),scale(b.slice(0,3),a[3])),cross(a.slice(0,3),b.slice(0,3))),a[3]*b[3]-dot(a.slice(0,3),b.slice(0,3))];
const make=(road,gain)=>({mass:1120,inertia:[1800,2100,500],gravity:road?[0,-9.81,0]:[0,0,0],road:road?{n:[0,1,0],height:0}:null,
 engine:{axis:[0,0,1],Ia:.28,Ip:.14},wheels:[1,-1].flatMap(f=>[1,-1].map(side=>({base:[side*.76,-.24,f*1.25],guide:[-side*.08,-1,f*.04],mass:45,k:34000,c:road?2500:0,rest:.09,radius:.3,tireK:220000,hcAlpha:1800/(220000*.015),camber:side*.02,gain:side*gain,Iu:.35,Ia:1.2,Ip:.6})))});
const state=(height,q,s,steer,v)=>[0,height,0,...q,...s,...Z(5),...steer,...v,0,0];
let configs=0,cases=0,steps=0,maxAxisRate=0,maxBias=0,maxDepthRate=0,maxPower=0,maxRateP=0,maxRateL=0,maxKinetic=0,maxE=0,maxP=0,maxL=0,maxSteerWork=0;
for(const gain of [-2,0,2])for(const roll of [-.2,0,.2])for(const delta of [-.3,0,.3]){
 const p=make(true,gain),v=[1,-.3,10,.6,-.4,.2,.2,-.3,.1,.25,600,80,-40,100,70,1.5,-1.1],y=state(.6,quat([0,0,1],roll),[.02,.08,.04,.06],[delta,-delta],v);
 const g=uprightGeometry(p,y),w=v.slice(3,6),h=1e-6;
 const at=t=>{
  const a=y.slice();a.splice(0,3,...add(g.pos,scale(g.V,t)));a.splice(3,4,...product(quat(w,mag(w)*t),g.q));
  for(let j=0;j<4;j++)a[7+j]+=t*v[6+j];for(let j=0;j<2;j++)a[16+j]+=t*v[15+j];return uprightGeometry(p,a);
 };
 const a=at(h),b=at(-h);
 for(let i=0;i<4;i++){
  const z=g.wheels[i],u=a.wheels[i],l=b.wheels[i];
  const axisRate=scale(sub(u.axle,l.axle),1/(2*h)),ae=mag(sub(axisRate,cross(z.carrier.omega,z.axle)));
  const be=Math.max(mag(sub(scale(sub(u.carrier.omega,l.carrier.omega),1/(2*h)),z.carrier.bias)),mag(sub(scale(sub(u.rotor.omega,l.rotor.omega),1/(2*h)),z.rotor.bias)));
  const de=Math.abs((u.contact.depth-l.contact.depth)/(2*h)+z.contact.vn);
  maxAxisRate=Math.max(maxAxisRate,ae);maxBias=Math.max(maxBias,be);maxDepthRate=Math.max(maxDepthRate,de);
  assert.ok(ae<1e-8&&be<1e-7&&de<1e-8);
  const Q=transposeMul(z.contact.J,[1300,4000,-800]),power=Math.abs(dot(Q,v)-dot([1300,4000,-800],z.contact.velocity));
  const moment=cross(z.contact.offset,[1300,4000,-800]),travel=dot(z.guide,[1300,4000,-800])+z.gain*dot(z.Zaxis,moment);
  assert.ok(Math.abs(Q[6+i]-travel)<1e-9&&power<1e-8);
  if(i<2)assert.ok(Math.abs(Q[15+i]-dot(z.Y,moment))<1e-9);
  maxSteerWork=Math.max(maxSteerWork,power);
 }
 configs++;
}
const audit=(p,y,T)=>{
 const a=evaluateUpright(p,y,T),o=uprightInvariants(p,y);
 assert.ok(a.forceResidual<1e-8&&Math.abs(a.powerResidual)<1e-7&&a.PdotError<1e-8&&a.LdotError<1e-7&&Math.abs(o.kineticError)<1e-8);
 maxPower=Math.max(maxPower,Math.abs(a.powerResidual));maxRateP=Math.max(maxRateP,a.PdotError);maxRateL=Math.max(maxRateL,a.LdotError);maxKinetic=Math.max(maxKinetic,Math.abs(o.kineticError));return o;
};
for(const road of [false,true])for(const driven of [false,true]){
 const p=make(road,1.5),v=[1,road?-.3:.4,10,.6,-.4,.2,.2,-.3,.1,.25,600,80,-40,100,70,.5,-.4];
 const start=state(road?.65:2,quat([0,0,1],.08),[.02,.08,.04,.06],[.12,-.08],v),initial=uprightInvariants(p,start),errors=[];
 for(const dt of [.002,.001,.0005]){
  let y=start.slice(),ee=0,ep=0,el=0;
  const T=driven?[120,-20,10,-30,15,8,-6]:Z(7);
  for(let j=0;j<Math.round(.15/dt);j++){
   y=uprightStep(p,y,dt,T);const o=audit(p,y,T);
   ee=Math.max(ee,Math.abs(o.E+o.loss-o.work-initial.E));
   ep=Math.max(ep,mag(sub(o.P,initial.P)));el=Math.max(el,mag(sub(o.L,initial.L)));steps++;
  }
  assert.ok(ee<(road?3:.05),JSON.stringify({road,driven,dt,ee}));
  if(!road){assert.ok(ep<.01&&el<.03);maxP=Math.max(maxP,ep);maxL=Math.max(maxL,el);}
  errors.push(ee);maxE=Math.max(maxE,ee);cases++;console.log(JSON.stringify({case:'uprightRun',road,driven,dt,ee,ep,el}));
 }
 if(!road)assert.ok(errors[2]<Math.max(1e-8,.15*errors[0]));
}
console.log(JSON.stringify({case:'moving17Upright',configs,cases,steps,maxAxisRate,maxBias,maxDepthRate,maxPower,maxRateP,maxRateL,maxKinetic,maxE,maxP,maxL,maxSteerWork}));
console.log('PASS independent upright kinematics and 17-velocity moving inertial reference');
