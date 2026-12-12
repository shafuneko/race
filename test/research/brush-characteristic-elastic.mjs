// Elastic characteristic transport, finite-volume cell averages.
// Reference only: constant tread and slip over a step, zero stress at inflow.
// No yield/weakening/carcass; do not substitute into coupled friction yet.
export class CharacteristicElasticBrush{
 constructor({length=.15,cells=16,Cx,Cy}){
  if(![length,Cx,Cy].every(x=>Number.isFinite(x)&&x>0)||!Number.isInteger(cells)||cells<1)throw Error('invalid elastic brush');
  this.length=length;this.cells=cells;this.kx=2*Cx/length;this.ky=2*Cy/length;
  this.x=new Float64Array(cells);this.y=new Float64Array(cells);
 }
 energy(){let e=0;for(let i=0;i<this.cells;i++)e+=.5*(this.x[i]**2/this.kx+this.y[i]**2/this.ky)/this.cells;return e;}
 step(dt,vx,vy,tread){
  if(![dt,vx,vy,tread].every(Number.isFinite)||dt<=0)throw Error('invalid step');
  const n=this.cells,L=this.length,h=L/n,V=Math.abs(tread),shift=V*dt,sx=tread-vx,sy=-vy,kx=this.kx,ky=this.ky;
  const index=j=>tread<0?n-1-j:j;
  const oldX=this.x.slice(),oldY=this.y.slice();
  const q=(x,y)=>.5*(x*x/kx+y*y/ky);
  let work=0,outflow=0,remap=0,fx=0,fy=0;
  // Integrate exact stress moments on the downstream cell. Old cell averages
  // define a piecewise constant reconstruction, not point samples.
  for(let j=0;j<n;j++){
   const lo=j*h,hi=(j+1)*h,i=index(j);
   let X=0,Y=0,E=0;
   const a=lo-shift,b=hi-shift;
   const begin=Math.max(0,a),end=Math.min(L,b);
   if(end>begin){
    const first=Math.max(0,Math.floor(begin/h)),last=Math.min(n-1,Math.floor(end/h));
    for(let m=first;m<=last;m++){
     const width=Math.max(0,Math.min(end,(m+1)*h)-Math.max(begin,m*h));
     const x=oldX[index(m)]+kx*sx*dt,y=oldY[index(m)]+ky*sy*dt;
     X+=width*x;Y+=width*y;E+=width*q(x,y);
    }
   }
   // New tread entering during the step: age = downstream distance / V.
   const stop=Math.min(hi,shift);
   if(V>0&&stop>lo){
    const a2=(stop*stop-lo*lo)/(2*V),a3=(stop**3-lo**3)/(3*V*V);
    X+=kx*sx*a2;Y+=ky*sy*a2;E+=.5*(kx*sx*sx+ky*sy*sy)*a3;
   }
   this.x[i]=X/h;this.y[i]=Y/h;
   remap+=(E-h*q(this.x[i],this.y[i]))/L;fx+=this.x[i]/n;fy+=this.y[i]/n;
  }
  // Independently integrate source work on characteristics starting inside
  // the patch; each resident sees source until it exits or the step ends.
  for(let j=0;j<n;j++){
   const lo=j*h,hi=(j+1)*h,i=index(j),x=oldX[i],y=oldY[i];
   const stay=Math.max(lo,Math.min(hi,L-shift)),w=stay-lo;
   let t1=w*dt,t2=w*dt*dt;
   if(V>0&&hi>stay){
    const a=(L-hi)/V,b=(L-stay)/V;
    t1+=V*(b*b-a*a)/2;t2+=V*(b**3-a**3)/3;
    outflow+=((hi-stay)*q(x,y)+(x*sx+y*sy)*V*(b*b-a*a)/2+.5*(kx*sx*sx+ky*sy*sy)*V*(b**3-a**3)/3)/L;
   }
   work+=((x*sx+y*sy)*t1+.5*(kx*sx*sx+ky*sy*sy)*t2)/L;
  }
  // Inflow material carries zero energy; if dt>L/V, some new material exits.
  if(V>0){
   const residence=L/V,a=Math.min(dt,residence),source=.5*(kx*sx*sx+ky*sy*sy);
   work+=V/L*source*(a**3/3+Math.max(0,dt-residence)*residence**2);
   outflow+=V/L*source*Math.max(0,dt-residence)*residence**2;
  }
  return {fx,fy,energy:this.energy(),work,outflow,remap};
 }
}
// From zero initial state, exact integral of min(t,x/V) over full patch.
export function exactElasticMean({length,k,slip,t,V}){
 const v=Math.abs(V);
 if(v===0)return k*slip*t;
 const a=Math.min(length,v*t);
 return k*slip*(a*a/(2*v)+(length-a)*t)/length;
}
