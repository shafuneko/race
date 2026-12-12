import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {dot,cross,mul} from './research/suspension-jacobian.mjs';
import {makeSystem} from './research/frozen-3d-coupling.mjs';
import {affineStorage,coupledAffineStep} from './research/affine-3d-coupling.mjs';
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
const mass=1120,mu=45,g=9.81,k=34000,kt=220000,R=.3,rest=.12;
const sEq=rest-mass*g/(4*k),dEq=(mass+4*mu)*g/(4*kt);
function make(bank,steer){
 const n=[-Math.sin(bank),Math.cos(bank),0],lat=[Math.cos(bank),Math.sin(bank),0];
 const wheels=[1,-1].flatMap(front=>[1,-1].map(side=>({
  center:[side*.76,-.24-sEq,front*1.25],axis:[0,-1,0],n,
  fwd:add(scale([0,0,1],Math.cos(front===1?steer:0)),scale(lat,Math.sin(front===1?steer:0))),
  R,I:1.2,mass:mu,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16,auditEnergy:process.argv[4]==='energy'}))
 })));
 const sys=makeSystem({mass,inertiaWorld:[[1800,0,0],[0,2100,0],[0,0,500]],wheels,engineAxis:[1,0,0],engineI:.28});
 const external=[0,-mass*g,0,0,0,0,0,0,0,0,0,0,0,0,0];
 for(let i=0;i<4;i++){const a=wheels[i],G=[0,-mu*g,0],M=cross(a.center,G);for(let j=0;j<3;j++){external[j]+=G[j];external[3+j]+=M[j];}external[6+i]+=dot(a.axis,G);}
 return {sys,external};
}
const normalLaw=process.argv[2]||'clip';assert.ok(['clip','stateKV','hc'].includes(normalLaw));
const treadMode=process.argv[3]||'relative';assert.ok(['relative','absolute'].includes(treadMode));
const energyAudit=process.argv[4]==='energy';if(energyAudit)assert.ok(['stateKV','hc'].includes(normalLaw));
const initialize=s=>normalLaw==='stateKV'?{...s,normalDeflection:s.depth.map(d=>Math.max(0,d))}:s;
const params=()=>Array.from({length:4},(_,i)=>({tireK:kt,tireC:1800,hcAlpha:1800/(kt*.015),springK:k,springC:2500,rest,mu:i===1?.6:1.1}));
let cases=0,steps=0,maxEnergy=0,maxResidual=0,maxFriction=0,maxIter=0,maxStatic=0,maxLoad=0,airborne=0,recontact=0;
const ledgerNames=['normalDamping','springDamping','carcassDamping','rotorFriction','plastic','outflow','brushTemporal','brushUpwind','carcassTemporal','kineticTemporal','springTemporal','normalTemporal','gapWork'];
let maxTwoSided=0,maxCumulative=0;
const noLinks=drivetrainLinks({gear:0,split:0,clutch:0,center:0,front:0,rear:0,brakes:[0,0,0,0]});
{
 const {sys,external}=make(0,0),parameters=params(),state=initialize({v:Array(15).fill(0),depth:Array(4).fill(dEq),travel:Array(4).fill(sEq)});
 const o=coupledAffineStep(sys,state,{dt:.001,parameters,torque:[0,0,0,0,0],links:noLinks,external,normalLaw,treadMode});
 maxStatic=Math.hypot(...o.v);assert.ok(maxStatic<1e-9);assert.ok(o.loads.every(N=>Math.abs(N-(mass+4*mu)*g/4)<1e-7));cases++;
}
for(const dt of [.0005,.001,.002])for(const bank of [0,.1])for(const scenario of ['landing','driveBrake','rollUnload']){
 const {sys,external}=make(bank,scenario==='driveBrake'?.12:0),parameters=params();
 const speed=scenario==='driveBrake'?10:0,v=Array(15).fill(0);
 v[2]=speed;v[10]=scenario==='driveBrake'?180:0;for(let i=0;i<4;i++)v[11+i]=speed/R;
 if(scenario==='landing')v[1]=-1;
 if(scenario==='rollUnload'){v[3]=.3;v[5]=.5;v[6]=.25;}
 let state={v,depth:Array(4).fill(scenario==='landing'?-.015:dEq),travel:Array(4).fill(sEq)};
 if(scenario==='rollUnload')state.depth[0]=-.01;
 state=initialize(state);
 const initial=affineStorage(sys,state,parameters);let work=0,loss=0,fullBalance=0,ledger=Object.fromEntries(ledgerNames.map(k=>[k,0])),wasAir=state.depth.map(d=>d<=0),peak=0;
 for(let i=0;i<Math.round(.12/dt);i++){
  const t=i*dt,drive=scenario==='driveBrake',torque=[drive?(t<.06?140:-40):0,0,0,0,0];
  const links=drive?drivetrainLinks({gear:6,split:.4,clutch:300,center:100,front:80,rear:100,brakes:t>.08?[400,400,650,650]:[0,0,0,0]}):noLinks;
  const old=affineStorage(sys,state,parameters),o=coupledAffineStep(sys,state,{dt,parameters,torque,links,external,normalLaw,treadMode});
  for(let j=0;j<4;j++){
   const p=parameters[j],a=sys.contacts[j],q=o.tire[j],N=o.loads[j],vn=dot(a.n,mul(a.full,o.v));
   const u=mul(a.full,o.v);
   assert.ok(Math.abs(q.kinematics.slipX+dot(a.fwd,u))<1e-10&&Math.abs(q.kinematics.slipY+dot(a.axle,u))<1e-10);
   assert.ok(Math.abs(q.kinematics.tread-a.R*(o.v[11+j]+(treadMode==='absolute'?dot(a.axle,o.v.slice(3,6)):0)))<1e-10);
   assert.ok(N>=0&&q.normalLoss>=-1e-9&&q.springLoss>=0);
   assert.ok(Math.abs(o.depth[j]-(state.depth[j]-dt*vn))<1e-12);
   if(normalLaw==='clip')assert.ok(Math.abs(N-(o.depth[j]>0?Math.max(0,p.tireK*o.depth[j]-p.tireC*vn):0))<1e-8);
   else if(normalLaw==='hc'){
    const d0=state.depth[j],d=o.depth[j],elastic=p.tireK*Math.max(0,d);
    assert.ok(Math.abs(N-elastic*Math.max(0,1-p.hcAlpha*vn))<1e-8);
    const balance=.5*p.tireK*(Math.max(0,d)**2-Math.max(0,d0)**2)+dt*q.normalLoss+q.normalNumerical+dt*N*vn;
    assert.ok(Math.abs(balance)<1e-8&&q.normalNumerical>=-1e-10&&q.normalGapWork===0);
   }else {
    const d0=state.normalDeflection[j],d=o.normalDeflection[j],rate=(d-d0)/dt;
    assert.ok(d>=Math.max(0,o.depth[j])-1e-12&&Math.abs(N-(p.tireK*d+p.tireC*rate))<1e-8);
    const balance=.5*p.tireK*(d*d-d0*d0)+dt*q.normalLoss+q.normalNumerical+q.normalGapWork+dt*N*vn;
    assert.ok(Math.abs(balance)<1e-8&&q.normalNumerical>=0&&q.normalGapWork>=-1e-9);
   }
   assert.ok(Math.hypot(q.fx,q.fy)<=p.mu*N+1e-6);
   if(N===0){assert.equal(Math.hypot(q.fx,q.fy),0);airborne++;}else if(wasAir[j])recontact++;
   wasAir[j]=N===0;peak=Math.max(peak,N);
  }
  assert.ok(o.impulses.every(r=>Math.abs(r.lambda)<=r.cap+1e-12&&r.lambda*r.slip>=-1e-8));
  const defect=affineStorage(sys,o,parameters)-old+o.loss-o.externalWork;
  assert.ok(defect<1e-6,'affine energy '+JSON.stringify({dt,bank,scenario,t,defect}));
  assert.ok(o.residual<1e-9&&o.frictionResidual<1e-10&&o.v.every(Number.isFinite));
  if(energyAudit){
   const dv=o.v.map((x,j)=>x-state.v[j]);
   const terms=Object.fromEntries(ledgerNames.map(k=>[k,0]));
   terms.kineticTemporal=.5*dot(dv,mul(sys.M,dv));
   terms.rotorFriction=o.impulses.reduce((s,r)=>s+r.lambda*r.slip,0);
   for(let j=0;j<4;j++){
    const q=o.tire[j],p=parameters[j],a=q.energyAudit;
    assert.ok(a,'missing brush audit');
    terms.normalDamping+=dt*q.normalLoss;terms.springDamping+=dt*q.springLoss;terms.carcassDamping+=dt*q.viscousPower;
    terms.plastic+=a.plastic;terms.outflow+=a.outflow;terms.brushTemporal+=a.temporal;terms.brushUpwind+=a.upwind;terms.carcassTemporal+=a.carcassTemporal;
    terms.springTemporal+=.5*p.springK*(o.travel[j]-state.travel[j])**2;terms.normalTemporal+=q.normalNumerical;terms.gapWork+=q.normalGapWork;
   }
   for(const key of ledgerNames){assert.ok(Number.isFinite(terms[key])&&terms[key]>=-1e-8,key);ledger[key]+=terms[key];}
   const balance=affineStorage(sys,o,parameters)-old+ledgerNames.reduce((s,k)=>s+terms[k],0)-o.externalWork;
   assert.ok(Math.abs(balance)<1e-6,'two sided '+JSON.stringify({dt,bank,scenario,t,balance,terms}));
   fullBalance+=balance;maxTwoSided=Math.max(maxTwoSided,Math.abs(balance));
  }
  work+=o.externalWork;loss+=o.loss;maxEnergy=Math.max(maxEnergy,defect);maxResidual=Math.max(maxResidual,o.residual);maxFriction=Math.max(maxFriction,o.frictionResidual);maxIter=Math.max(maxIter,o.iterations);
  state=o;steps++;
 }
 assert.ok(affineStorage(sys,state,parameters)-initial+loss-work<1e-5);
 if(energyAudit){
  const cumulative=affineStorage(sys,state,parameters)-initial+ledgerNames.reduce((s,k)=>s+ledger[k],0)-work;
  assert.ok(Math.abs(cumulative)<1e-5&&Math.abs(cumulative-fullBalance)<1e-8);
  maxCumulative=Math.max(maxCumulative,Math.abs(cumulative));
  console.log(JSON.stringify({case:'affineEnergyLedger',normalLaw,treadMode,dt,bank,scenario,...ledger,cumulative}));
 }
 assert.ok(peak>0);maxLoad=Math.max(maxLoad,peak);cases++;
 console.log(JSON.stringify({case:'affine3DRun',dt,bank,scenario,peak,finalLoads:state.loads}));
}
assert.ok(airborne>0&&recontact>0);
console.log(JSON.stringify({case:'affine15',normalLaw,treadMode,cases,steps,maxEnergy,maxResidual,maxFriction,maxIter,maxStatic,maxLoad,airborne,recontact}));
if(energyAudit)console.log(JSON.stringify({case:'affineEnergyIdentity',normalLaw,treadMode,cases,steps,maxTwoSided,maxCumulative}));
console.log('PASS affine 15 velocity coupling with implicit compliant normal loads');
