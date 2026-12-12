// Research comparison with the endpoint integrator. Discrete gradients
// for conservative mechanics, fully coupled averaged patch impulses and
// the original ENDPOINT shaft graph. See also the signed shaft work term.
import {dot,cross,mul,transposeMul,solveSPD} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
import {configuration,reduced,endpoint,massGradient,contacts} from './moving-17-discrete-geometry.mjs';
import {validateImplicit17} from './moving-17-implicit.mjs';
import {uprightInvariants} from './moving-17-upright.mjs';
import {patchRows} from './moving-history-patch.mjs';
import {advanceCarcass,totalPatchEnergy} from './moving-patch-carcass.mjs';
import {solveShaftMetric17} from './moving-17-shaft-impulse.mjs';
import {implicitRoot} from './implicit-root.mjs';

const zeros=n=>Array(n).fill(0);
function trial(p,y,patches,histories,links,dt,torque=zeros(7),options={}){
  validateImplicit17(p,y,patches,histories,links,dt,torque);
  const a=configuration(p,y.slice(7,18)),start=reduced(y,a);
  const evaluate=v=>{
    const end=endpoint(p,a,start,v,dt),{b,u,mom}=end;
    const wheels=contacts(p,a,start,end);
    const gradient=massGradient(a,b,start.v,v);
    const gyro=cross(u.slice(3,6),scale(add(start.mom.slice(3,6),mom.slice(3,6)),.5));
    const forces=[...scale(p.gravity,a.mass),...scale(gyro,-1),...scale(gradient,.5)];
    for(let j=0;j<7;j++)forces[10+j]+=torque[j];
    const terms={suspensionDamping:0,normalDamping:0,shaftEnd:0};
    const tire=wheels.map((w,i)=>{
      const c=w.contact,k=p.wheels[i],rate=u[6+i];
      const rows=patchRows(patches[i],w,p.road.n);
      const t=advanceCarcass(patches[i],histories[i],rows,u,c.N,dt,true);
      const Q=add(transposeMul(c.J,c.F),t.Q);
      for(let j=0;j<17;j++)forces[j]+=Q[j];
      forces[6+i]-=k.k*((a.s[i]+b.s[i])/2-k.rest)+k.c*rate;
      terms.suspensionDamping+=dt*k.c*rate*rate;
      terms.normalDamping+=dt*c.loss;
      return t;
    });
    const eq=sub(sub(mom,start.mom),scale(forces,dt));
    const shaft=solveShaftMetric17(b.M,sub(v,solveSPD(b.M,eq)),links,dt);
    const rows=shaft.rows.map(r=>({...r,initialSlip:dot(r.a,start.v),slip:dot(r.a,v),meanSlip:dot(r.a,u)}));
    let frictionResidual=0,shaftQuadrature=0;
    for(const r of rows){
      for(let j=0;j<17;j++)eq[j]+=r.lambda*r.a[j];
      const proj=Math.max(-r.cap,Math.min(r.cap,r.lambda+r.slip/r.den));
      frictionResidual=Math.max(frictionResidual,Math.abs(proj-r.lambda));
      terms.shaftEnd+=r.slip*r.lambda;
      shaftQuadrature+=(r.meanSlip-r.slip)*r.lambda;
    }
    const residual=Math.hypot(...eq);
    const accepted=residual<2e-11&&frictionResidual<1e-11;
    return {end,wheels,tire,terms,rows,shaftQuadrature,residual,frictionResidual,accepted,defect:sub(v,shaft.v)};
  };
  const weights=a.M.map((r,j)=>Math.sqrt(r[j]));
  const root=implicitRoot(evaluate,start.v,weights,options);
  const {end,wheels,tire,terms,rows,shaftQuadrature,residual,frictionResidual}=root;
  for(const key of ['plastic','temporal','release','upwind','outflow','carcassDamping','carcassTemporal'])
    terms[key]=tire.reduce((s,t)=>s+(t[key]??0),0);
  const work=dt*dot(torque,end.u.slice(10));
  const loss=Object.values(terms).reduce((s,x)=>s+x,0)+shaftQuadrature;
  const state=[...end.state,y[35]+work,y[36]+loss];
  const dTire=tire.reduce((s,t,i)=>s+t.energy-totalPatchEnergy(patches[i],histories[i]),0);
  const balance=uprightInvariants(p,state).E-uprightInvariants(p,y).E+dTire+loss-work;
  if(!Number.isFinite(balance))throw Error('invalid gradient energy');
  return {dt,state,tire,histories:tire.map(t=>t.history),terms,rows,shaftQuadrature,work,loss,balance,
    wheels,mid:end.u,residual,frictionResidual,iterations:root.iterations,evaluations:root.evaluations,rebuilds:root.rebuilds};
}

// Endpoint friction can do positive work against mean slip when an
// interval straddles a reversal. Reject that trial, keep the old history
// and resolve shorter coupled intervals. No impulse or speed correction.
// Callers must account for the actual substeps in convergence tests.
export function gradientInterval17(p,y,patches,histories,links,dt,torque=zeros(7),options={}){
  const steps=[];
  let rejected=0,worstTrial=0,deepest=0;
  function integrate(y,h,T,depth){
    const o=trial(p,y,patches,h,links,T,torque,options);
    const worst=Math.min(0,...o.rows.map(r=>r.lambda*r.meanSlip));
    worstTrial=Math.min(worstTrial,worst);
    if(worst < -1e-10){
      if(depth>=24)throw Error('unresolved shaft work reversal');
      rejected++;
      const a=integrate(y,h,T/2,depth+1);
      return integrate(a.state,a.histories,T/2,depth+1);
    }
    deepest=Math.max(deepest,depth);
    steps.push(o);
    return o;
  }
  const {state,histories:next}=integrate(y,histories,dt,0);
  return {state,histories:next,steps,rejected,worstTrial,deepest};
}
