// Planar rigid body + four tire histories + five-rotor drivetrain.
// Frozen geometry per step, prescribed normal capacities and actuator capacities.
// All accepted tire and rotor forces share one end-step velocity solution.
import {solveRotors} from './drivetrain-rotors.mjs';
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
export function coupledDrivetrainStep(wheels,{dt,m,J,vx,vy,yawRate,inertia,omega,torque,links,Fx=0,Fy=0,M=0,method='fixed'}){
 const snap=wheels.map(({b})=>({x:b.brush.x.slice(),y:b.brush.y.slice(),z:b.brush.z.slice(),qx:b.qx,qy:b.qy,ux:b.lastUx,uy:b.lastUy,fb:b.fallbacks}));
 const restore=()=>{for(let i=0;i<4;i++){const b=wheels[i].b,s=snap[i];b.brush.x.set(s.x);b.brush.y.set(s.y);b.brush.z.set(s.z);b.qx=s.qx;b.qy=s.qy;b.lastUx=s.ux;b.lastUy=s.uy;b.fallbacks=s.fb;}};
 const start=[vx,vy,yawRate,...solveRotors({dt,inertia,omega,torque,links}).omega];let evals=0;
 const weights=[1,1,1.25,.3,.3,.3,.3,.3];
 function evaluate(u){
   const v=u.slice(0,3),w=u.slice(3);
   restore();
   let sx=0,sy=0,sm=0;
   const contacts=wheels.map((a,i)=>{
    const c=Math.cos(a.angle),s=Math.sin(a.angle),px=v[0]-v[2]*a.y,py=v[1]+v[2]*a.x;
    const o=a.b.step(dt,c*px+s*py,-s*px+c*py,a.R*w[i+1],a.D);
    const x=c*o.fx-s*o.fy,y=s*o.fx+c*o.fy,mt=a.x*y-a.y*x;
    sx+=x;sy+=y;sm+=mt;evals++;
    return {...o,worldFx:x,worldFy:y,yawTorque:mt};
   });
   const loads=torque.map((t,i)=>i===0?t:t-wheels[i-1].R*contacts[i-1].fx);
   const rot=solveRotors({dt,inertia,omega,torque:loads,links});
   const nv=[vx+dt*(Fx+sx)/m,vy+dt*(Fy+sy)/m,yawRate+dt*(M+sm)/J];
   const linearResidual=Math.hypot(m*(v[0]-vx)-dt*(Fx+sx),m*(v[1]-vy)-dt*(Fy+sy));
   const yawResidual=J*(v[2]-yawRate)-dt*(M+sm);
   // Check reaction impulses at the actual trial velocities, not a different rotor solution.
   const rotorResidual=Math.hypot(...w.map((x,i)=>inertia[i]*(x-omega[i])-dt*loads[i]+rot.impulses.reduce((s,r)=>s+r.a[i]*r.lambda,0)));
   const impulses=rot.impulses.map(r=>({...r,slip:dot(r.a,w)}));
   const frictionResidual=Math.max(0,...impulses.map(r=>{
    const den=r.a.reduce((s,x,i)=>s+x*x/inertia[i],0);
    return Math.abs(Math.max(-r.cap,Math.min(r.cap,r.lambda+r.slip/den))-r.lambda);
   }));
   const target=[...nv,...rot.omega],res=u.map((x,i)=>(x-target[i])*weights[i]);
   return {u,target,res,norm:Math.hypot(...res),accepted:linearResidual<1e-9&&Math.abs(yawResidual)<1e-9&&rotorResidual<1e-9&&frictionResidual<1e-10,
    result:{vx:v[0],vy:v[1],yawRate:v[2],omega:w,contacts,impulses,linearResidual,yawResidual,rotorResidual,frictionResidual}};
 }
 try{
  let u=start;
  if(method==='fixed'){
   for(let k=1;k<=100;k++){
    const p=evaluate(u);if(p.accepted)return {...p.result,iterations:k,evals};
    u=p.target.map((x,i)=>i<3?x:u[i]+.7*(x-u[i]));
   }
  }else if(method==='newton'||method==='hybrid'){
   let p=evaluate(u),fixedIterations=0;
   if(method==='hybrid'){
    let best=p;
    for(let k=1;k<=8;k++){
     if(p.accepted)return {...p.result,iterations:k,evals,fixedIterations:k,newtonIterations:0};
     if(p.norm<best.norm)best=p;
     fixedIterations=k;
     if(k===8)break;
     p=evaluate(p.target.map((x,i)=>i<3?x:p.u[i]+.7*(x-p.u[i])));
    }
    // Restart from the lowest residual trial. Re-evaluate to commit its history.
    p=evaluate(best.u);
   }
   for(let k=1;k<=50;k++){
    if(p.accepted)return {...p.result,iterations:fixedIterations+k,evals,fixedIterations,newtonIterations:k};
    const A=Array.from({length:8},()=>Array(8).fill(0));
    for(let i=0;i<8;i++){
     const h=1e-5*Math.max(1,Math.abs(p.u[i])*weights[i]),q=p.u.slice();q[i]+=h/weights[i];
     const a=evaluate(q);for(let j=0;j<8;j++)A[j][i]=(a.res[j]-p.res[j])/h;
    }
    const d=solveDense(A,p.res.map(x=>-x));
    let next=null;
    // Newton or damped fixed-point descent. Neither changes the accepted law.
    for(const direction of [d,p.res.map(x=>-x)]){
     if(!direction)continue;
     for(let l=0;l<18;l++){
      const a=2**(-l),q=evaluate(p.u.map((x,i)=>x+a*direction[i]/weights[i]));
      if(q.accepted||q.norm<p.norm){next=q;break;}
     }
     if(next)break;
    }
    if(!next)break;
    p=next;
   }
   if(p.accepted)return {...p.result,iterations:fixedIterations+50,evals,fixedIterations,newtonIterations:50};
  }else throw Error('unknown solver method');
  throw Error('drivetrain/tire/body coupling did not converge: '+method);
 }catch(e){restore();throw e;}
}

// Partial-pivoted linear solve for the 8-dimensional scaled Newton increment.
// Singular numerical Jacobians trigger the residual-descent fallback.
function solveDense(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let k=0;k<n;k++){
  let p=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[p][k]))p=i;
  if(!Number.isFinite(M[p][k])||Math.abs(M[p][k])<1e-12)return null;
  [M[p],M[k]]=[M[k],M[p]];
  for(let i=k+1;i<n;i++){
   const a=M[i][k]/M[k][k];for(let j=k;j<=n;j++)M[i][j]-=a*M[k][j];
  }
 }
 const x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let a=M[i][n];for(let j=i+1;j<n;j++)a-=M[i][j]*x[j];x[i]=a/M[i][i];}
 return x.every(Number.isFinite)?x:null;
}
