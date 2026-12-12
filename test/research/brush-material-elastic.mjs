// Exact elastic material history for piecewise constant velocity and slip.
// Each interval stores affine force density, no mesh projection or plasticity.
const gauss=(lo,hi,f)=>{
 if(!(hi>lo))return 0;
 const m=(lo+hi)/2,h=(hi-lo)/2,a=h/Math.sqrt(3);
 return h*(f(m-a)+f(m+a));
};
export class MaterialElasticBrush{
 constructor({length=.15,Cx,Cy}){
  if(![length,Cx,Cy].every(x=>Number.isFinite(x)&&x>0))throw Error('invalid material brush');
  this.length=length;this.kx=2*Cx/length;this.ky=2*Cy/length;
  this.segments=[{lo:0,hi:length,x:0,y:0,bx:0,by:0}];
 }
 value(a,t){return [a.x+a.bx*(t-a.lo),a.y+a.by*(t-a.lo)];}
 energy(){return this.segments.reduce((s,a)=>s+gauss(a.lo,a.hi,t=>{const [x,y]=this.value(a,t);return .5*(x*x/this.kx+y*y/this.ky);}),0)/this.length;}
 mean(){let fx=0,fy=0;for(const a of this.segments){const [x,y]=this.value(a,(a.lo+a.hi)/2);fx+=(a.hi-a.lo)*x;fy+=(a.hi-a.lo)*y;}return [fx/this.length,fy/this.length];}
 step(dt,vx,vy,tread){
  if(![dt,vx,vy,tread].every(Number.isFinite)||dt<=0)throw Error('invalid material step');
  const L=this.length,V=Math.abs(tread),shift=tread*dt,sx=tread-vx,sy=-vy,kx=this.kx,ky=this.ky,A=.5*(kx*sx*sx+ky*sy*sy);
  const q=(x,y)=>.5*(x*x/kx+y*y/ky),next=[];
  let work=0,outflow=0;
  for(const a of this.segments){
   const lo=Math.max(a.lo,-shift),hi=Math.min(a.hi,L-shift);
   const path=(lo,hi,exits)=>{
    if(!(hi>lo))return;
    const time=t=>exits?(tread>0?L-t:t)/V:dt;
    work+=gauss(lo,hi,t=>{const [x,y]=this.value(a,t),T=time(t);return (x*sx+y*sy)*T+A*T*T;})/L;
    if(exits)outflow+=gauss(lo,hi,t=>{const [x,y]=this.value(a,t),T=time(t);return q(x+kx*sx*T,y+ky*sy*T);})/L;
   };
   if(hi>lo){
    path(lo,hi,false);
    const [x,y]=this.value(a,lo);
    next.push({lo:lo+shift,hi:hi+shift,x:x+kx*sx*dt,y:y+ky*sy*dt,bx:a.bx,by:a.by});
   }
   if(tread>0)path(Math.max(a.lo,L-shift),a.hi,true);
   if(tread<0)path(a.lo,Math.min(a.hi,-shift),true);
  }
  if(V>0){
   const width=Math.min(L,V*dt),residence=L/V,t=Math.min(dt,residence);
   const a=tread>0?{lo:0,hi:width,x:0,y:0,bx:kx*sx/V,by:ky*sy/V}:{lo:L-width,hi:L,x:kx*sx*t,y:ky*sy*t,bx:-kx*sx/V,by:-ky*sy/V};
   if(width>0)next.push(a);
   work+=V/L*A*(t**3/3+Math.max(0,dt-residence)*residence**2);
   outflow+=V/L*A*Math.max(0,dt-residence)*residence**2;
  }
  next.sort((a,b)=>a.lo-b.lo);
  // Merge only exactly matching affine representations. No fitted tolerance.
  const merged=[];
  for(const a of next){
   const p=merged.at(-1);
   if(p&&p.hi===a.lo&&p.bx===a.bx&&p.by===a.by&&this.value(p,a.lo)[0]===a.x&&this.value(p,a.lo)[1]===a.y)p.hi=a.hi;
   else merged.push(a);
  }
  this.segments=merged;
  const [fx,fy]=this.mean();return {fx,fy,energy:this.energy(),work,outflow,segments:merged.length};
 }
}
