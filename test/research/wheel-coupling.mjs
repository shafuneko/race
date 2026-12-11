// Research only: implicit wheel spin and R5 carcass/brush at a prescribed contact velocity.
// All trials begin from the same state. Brake is Coulomb: zero speed is allowed.
export function coupledWheelStep(b,{dt,Vx,Vy,R,I,omega,T,B,D}){
 const x=b.brush.x.slice(),y=b.brush.y.slice(),z=b.brush.z.slice();
 const qx=b.qx,qy=b.qy,ux=b.lastUx,uy=b.lastUy,fallbacks=b.fallbacks;
 const restore=()=>{b.brush.x.set(x);b.brush.y.set(y);b.brush.z.set(z);b.qx=qx;b.qy=qy;b.lastUx=ux;b.lastUy=uy;b.fallbacks=fallbacks;};
 const prox=(v,a)=>Math.sign(v)*Math.max(0,Math.abs(v)-a);
 const free=omega+dt*T/I,limit=dt*B/I;
 let evaluations=0;
 function evalAt(w){restore();const o=b.step(dt,Vx,Vy,R*w,D);evaluations++;
  const pre=free-dt*R*o.fx/I,p=prox(pre,limit);
  return {w,o,g:w-p,pre};
 }
 // Since |Fx|<=D, a root lies between these extrema. No ground-speed clamp.
 let lo=prox(free-dt*R*D/I,limit)-1e-10,hi=prox(free+dt*R*D/I,limit)+1e-10;
 let a=evalAt(lo),c=evalAt(hi);
 if(a.g>1e-10||c.g< -1e-10){restore();throw Error('wheel root not bracketed');}
 for(let i=0;i<60;i++){
  // Safeguarded secant; bisection guarantees bracket shrinkage.
  const width=hi-lo,sec=hi-c.g*width/(c.g-a.g);
  const w=sec>lo+.1*width&&sec<hi-.1*width?sec:(lo+hi)*.5;
  const p=evalAt(w);
  if(Math.abs(p.g)<1e-10){
   const brakeTorque=(p.pre-p.w)*I/dt;
   return {...p.o,omega:p.w,brakeTorque,evaluations,angularResidual:I*p.g};
  }
  if(p.g>0){hi=w;c=p;}else{lo=w;a=p;}
 }
 restore();throw Error('wheel coupling did not converge');
}
