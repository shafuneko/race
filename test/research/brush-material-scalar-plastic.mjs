// Scalar material-coordinate elastic-perfectly-plastic benchmark.
// Constant local capacity, prescribed piecewise constant slip and transport.
// Not the anisotropic, pressure-varying, velocity-weakening production law.
const clamp=(x,D)=>Math.max(-D,Math.min(D,x));
const gauss=(lo,hi,f)=>{const m=(lo+hi)/2,h=(hi-lo)/2,a=h/Math.sqrt(3);return h*(f(m-a)+f(m+a));};
export class MaterialScalarPlasticBrush {
 constructor({length=.15,C,D}){
  if(![length,C,D].every(Number.isFinite)||length<=0||C<=0||D<0)throw Error('invalid scalar material brush');
  this.length=length;this.k=2*C/length;this.D=D;this.segments=[{lo:0,hi:length,f:0,b:0}];
 }
 value(a,x){return a.f+a.b*(x-a.lo);}
 energy(){return this.segments.reduce((s,a)=>s+gauss(a.lo,a.hi,x=>this.value(a,x)**2/(2*this.k)),0)/this.length;}
 mean(){return this.segments.reduce((s,a)=>s+(a.hi-a.lo)*this.value(a,(a.lo+a.hi)/2),0)/this.length;}
 step(dt,slip,tread){
  if(![dt,slip,tread].every(Number.isFinite)||dt<=0)throw Error('invalid scalar material step');
  const L=this.length,K=this.k,D=this.D,V=Math.abs(tread),shift=tread*dt,rate=K*slip,next=[];
  let work=0,plastic=0,outflow=0;
  // Constant imposed slip on each path: elastic until the active bound,
  // then slide at that bound. Reversal can unload before opposite yield.
  const stats=(f0,T)=>{
   const e=rate===0?T:Math.max(0,Math.min(T,(Math.sign(rate)*D-f0)/rate));
   const slide=T-e,f=clamp(f0+rate*T,D);
   return {f,work:slip*(f0*e+.5*rate*e*e+Math.sign(rate)*D*slide),plastic:Math.abs(slip)*D*slide};
  };
  const process=(lo,hi,f0,T,translate,exit)=>{
   if(!(hi>lo))return;
   // End trial stress is affine in path origin. Split at both yield bounds
   // so stress, path-work and dissipation integrands are polynomial.
   const a=f0(lo)+rate*T(lo),b=f0(hi)+rate*T(hi),cuts=[lo,hi];
   if(a!==b)for(const bound of [-D,D]){
    const r=(bound-a)/(b-a),x=lo+(hi-lo)*r;
    if(x>lo&&x<hi)cuts.push(x);
   }
   cuts.sort((a,b)=>a-b);
   for(let j=1;j<cuts.length;j++){
    const l=cuts[j-1],h=cuts[j];if(!(h>l))continue;
    const S=x=>stats(f0(x),T(x));
    work+=gauss(l,h,x=>S(x).work)/L;
    plastic+=gauss(l,h,x=>S(x).plastic)/L;
    if(exit)outflow+=gauss(l,h,x=>S(x).f**2/(2*K))/L;
    else{
     const f=S(l).f,g=S(h).f,al=l+translate,ah=h+translate;
     if(ah>al)next.push({lo:al,hi:ah,f,b:(g-f)/(h-l)});
    }
   }
  };
  for(const a of this.segments){
   const f0=x=>this.value(a,x);
   process(Math.max(a.lo,-shift),Math.min(a.hi,L-shift),f0,()=>dt,shift,false);
   if(tread>0)process(Math.max(a.lo,L-shift),a.hi,f0,x=>(L-x)/V,0,true);
   if(tread<0)process(a.lo,Math.min(a.hi,-shift),f0,x=>x/V,0,true);
  }
  if(V>0){
   const width=Math.min(L,V*dt);
   if(tread>0)process(0,width,()=>0,x=>x/V,0,false);
   else process(L-width,L,()=>0,x=>(L-x)/V,0,false);
   const residence=L/V,exited=V/L*Math.max(0,dt-residence),s=stats(0,residence);
   work+=exited*s.work;plastic+=exited*s.plastic;outflow+=exited*s.f**2/(2*K);
  }
  next.sort((a,b)=>a.lo-b.lo);
  const merged=[];
  for(const a of next){
   const p=merged.at(-1);
   if(p&&p.hi===a.lo&&p.b===a.b&&this.value(p,a.lo)===a.f)p.hi=a.hi;else merged.push(a);
  }
  this.segments=merged;
  return {force:this.mean(),energy:this.energy(),work,plastic,outflow,segments:merged.length};
 }
}
