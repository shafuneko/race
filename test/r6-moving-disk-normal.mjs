import assert from 'node:assert/strict';
import {dot,cross,transposeMul} from './research/suspension-jacobian.mjs';
import {rotate,add,scale,sub} from './research/suspension-dynamics-3d.mjs';
import {diskContact} from './research/moving-disk-contact.mjs';
import {movingGeometry,movingStep,movingInvariants,evaluateMoving} from './research/moving-15-inertia.mjs';
const mag=x=>Math.hypot(...x),unit=x=>scale(x,1/mag(x)),Z=n=>Array(n).fill(0);
const quat=(axis,t)=>[...scale(unit(axis),Math.sin(t/2)),Math.cos(t/2)];
let configurations=0,maxDepthRate=0,maxPower=0,maxWrench=0,maxSupport=0,maxCovariance=0,maxSpinNormal=0;
for(const camber of [-.3,-.0523598775598299,0,.0523598775598299,.3])for(const bank of [-.2,0,.2])for(const steer of [-.4,0,.4])for(const spin of [-100,0,100]){
 const n=rotate(quat([0,0,1],bank),[0,1,0]),axle=rotate(quat(n,steer),rotate(quat([0,0,1],bank+camber),[1,0,0]));
 const pos=[2,.6,-1],center=[.76,-.24,1.25],guide=[.08,-1,.04],radius=.3,height=.1,v=[1,-.5,12,.8,-.4,.3,.2,0,0,0,0,spin,0,0,0],index=0;
 const args={pos,center,guide,axle,radius,n,height,v,index},o=diskContact(args);
 const support=Math.max(Math.abs(dot(o.offset,axle)),Math.abs(mag(o.offset)-radius),Math.abs(dot(o.offset,n)+radius*Math.sqrt(1-dot(n,axle)**2)));
 maxSupport=Math.max(maxSupport,support);assert.ok(support<1e-12);
 // Sample independent circular support candidates.
 const e=unit(o.offset),b=cross(axle,e);
 for(let j=0;j<64;j++){const r=scale(add(scale(e,Math.cos(j*Math.PI/32)),scale(b,Math.sin(j*Math.PI/32))),radius);assert.ok(dot(n,r)>=dot(n,o.offset)-1e-12);}
 const w=v.slice(3,6),V=v.slice(0,3),h=1e-6;
 const at=t=>diskContact({...args,pos:add(pos,scale(V,t)),center:rotate(quat(w,mag(w)*t),add(center,scale(guide,t*v[6]))),axle:rotate(quat(w,mag(w)*t),axle)});
 const fd=(at(h).depth-at(-h).depth)/(2*h),err=Math.abs(fd+o.vn);
 maxDepthRate=Math.max(maxDepthRate,err);assert.ok(err<1e-8);
 const F=[2300,4100,-1700],Q=transposeMul(o.J,F),direct=add(add(add(V,cross(w,o.r)),scale(guide,v[6])),scale(cross(axle,o.offset),spin));
 const pe=Math.abs(dot(F,direct)-dot(Q,v)),we=mag(sub(Q.slice(3,6),cross(o.r,F)));
 maxPower=Math.max(maxPower,pe);maxWrench=Math.max(maxWrench,we);maxSpinNormal=Math.max(maxSpinNormal,Math.abs(o.normalRow[11]));
 assert.ok(pe<1e-8&&we<1e-9&&Math.abs(o.normalRow[11])<1e-12&&Math.abs(Q[11]-dot(axle,cross(o.offset,F)))<1e-9);
 // Rotate every world vector, including plane normal; invariant local quantities.
 const q=quat([1,2,3],.7),R=x=>rotate(q,x),vr=[...R(V),...R(w),...v.slice(6)];
 const z=diskContact({...args,pos:R(pos),center:R(center),guide:R(guide),axle:R(axle),n:R(n),v:vr});
 const cov=Math.max(Math.abs(z.depth-o.depth),Math.abs(z.vn-o.vn),mag(sub(z.point,R(o.point))),mag(sub(z.velocity,R(o.velocity))));
 assert.ok(cov<1e-11);maxCovariance=Math.max(maxCovariance,cov);configurations++;
}
assert.throws(()=>diskContact({pos:[0,0,0],center:[0,0,0],guide:[0,-1,0],axle:[0,1,0],radius:.3,n:[0,1,0],v:Z(15),index:0}),/degenerate/);
const mass=1120,m=45,k=34000,kt=220000,g=9.81,rest=.09,s=rest-mass*g/(4*k),d=(mass+4*m)*g/(4*kt),H=.3+.24+s-d;
const make=()=>({mass,inertia:[1800,2100,500],gravity:[0,-g,0],road:{n:[0,1,0],height:0},
 wheels:[1,-1].flatMap(f=>[1,-1].map(a=>({base:[a*.76,-.24,f*1.25],axis:[0,-1,0],mass:m,k,c:2500,rest,radius:.3,tireK:kt,hcAlpha:1800/(kt*.015)}))),
 rotors:[{axis:[0,0,1],I:.28},...Array.from({length:4},()=>({axis:[1,0,0],I:1.2}))]});
const state=(height,q,v)=>[0,height,0,...q,...Array(4).fill(s),...Z(5),...v,0,0];
let cases=0,steps=0,maxStatic=0,maxEnergy=0,maxRateP=0,maxRateL=0,maxRatePower=0,maxLoad=0;
{
 const p=make(),y=state(H,[0,0,0,1],Z(15)),a=evaluateMoving(p,y);
 maxStatic=mag(a.acc);assert.ok(maxStatic<1e-9);cases++;
}
// Ground-normal-only landing. Spin and camber alter moving geometry/inertia;
// no tangential or drivetrain friction is asserted by this test.
for(const roll of [0,.08])for(const dt of [.001,.0005,.00025]){
 const p=make(),v=[0,-.3,0,0,0,0,...Z(4),200,80,-60,70,-90];
 let y=state(H+.08,quat([0,0,1],roll),v),initial=movingInvariants(p,y),peak=0,error=0,air=false;
 for(let j=0;j<Math.round(.4/dt);j++){
  y=movingStep(p,y,dt);const o=movingInvariants(p,y),a=evaluateMoving(p,y),c=movingGeometry(p,y).contacts;
  assert.ok(y.every(Number.isFinite)&&a.momentumRateResidual<1e-7&&a.angularRateResidual<1e-7&&Math.abs(a.powerResidual)<1e-7);
  assert.ok(c.every(q=>q.N>=0&&q.loss>=-1e-10));
  air ||= c.some(q=>q.N===0);peak=Math.max(peak,...c.map(q=>q.N));error=Math.max(error,Math.abs(o.E+o.loss-o.work-initial.E));
  maxRateP=Math.max(maxRateP,a.momentumRateResidual);maxRateL=Math.max(maxRateL,a.angularRateResidual);maxRatePower=Math.max(maxRatePower,Math.abs(a.powerResidual));steps++;
 }
 assert.ok(air&&peak>0&&error<2,JSON.stringify({roll,dt,error,peak}));
 if(roll===0)assert.ok(mag(movingGeometry(p,y).w)<1e-8);
 maxEnergy=Math.max(maxEnergy,error);maxLoad=Math.max(maxLoad,peak);cases++;
 console.log(JSON.stringify({case:'movingNormalLanding',roll,dt,error,peak}));
}
console.log(JSON.stringify({case:'movingDiskNormal',configurations,cases,steps,maxDepthRate,maxPower,maxWrench,maxSupport,maxCovariance,maxSpinNormal,maxStatic,maxEnergy,maxRateP,maxRateL,maxRatePower,maxLoad}));
console.log('PASS thin disk support geometry and moving normal-only contact');
