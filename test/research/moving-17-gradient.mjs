// Research comparison with the endpoint integrator. Discrete gradients
// for conservative mechanics, fully coupled averaged patch impulses and
// the original ENDPOINT shaft graph. See also the signed shaft work term.
import {dot,cross,mul,transposeMul,solveSPD} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
import {configuration,reduced,endpoint,massGradient,contacts,JointChartError} from './moving-17-discrete-geometry.mjs';
import {validateImplicit17} from './moving-17-implicit.mjs';
import {uprightGeometry,uprightInvariants} from './moving-17-upright.mjs';
import {patchRows} from './moving-history-patch.mjs';
import {advanceCarcass,totalPatchEnergy} from './moving-patch-carcass.mjs';
import {solveShaftMetric17} from './moving-17-shaft-impulse.mjs';
import {implicitRoot,ImplicitConvergenceError} from './implicit-root.mjs';

const zeros=n=>Array(n).fill(0);
// Floating-point bound gamma_k |M| |v| on each nonzero row dot product.
// The magnitude of the result alone can be tiny after cancellation.
function dotBound(row,v){
  let sum=0,k=0;
  for(let i=0;i<row.length;i++)if(row[i]!==0){
    sum+=Math.abs(row[i]*v[i]);k++;
  }
  const ku=k*(Number.EPSILON/2);
  return sum*ku/(1-ku);
}
function trial(p,y,patches,histories,links,dt,torque=zeros(7),options={}){
  validateImplicit17(p,y,patches,histories,links,dt,torque);
  const a=configuration(p,y.slice(7,18)),start=reduced(y,a);
  // Optional test rig: holonomic joints fixed at their initial angles.
  // Use the 15 free coordinates throughout the solve. Retain the last
  // two momentum equations as the (internal) joint reaction impulses.
  const fixed=p.fixedSteering===true,n=fixed?15:17;
  if(fixed&&start.v.slice(15).some(x=>x!==0))throw Error('incompatible fixed steering velocity');
  const continuous=patches.some(b=>b.resolution?.load==='continuous');
  const initial=continuous?uprightGeometry(p,y).wheels:null;
  const floor=a.M.map(row=>dotBound(row,start.v));
  const evaluate=active=>{
    const v=fixed?[...active,0,0]:active;
    const end=endpoint(p,a,start,v,dt),{b,u,mom}=end;
    const wheels=contacts(p,a,start,end);
    const final=continuous?uprightGeometry(p,end.state).wheels:null;
    const gradient=massGradient(a,b,start.v,v);
    const gyro=cross(u.slice(3,6),scale(add(start.mom.slice(3,6),mom.slice(3,6)),.5));
    const forces=[...scale(p.gravity,a.mass),...scale(gyro,-1),...scale(gradient,.5)];
    for(let j=0;j<7;j++)forces[10+j]+=torque[j];
    const terms={suspensionDamping:0,normalDamping:0,shaftEnd:0};
    const tire=wheels.map((w,i)=>{
      const c=w.contact,k=p.wheels[i],rate=u[6+i];
      const rows=patchRows(patches[i],w,p.road.n);
      if(patches[i].resolution?.load==='continuous'){
        rows.N0=initial[i].contact.N;
        rows.N1=final[i].contact.N;
      }
      const t=advanceCarcass(patches[i],histories[i],rows,u,c.N,dt,true);
      const Q=add(transposeMul(c.J,c.F),t.Q);
      for(let j=0;j<17;j++)forces[j]+=Q[j];
      forces[6+i]-=k.k*((a.s[i]+b.s[i])/2-k.rest)+k.c*rate;
      terms.suspensionDamping+=dt*k.c*rate*rate;
      terms.normalDamping+=dt*c.loss;
      return t;
    });
    const eq=sub(sub(mom,start.mom),scale(forces,dt));
    const steeringImpulse=eq.splice(n);
    // Pad the free metric by an uncoupled identity for the existing
    // shaft solver. All shaft covectors vanish on the two fixed joints.
    const metric=fixed?b.M.map((row,i)=>row.map((m,j)=>i<n&&j<n?m:+(i===j))):b.M;
    const shaft=solveShaftMetric17(metric,sub(v,solveSPD(metric,fixed?[...eq,0,0]:eq)),links,dt);
    const rows=shaft.rows.map(r=>({...r,initialSlip:dot(r.a,start.v),slip:dot(r.a,v),meanSlip:dot(r.a,u)}));
    let frictionResidual=0,shaftQuadrature=0;
    for(const r of rows){
      for(let j=0;j<n;j++)eq[j]+=r.lambda*r.a[j];
      const proj=Math.max(-r.cap,Math.min(r.cap,r.lambda+r.slip/r.den));
      frictionResidual=Math.max(frictionResidual,Math.abs(proj-r.lambda));
      terms.shaftEnd+=r.slip*r.lambda;
      shaftQuadrature+=(r.meanSlip-r.slip)*r.lambda;
    }
    const residual=Math.hypot(...eq);
    // Componentwise cancellation floor. A large spin impulse must not
    // relax the equations for the other coordinates or the shaft graph.
    const scaled=Math.hypot(...eq.map((x,j)=>x/Math.max(2e-11,floor[j]+dotBound(b.M[j],v))));
    const accepted=scaled<1&&frictionResidual<1e-11;
    return {end,wheels,tire,terms,rows,shaftQuadrature,residual,scaled,frictionResidual,accepted,steeringImpulse,
      defect:sub(active,shaft.v)};
  };
  const weights=a.M.map((r,j)=>Math.sqrt(r[j]));
  const root=implicitRoot(evaluate,start.v.slice(0,n),weights.slice(0,n),options);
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
    steeringImpulse:root.steeringImpulse,wheels,mid:end.u,residual,scaled:root.scaled,frictionResidual,
    iterations:root.iterations,evaluations:root.evaluations,rebuilds:root.rebuilds};
}

// Endpoint friction can do positive work against mean slip when an
// interval straddles a reversal. Reject that trial, keep the old history
// and resolve shorter coupled intervals. No impulse or speed correction.
// Callers must account for the actual substeps in convergence tests.
export function gradientInterval17(p,y,patches,histories,links,dt,torque=zeros(7),options={}){
  const steps=[],probes=options.shaftProbes??0;
  if(probes!==0&&(!Number.isSafeInteger(probes)||probes<2))throw Error('invalid shaft probes');
  const reasons={chart:0,root:0,contact:0,work:0,shaft:0};
  // Optional independent resolution check, even when BOTH endpoints
  // stick. Probe states are never committed. The sign tolerance is for
  // classifying events only, never applied to the mechanical state.
  const sign=s=>Math.abs(s)<1e-9?0:Math.sign(s);
  function hidden(o,y,h,T){
    if(!probes||!o.rows.some(r=>r.cap>0))return false;
    const last=o.rows.map(r=>sign(r.initialSlip)),changes=zeros(last.length);
    for(let i=0;i<probes;i++){
      const q=trial(p,y,patches,h,links,T/probes,torque,options);
      if(q.wheels.some(w=>w.contact.possibleContact))return true;
      for(const [j,r] of q.rows.entries()){
        if(!r.cap)continue;
        const s=sign(r.slip);
        if(s&&last[j]&&s!==last[j])changes[j]++;
        if(s)last[j]=s;
        if(r.lambda*r.meanSlip < -1e-10)return true;
        if(i===probes-1&&s!==sign(o.rows[j].slip))return true;
      }
      y=q.state;h=q.histories;
    }
    return o.rows.some((r,j)=>r.cap>0&&changes[j]!==+(sign(r.initialSlip)*sign(r.slip)<0));
  }
  let rejected=0,worstTrial=0,deepest=0;
  function integrate(y,h,T,depth){
    let o,reason;
    try{
      o=trial(p,y,patches,h,links,T,torque,options);
      const worst=Math.min(0,...o.rows.map(r=>r.lambda*r.meanSlip));
      worstTrial=Math.min(worstTrial,worst);
      if(worst < -1e-10)reason='work';
      else if(o.wheels.some(w=>w.contact.possibleContact))reason='contact';
      else if(hidden(o,y,h,T))reason='shaft';
    }catch(e){
      if(e instanceof JointChartError)reason='chart';
      else if(e instanceof ImplicitConvergenceError&&options.maxIterations===undefined)reason='root';
      else throw e;
    }
    if(reason){
      if(depth>=24)throw Error('unresolved gradient interval: '+reason);
      rejected++;reasons[reason]++;
      const a=integrate(y,h,T/2,depth+1);
      return integrate(a.state,a.histories,T/2,depth+1);
    }
    deepest=Math.max(deepest,depth);
    steps.push(o);
    return o;
  }
  const {state,histories:next}=integrate(y,histories,dt,0);
  return {state,histories:next,steps,rejected,worstTrial,deepest,reasons};
}
