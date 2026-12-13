// Globalized good Broyden with a finite-difference Newton rebuild on
// stagnation. The caller checks the original equations for acceptance.
import {dot,mul} from './suspension-jacobian.mjs';
import {sub,scale} from './suspension-dynamics-3d.mjs';
import {solveDense} from './solve-dense.mjs';

export class ImplicitConvergenceError extends Error {}

export function implicitRoot(evaluate,start,weights,{method='broyden',maxIterations=50}={}){
  if(!['broyden','newton'].includes(method)||!Number.isInteger(maxIterations)||maxIterations<1)
    throw Error('invalid root options');
  let evaluations=0,rebuilds=0;
  const trial=v=>{
    evaluations++;
    const a=evaluate(v),r=a.defect.map((x,i)=>x*weights[i]);
    const norm=Math.hypot(...r);
    if(!Number.isFinite(norm))throw Error('nonfinite implicit residual');
    return {...a,v,r,norm};
  };
  const n=start.length;
  let a=trial(start),J=start.map((_,i)=>start.map((_,j)=>+(i===j)));
  const search=direction=>{
    if(!direction)return null;
    for(let j=0;j<14;j++){
      const b=trial(a.v.map((x,i)=>x+2**(-j)*direction[i]/weights[i]));
      if(b.accepted||b.norm<a.norm)return b;
    }
    return null;
  };
  for(let iterations=0;iterations<=maxIterations;iterations++){
    if(a.accepted)return {...a,iterations,evaluations,rebuilds};
    if(iterations===maxIterations)break;
    let b=null;
    if(method==='broyden')b=search(solveDense(J,scale(a.r,-1)));
    if(!b){
      rebuilds++;
      for(let j=0;j<n;j++){
        const h=Math.sqrt(Number.EPSILON)*Math.max(1,Math.abs(a.v[j]));
        const v=a.v.slice();v[j]+=h;
        const q=trial(v);
        for(let i=0;i<n;i++)J[i][j]=(q.r[i]-a.r[i])/(h*weights[j]);
      }
      b=search(solveDense(J,scale(a.r,-1)))??search(scale(a.r,-1));
    }
    if(!b)break;
    if(method==='broyden'&&!b.accepted){
      const s=sub(b.v,a.v).map((x,i)=>x*weights[i]);
      const error=sub(sub(b.r,a.r),mul(J,s)),ss=dot(s,s);
      if(ss>0)for(let i=0;i<n;i++)for(let j=0;j<n;j++)J[i][j]+=error[i]*s[j]/ss;
    }
    a=b;
  }
  throw new ImplicitConvergenceError('implicit step did not converge: '+JSON.stringify({
    evaluations,rebuilds,residual:a.residual,frictionResidual:a.frictionResidual,norm:a.norm
  }));
}
