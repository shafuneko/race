// Lie split: smooth normal-only moving dynamics, then combined history
// patch/shaft implicit impulse at fixed endpoint configuration.
// Normal loads evaluated from the trial endpoint velocity at fixed q.
// Not a monolithic moving-geometry solution.
import {dot,mul,solveSPD} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightStep} from './moving-17-upright.mjs';
import {huntCrossley} from './normal-impact-hc.mjs';
import {patchRows} from './moving-history-patch.mjs';
import {advanceCarcass,totalPatchEnergy} from './moving-patch-carcass.mjs';
import {solveShaftMetric17} from './moving-17-shaft-impulse.mjs';
const Z=n=>Array(n).fill(0),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function historyImpulse17(p,y,patches,histories,links,dt){
 if(!p.road||p.diagnosticPatch)throw Error('history patch requires normal-only road');
 if(!Number.isFinite(dt)||dt<=0||patches.length!==4||histories.length!==4)throw Error('invalid history step');
 const {M,v:v0,wheels}=uprightGeometry(p,y),normal=p.road.n;
 const geoms=wheels.map((w,i)=>patchRows(patches[i],w,normal));
 let v=solveShaftMetric17(M,v0,links,dt).v;
 for(let k=1;k<=250;k++){
  const tire=wheels.map((w,i)=>{
   const vn=dot(normal,mul(w.contact.J,v)),load=huntCrossley({k:w.tireK,alpha:w.hcAlpha,d:w.contact.depth,u:-vn}).N;
   return {...advanceCarcass(patches[i],histories[i],geoms[i],v,load,dt),load};
  });
  const Q=tire.reduce((s,t)=>add(s,t.Q),Z(17));
  const s=solveShaftMetric17(M,add(v0,solveSPD(M,scale(Q,dt))),links,dt);
  const dv=sub(v,v0),mom=mul(M,dv);
  let eq=sub(mom,scale(Q,dt)),shaftPhysical=0,frictionResidual=0;
  const rows=s.rows.map(r=>({...r,slip:dot(r.a,v)}));
  for(const r of rows){
   eq=add(eq,scale(r.a,r.lambda));shaftPhysical+=r.lambda*r.slip;
   frictionResidual=Math.max(frictionResidual,Math.abs(clamp(r.lambda+r.slip/r.den,-r.cap,r.cap)-r.lambda));
  }
  const residual=Math.hypot(...eq);
  if(residual<1e-9&&frictionResidual<1e-10){
   const kineticNumerical=.5*dot(dv,mom),kineticChange=.5*(dot(v,mul(M,v))-dot(v0,mul(M,v0)));
   const terms={shaftPhysical,kineticNumerical,plastic:0,temporal:0,release:0,upwind:0,outflow:0,carcassDamping:0,carcassTemporal:0};
   for(const t of tire)for(const key of ['plastic','temporal','release','upwind','outflow','carcassDamping','carcassTemporal'])terms[key]+=t[key]??0;
   const loss=Object.values(terms).reduce((s,x)=>s+x,0),energyChange=tire.reduce((s,t,i)=>s+t.energy-totalPatchEnergy(patches[i],histories[i]),0);
   const state=y.slice();state.splice(18,17,...v);state[36]+=loss;
   return {state,histories:tire.map(t=>t.history),tire,rows,terms,residual,frictionResidual,iterations:k,balance:kineticChange+energyChange+loss};
  }
  v=add(v,scale(sub(s.v,v),.55));
 }
 throw Error('moving history impulse did not converge');
}
export function splitHistoryStep(p,y,patches,histories,links,dt,torque){
 const smooth=uprightStep(p,y,dt,torque);
 return {...historyImpulse17(p,smooth,patches,histories,links,dt),smooth};
}
