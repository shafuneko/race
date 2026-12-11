import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {dot,add,scale,mul,norm,diag,frame,world,local,energy,rotation,normalRotation,tangentMap,transformHistory,stiffnessStorageChange} from './research/tire-frame-transport.mjs';
const sub=(a,b)=>add(a,scale(b,-1)),diff=(a,b)=>norm(sub(a,b));
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
const initial=frame([1,0,0],[0,1,0]),K=diag(180000,140000),C=diag(5000,3700),rad=Math.PI/180;
let cases=0,maxEnergy=0,maxPower=0,maxForce=0,maxWorld=0,maxRoundTrip=0,maxNormal=0,maxNaiveEnergy=0,maxMaterialDifference=0,maxBrushEnergy=0,maxBrushPower=0,maxBrushForce=0;
const audit=(Q,h,A,B,rot)=>{
 const z=transformHistory(Q,h);
 const e=Math.abs(energy(h.K,h.q)-energy(z.K,z.q)),p=Math.abs(dot(h.f,h.u)-dot(z.f,z.u));
 const f=diff(mul(z.K,z.q),z.f),w=diff(world(B,z.q),rot(world(A,h.q)));
 maxEnergy=Math.max(maxEnergy,e);maxPower=Math.max(maxPower,p);maxForce=Math.max(maxForce,f);maxWorld=Math.max(maxWorld,w);
 assert.ok(e<1e-10&&p<1e-9&&f<1e-8&&w<1e-12);
 close(dot(h.u,mul(h.C,h.u)),dot(z.u,mul(z.C,z.u)),1e-9);close(norm(h.f),norm(z.f),1e-8);assert.equal(z.z,h.z);
 return z;
};
for(const axis of [[1,0,0],[0,1,0],[Math.SQRT1_2,Math.SQRT1_2,0]])for(const tilt of [-70,-10,0,10,70])for(const spin of [-170,-90,-30,0,30,90,170])for(const q of [[.01,0],[.006,-.012],[0,.015]]){
 const tiltR=rotation(axis,tilt*rad),A=frame(tiltR(initial.e1),tiltR(initial.e2));
 const turn=rotation(A.n,spin*rad),B=frame(turn(A.e1),turn(A.e2));
 const h={K,C,q,u:[.23,-.18],f:mul(K,q),z:.62};
 // Passive coordinate change: same physical state and same plane.
 const Q=tangentMap(A,B),z=audit(Q,h,A,B,v=>v);
 const back=transformHistory(tangentMap(B,A),z);
 maxRoundTrip=Math.max(maxRoundTrip,diff(back.q,h.q),diff(back.f,h.f));
 assert.ok(diff(back.q,h.q)<1e-12&&diff(back.f,h.f)<1e-8);
 // Counterexample: rotate only displacement components, leave anisotropic K diagonal.
 const naive=Math.abs(stiffnessStorageChange(z.q,z.K,K));maxNaiveEnergy=Math.max(maxNaiveEnergy,naive);
 // Normal-only parallel transport: explicitly specified shortest rotation.
 const normalR=normalRotation(initial.n,B.n);maxNormal=Math.max(maxNormal,diff(normalR(initial.n),B.n));
 assert.ok(diff(normalR(initial.n),B.n)<1e-12);
 const transported=audit(tangentMap(initial,B,normalR),h,initial,B,normalR);
 // Material co-rotation: maps the entire old wheel frame to the new one.
 const materialR=v=>turn(tiltR(v)),co=audit(tangentMap(initial,B,materialR),h,initial,B,materialR);
 maxMaterialDifference=Math.max(maxMaterialDifference,diff(world(B,co.q),world(B,transported.q)));
 assert.ok(diff(co.q,h.q)<1e-12);
 cases++;
}
assert.equal(cases,315);assert.ok(maxNaiveEnergy>1&&maxMaterialDifference>.01);
assert.throws(()=>normalRotation([0,0,1],[0,0,-1]),/antipodal/);
assert.throws(()=>frame([2,0,0],[0,1,0]),/invalid/);
assert.throws(()=>tangentMap(initial,frame([1,0,0],[0,0,1])),/isometrically/);
// Exercise actual nonzero R5 brush/carcass histories. This is a passive
// representation audit of committed states, not evolution on a turning patch.
let brushSteps=0;
for(const dir of [-1,1])for(const dt of [.0005,.001,.002]){
 const b=new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
 for(let k=0;k<200;k++){
  const D=k>80&&k<100?0:3500,o=b.step(dt,dir*12,3,dir*(k<120?13:8),D);
  const R=rotation(initial.n,(k%37-18)*.13),B=frame(R(initial.e1),R(initial.e2)),Q=tangentMap(initial,B);
  const Kb=diag(b.brush.kx,b.brush.ky),Kc=diag(b.Kx,b.Ky),Cc=diag(b.Cx,b.Cy),Kb2=transformHistory(Q,{K:Kb,C:Kb,q:[0,0],u:[0,0],f:[0,0],z:1}).K;
  let storage=0,fx=0,fy=0;
  for(let i=0;i<b.brush.cells;i++){
   const f=mul(Q,[b.brush.x[i],b.brush.y[i]]),q=mul(Q,[b.brush.x[i]/b.brush.kx,b.brush.y[i]/b.brush.ky]);
   assert.ok(diff(mul(Kb2,q),f)<1e-8);
   storage+=energy(Kb2,q)/b.brush.cells;fx+=f[0]/b.brush.cells;fy+=f[1]/b.brush.cells;
  }
  const hc=transformHistory(Q,{K:Kc,C:Cc,q:[b.qx,b.qy],u:[o.ux,o.uy],f:[o.fx,o.fy],z:1});
  storage+=energy(hc.K,hc.q);
  const e=Math.abs(storage-b.energy()),p=Math.abs(dot(hc.u,mul(hc.C,hc.u))-o.viscousPower),f=diff([fx,fy],mul(Q,[o.fx,o.fy]));
  maxBrushEnergy=Math.max(maxBrushEnergy,e);maxBrushPower=Math.max(maxBrushPower,p);maxBrushForce=Math.max(maxBrushForce,f);
  assert.ok(e<1e-9&&p<1e-8&&f<1e-8);brushSteps++;
 }
}
console.log(JSON.stringify({case:'tireFrameTransport',cases,brushSteps,maxEnergy,maxPower,maxForce,maxWorld,maxRoundTrip,maxNormal,maxNaiveEnergy,maxMaterialDifference,maxBrushEnergy,maxBrushPower,maxBrushForce}));
console.log('PASS frame covariance, transported tensor storage and actual history representation');
