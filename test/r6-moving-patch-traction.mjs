import assert from 'node:assert/strict';
import {dot,cross,mul,transposeMul} from './research/suspension-jacobian.mjs';
import {rotate,add,sub,scale} from './research/suspension-dynamics-3d.mjs';
import {patchTraction} from './research/moving-patch-traction.mjs';
import {uprightGeometry,evaluateUpright,uprightInvariants,uprightStep} from './research/moving-17-upright.mjs';
const Z=n=>Array(n).fill(0),mag=x=>Math.hypot(...x),unit=x=>scale(x,1/mag(x));
const quat=(a,t)=>[...scale(unit(a),Math.sin(t/2)),Math.cos(t/2)];
const patch={mu:1.1,viscosity:1500,length:.15,width:.19,nx:7,ny:5};
const make=()=>({mass:1120,inertia:[1800,2100,500],gravity:[0,-9.81,0],road:{n:[0,1,0],height:0},diagnosticPatch:patch,
 engine:{axis:[0,0,1],Ia:.28,Ip:.14},wheels:[1,-1].flatMap(f=>[1,-1].map(side=>({base:[side*.76,-.24,f*1.25],guide:[-side*.08,-1,f*.04],mass:45,k:34000,c:2500,rest:.09,radius:.3,tireK:220000,hcAlpha:1800/(220000*.015),camber:side*.02,gain:side*1.5,Iu:.35,Ia:1.2,Ip:.6})))});
const state=(height,q,s,steer,v)=>[0,height,0,...q,...s,...Z(5),...steer,...v,0,0];
let configs=0,cases=0,steps=0,maxWork=0,maxWrench=0,maxCap=0,maxCov=0,maxSpinError=0,maxRateP=0,maxRateL=0,maxRatePower=0,maxEnergy=0;
// Isolated patch: independent analytic result for linear, unsaturated
// translation and twist. Discrete pressure-weighted second moment.
const moment2=(n,L)=>{let S=0,W=0;for(let i=0;i<n;i++){const t=(i+.5)/n,w=t*(1-t);S+=w*(L*(t-.5))**2;W+=w;}return S/W;};
const polar=moment2(patch.nx,patch.length)+moment2(patch.ny,patch.width);
const J=Array.from({length:3},(_,i)=>Array.from({length:6},(_,j)=>i===j?1:0));
const G=Array.from({length:3},(_,i)=>Array.from({length:6},(_,j)=>i+3===j?1:0));
for(const vx of [-2,0,2])for(const vz of [-1,0,1])for(const spin of [-3,0,3]){
 const v=[vx,0,vz,0,spin,0],args={...patch,normal:[0,1,0],axle:[1,0,0],contact:{J},angularJ:G,v,load:1e5};
 const o=patchTraction(args),F=[-patch.viscosity*vx,0,-patch.viscosity*vz],M=[0,-patch.viscosity*spin*polar,0],D=patch.viscosity*(vx*vx+vz*vz+spin*spin*polar);
 assert.ok(mag(sub(o.F,F))<1e-9&&mag(sub(o.moment,M))<1e-9&&Math.abs(o.loss-D)<1e-8);
 maxSpinError=Math.max(maxSpinError,mag(sub(o.moment,M)));
 const zero=patchTraction({...args,load:0});assert.equal(mag(zero.F)+mag(zero.moment)+zero.loss,0);
 configs++;
}
for(const roll of [-.1,0,.1])for(const steer of [-.2,0,.2])for(const speed of [-10,0,10]){
 const p=make(),v=[1,-.3,speed,.6,-.4,.2,.2,-.3,.1,.25,600,80,-40,100,70,1.5,-1.1],y=state(.48,quat([0,0,1],roll),[.02,.08,.04,.06],[steer,-steer],v),g=uprightGeometry(p,y);
 for(const a of g.wheels){
  const c=a.contact,o=c.patch;
  const work=Math.abs(dot(o.Q,v)+o.loss),Q=add(transposeMul(c.J,o.F),transposeMul(a.rotor.J,o.moment)),err=mag(sub(Q,o.Q));
  assert.ok(work<1e-8&&err<1e-8&&o.loss>=0&&mag(o.F)<=patch.mu*c.N+1e-8&&o.maxRatio<=1+1e-12);
  maxWork=Math.max(maxWork,work);maxWrench=Math.max(maxWrench,err);maxCap=Math.max(maxCap,o.maxRatio);
  const R=x=>rotate(quat([1,2,3],.7),x),rJ=B=>{const columns=B[0].map((_,j)=>R(B.map(r=>r[j])));return B.map((_,i)=>columns.map(a=>a[i]));};
  const z=patchTraction({...patch,normal:R(p.road.n),axle:R(a.axle),contact:{J:rJ(c.J)},angularJ:rJ(a.rotor.J),v,load:c.N});
  const cov=Math.max(mag(sub(z.F,R(o.F))),mag(sub(z.moment,R(o.moment))),mag(sub(z.Q,o.Q)),Math.abs(z.loss-o.loss));
  assert.ok(cov<1e-8);maxCov=Math.max(maxCov,cov);
 }
 configs++;
}
// Coupled 17-velocity reference: tangent traction, normal force, steering,
// rotor torques and moving inertia. Instantaneous physical wrench audit
// plus integrated storage/dissipation, not a handling test.
for(const speed of [-8,8])for(const dt of [.001,.0005,.00025]){
 const p=make(),v=[.5,-.2,speed,.2,-.15,.1,.05,-.1,.03,.08,150,...Array(4).fill(speed/.3),.1,-.1],T=[90,-15,10,-20,15,4,-4];
 let y=state(.56,quat([0,0,1],.035),[.02,.02,.03,.03],[.08,-.05],v),initial=uprightInvariants(p,y),error=0,loaded=false,loss=0;
 for(let i=0;i<Math.round(.08/dt);i++){
  y=uprightStep(p,y,dt,T);
  const o=uprightInvariants(p,y),a=evaluateUpright(p,y,T),g=uprightGeometry(p,y);
  assert.ok(a.forceResidual<1e-8&&a.PdotError<1e-7&&a.LdotError<1e-7&&Math.abs(a.powerResidual)<1e-7);
  assert.ok(g.wheels.every(w=>w.contact.patch.loss>=0));
  loaded ||= g.wheels.some(w=>w.contact.N>0);
  error=Math.max(error,Math.abs(o.E+o.loss-o.work-initial.E));loss=o.loss;
  maxRateP=Math.max(maxRateP,a.PdotError);maxRateL=Math.max(maxRateL,a.LdotError);maxRatePower=Math.max(maxRatePower,Math.abs(a.powerResidual));steps++;
 }
 assert.ok(loaded&&loss>0&&error<2,JSON.stringify({speed,dt,error,loss}));
 maxEnergy=Math.max(maxEnergy,error);cases++;console.log(JSON.stringify({case:'movingPatchRun',speed,dt,error,loss}));
}
console.log(JSON.stringify({case:'movingPatchTraction',configs,cases,steps,maxWork,maxWrench,maxCap,maxCov,maxSpinError,maxRateP,maxRateL,maxRatePower,maxEnergy}));
console.log('PASS diagnostic moving patch wrench and tangent dissipation');
