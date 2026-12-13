// Step doubling of the coupled mechanical system. Compare integrals
// over the same physical interval even when a shaft/contact event
// has split one trial. Only the accepted fine paths are committed.
import {gradientInterval17} from './moving-17-gradient.mjs';

function impulses(steps){
  const sums=Array.from({length:4},()=>Array(7).fill(0));
  for(const o of steps)for(const [i,t] of o.tire.entries()){
    const r=sums[i];
    for(let j=0;j<3;j++){
      r[j]+=o.dt*(o.wheels[i].contact.F[j]+t.F[j]);
      r[3+j]+=o.dt*t.moment[j];
    }
    r[6]+=t.plastic;
  }
  return sums;
}

export function resolvedInterval17(p,y,patches,h,links,dt,torque,options={}){
  const {accuracy,...solver}=options;
  const trial=(x,s,T)=>gradientInterval17(p,x,patches,s,links,T,torque,solver);
  if(accuracy===undefined)return trial(y,h,dt);
  const {force,moment,power,maxDepth=16}=accuracy;
  if(![force,moment,power].every(v=>Number.isFinite(v)&&v>0)||
     !Number.isSafeInteger(maxDepth)||maxDepth<0)throw Error('invalid mechanical accuracy');
  const steps=[],resolution={calls:0,splits:0,acceptedPairs:0,worst:0,accepted:0,smallest:dt};
  let rejected=0;
  // Errors refer to mean force [N], free moment [N m] and plastic
  // power [W] on EACH wheel. No assumption of a smooth crossing order.
  function integrate(x,s,T,level,coarse){
    const a=coarse??trial(x,s,T);
    const b=trial(x,s,T/2),c=trial(b.state,b.histories,T/2);
    resolution.calls+=coarse?2:3;
    const fine=impulses([...b.steps,...c.steps]),full=impulses(a.steps);
    let error=0;
    for(let i=0;i<4;i++){
      const e=full[i].map((q,j)=>(q-fine[i][j])/T);
      error=Math.max(error,Math.hypot(...e.slice(0,3))/force,
        Math.hypot(...e.slice(3,6))/moment,Math.abs(e[6])/power);
    }
    resolution.worst=Math.max(resolution.worst,error);
    if(error<=1){
      resolution.acceptedPairs++;
      resolution.accepted=Math.max(resolution.accepted,error);
      resolution.smallest=Math.min(resolution.smallest,T/2);
      rejected+=b.rejected+c.rejected;
      steps.push(...b.steps,...c.steps);
      return c;
    }
    if(level>=maxDepth)throw Error('unresolved mechanical accuracy');
    resolution.splits++;
    const left=integrate(x,s,T/2,level+1,b);
    // The first half has changed, so the old second half is invalid.
    return integrate(left.state,left.histories,T/2,level+1);
  }
  const next=integrate(y,h,dt,0);
  return {steps,rejected,state:next.state,histories:next.histories,resolution};
}
