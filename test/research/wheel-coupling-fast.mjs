// Research only: implicit wheel spin and R5 carcass/brush at a prescribed contact velocity.
// All trials begin from the same state. Brake is Coulomb: zero speed is allowed.
export function fastCoupledWheelStep(b,{dt,Vx,Vy,R,I,omega,T,B,D}){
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
 // The proximal brake law fixes the torque independently of the approximate root.
 // Do not convert numerical root residual into fictitious brake work.
 const finish=p=>{
  const brakeTorque=Math.max(-B,Math.min(B,p.pre*I/dt));
  const angularResidual=I*(p.w-omega)-dt*(T-R*p.o.fx-brakeTorque);
  return {...p.o,omega:p.w,brakeTorque,evaluations,angularResidual};
 };
 try {
 // Since |Fx|<=D, a root lies between these extrema. No ground-speed clamp.
 let lo=prox(free-dt*R*D/I,limit)-1e-10,hi=prox(free+dt*R*D/I,limit)+1e-10;
 // Solve exact sticking at zero first, when zero lies in the admissible interval.
 if(lo<=0&&hi>=0){const p=evalAt(0);if(p.g===0)return finish(p);}
 // Start near previous angular speed, use secant with a safeguarded bracket.
 // Evaluate the endpoints only on fallback: the force bound guarantees their signs.
 let p=evalAt(Math.max(lo,Math.min(hi,prox(free-dt*R*b.Kx*qx/I,limit))));
 let prev=null;
 for(let i=0;i<12;i++){
  if(Math.abs(p.g)<1e-10)return finish(p);
  if(p.g>0)hi=p.w;else lo=p.w;
  const slope=prev&&(p.w!==prev.w)?(p.g-prev.g)/(p.w-prev.w):1;
  const next=p.w-p.g/(Number.isFinite(slope)&&slope>0?slope:1);
  prev=p;
  p=evalAt(next>lo&&next<hi?next:(lo+hi)*.5);
 }
 if(Math.abs(p.g)<1e-10)return finish(p);
 // Bracketed fallback, no force clipping, no different constitutive law.
 let a=evalAt(lo),c=evalAt(hi);
 if(Math.abs(a.g)<1e-10)return finish(a);
 if(Math.abs(c.g)<1e-10)return finish(c);
 if(a.g>0||c.g<0){restore();throw Error('wheel root not bracketed');}
 for(let i=0;i<60;i++){
  const width=hi-lo,sec=hi-c.g*width/(c.g-a.g);
  const w=sec>lo+.1*width&&sec<hi-.1*width?sec:(lo+hi)*.5;
  p=evalAt(w);
  if(Math.abs(p.g)<1e-10)return finish(p);
  if(p.g>0){hi=w;c=p;}else{lo=w;a=p;}
 }
 throw Error('wheel coupling did not converge');
 }catch(e){restore();throw e;}
}
