import assert from 'node:assert/strict';
import {dot,cross,transposeMul} from './research/suspension-jacobian.mjs';
import {add,sub,scale} from './research/suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightInvariants} from './research/moving-17-upright.mjs';
import {brushPatch,freshHistory,historyEnergy,patchRows,advancePatch} from './research/moving-history-patch.mjs';
import {carcassPatch,freshCarcass,totalPatchEnergy,advanceCarcass} from './research/moving-patch-carcass.mjs';
import {splitHistoryStep} from './research/moving-17-history-impulse.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
const Z=n=>Array(n).fill(0),mag=x=>Math.hypot(...x);
let cases=0,steps=0,maxLocal=0,maxWork=0,maxWrench=0,maxParity=0,maxCap=0,maxImpulse=0,maxTrajectory=0,maxResidual=0,maxIterations=0,maxInterface=0,maxInterfaceWork=0;
// Exact parity with the existing one-dimensional law when width and twist
// do not affect the source. ny=1 pressure normalization cancels its factor.
for(const tread of [-30,-1,0,1,30])for(const dt of [.0005,.001,.002]){
 const p=brushPatch({nx:16,ny:1,mu:1}),b=new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16,auditEnergy:true});
 let h=freshHistory(p);
 const geom={fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,angularJ:[[0,0,1],[0,0,0],[0,0,0]],rows:Array.from({length:p.n},()=>({r:[0,0,0],x:[1,0,-1],y:[0,1,0]}))};
 for(let j=0;j<100;j++){
  const vx=tread+.4*Math.sin(j*.2),vy=.3*Math.cos(j*.1),load=j>=40&&j<50?0:3500,v=[vx,vy,tread];
  const o=advancePatch(p,h,geom,v,load,dt),a=b.step(dt,vx,vy,tread,load);
  const e=Math.max(Math.abs(o.F[2]-a.fx),Math.abs(o.F[0]-a.fy),Math.abs(o.energy-a.energy),...o.history.x.map((x,i)=>Math.abs(x-b.x[i])),...o.history.y.map((x,i)=>Math.abs(x-b.y[i])),...o.history.z.map((x,i)=>Math.abs(x-b.z[i])));
  assert.ok(e<1e-8&&Math.abs(o.balance)<1e-9);maxParity=Math.max(maxParity,e);h=o.history;steps++;
 }
 cases++;
}
const make=()=>({mass:1120,inertia:[1800,2100,500],gravity:[0,-9.81,0],road:{n:[0,1,0],height:0},
 engine:{axis:[0,0,1],Ia:.28,Ip:.14},wheels:[1,-1].flatMap(f=>[1,-1].map(side=>({base:[side*.76,-.24,f*1.25],guide:[-side*.08,-1,f*.04],mass:45,k:34000,c:2500,rest:.09,radius:.3,tireK:220000,hcAlpha:1800/(220000*.015),camber:side*.02,gain:side*1.5,Iu:.35,Ia:1.2,Ip:.6})))});
const state=speed=>[0,.56,0,0,0,Math.sin(.02),Math.cos(.02),.02,.03,.04,.05,...Z(5),.08,-.05,.5,-.2,speed,.2,-.15,.1,.05,-.1,.03,.08,150,...[1,.8,1.1,.9].map(k=>k*speed/.3),.1,-.1,0,0];
const total=(p,y,patches,h)=>uprightInvariants(p,y).E+patches.reduce((s,a,i)=>s+totalPatchEnergy(a,h[i]),0);
for(const speed of process.env.SPEED?[Number(process.env.SPEED)]:[-8,8])for(const dt of process.env.DT?[Number(process.env.DT)]:[.0005,.001,.002])for(const split of process.env.AWD_ONLY?[.4]:[0,.4,1]){
 const p=make(),patches=Array.from({length:4},()=>carcassPatch(brushPatch({nx:Number(process.env.NX||8),ny:3,transport:process.env.TRANSPORT||'upwind',substeps:Number(process.env.SUBSTEPS||1)})));let h=patches.map(p=>freshCarcass(freshHistory(p))),y=state(speed),initial=total(p,y,patches,h),maxE=0;
 const losses={shaftPhysical:0,kineticNumerical:0,plastic:0,temporal:0,upwind:0,outflow:0,carcassDamping:0,carcassTemporal:0,remap:0,limiter:0};
 for(let j=0;j<Math.round(.04/dt);j++){
  const t=j*dt,T=[t<.02?90:-20,0,0,0,0,4,-4],links=drivetrainLinks({gear:speed>0?6:-6,split,clutch:300,center:120,front:80,rear:100,brakes:t>=.02?[400,450,650,700]:[0,0,0,0]});
  const old=JSON.stringify({y,h}),o=splitHistoryStep(p,y,patches,h,links,dt,T),v=o.state.slice(18,35),g=uprightGeometry(p,o.state);
  assert.equal(JSON.stringify({y,h}),old);
  assert.ok(Math.abs(o.balance)<1e-6&&o.residual<1e-9&&o.frictionResidual<1e-10);
  maxImpulse=Math.max(maxImpulse,Math.abs(o.balance));maxResidual=Math.max(maxResidual,o.residual);maxIterations=Math.max(maxIterations,o.iterations);
  for(let i=0;i<4;i++){
   const a=o.tire[i],w=g.wheels[i],Q=add(transposeMul(w.contact.J,a.F),transposeMul(w.rotor.J,a.moment)),work=Math.abs(dt*dot(a.Q,v)+a.work),wrench=mag(sub(Q,a.Q));
   assert.ok(Math.abs(a.balance)<1e-8&&work<1e-8&&wrench<1e-8&&a.maxCap<1e-8&&a.plastic>=-1e-10&&a.upwind>=0&&a.temporal>=0&&a.outflow>=0);
   assert.ok(a.interfaceResidual<1e-8&&a.history.z.every(z=>z>=0&&z<=1+1e-12));
   maxInterface=Math.max(maxInterface,a.interfaceResidual);maxInterfaceWork=Math.max(maxInterfaceWork,Math.abs(a.interfaceWork));maxLocal=Math.max(maxLocal,Math.abs(a.balance));maxWork=Math.max(maxWork,work);maxWrench=Math.max(maxWrench,wrench);maxCap=Math.max(maxCap,a.maxCap);
  }
  for(const key of Object.keys(losses)){const term=key==='remap'||key==='limiter'?o.tire.reduce((s,t)=>s+(t[key]??0),0):o.terms[key];assert.ok(term>=-1e-8);losses[key]+=term;}
  y=o.state;h=o.histories;const e=Math.abs(total(p,y,patches,h)+y[36]-y[35]-initial);maxE=Math.max(maxE,e);steps++;
 }
 assert.ok(maxE<2&&losses.plastic>0&&losses.shaftPhysical>0,JSON.stringify({speed,dt,split,maxE,losses}));
 maxTrajectory=Math.max(maxTrajectory,maxE);cases++;
 console.log(JSON.stringify({case:'movingCarcassRun',speed,dt,split,maxE,finalV:y.slice(18,35),...losses}));
}
console.log(JSON.stringify({case:'movingCarcassImpulse',cases,steps,maxLocal,maxWork,maxWrench,maxParity,maxCap,maxImpulse,maxTrajectory,maxResidual,maxIterations,maxInterface,maxInterfaceWork}));
console.log('PASS moving carcass patch and coupled shaft impulse ledger');
