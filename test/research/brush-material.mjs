// Equal-area persistent labels in a moving, rectangular tangent patch.
// Frozen rigid velocity in support coordinates, X forward and Y lateral.
// Opposite edges have identical flux densities. Recycle the quadrature
// slot at the opposite face, NEVER its stress or memory.
import {cross,dot,mul,transposeMul} from './suspension-jacobian.mjs';
import {add,scale} from './suspension-dynamics-3d.mjs';
import {materialFlow} from './patch-material-flow.mjs';
import {memorySegment} from './brush-memory.mjs';

export function materialPositions(p){
  const X=[],Y=[];
  for(let j=0;j<p.ny;j++)for(let i=0;i<p.nx;i++){
    X.push(p.length*(.5-(i+.5)/p.nx));
    Y.push(p.width*((j+.5)/p.ny-.5));
  }
  return {X,Y};
}

// The interior has A*r²+B*r+C <= 0. Find the first outward crossing,
// including departures from a boundary, excluding a tangent touch.
function outward(A,B,C){
  if(C===0&&(B>0||B===0&&A>0))return 0;
  if(B<=0&&A<=0)return Infinity;
  const d=B*B-4*A*C;
  if(d<=0)return Infinity;
  return B>=0?-2*C/(B+Math.sqrt(d)):(Math.sqrt(d)-B)/(2*A);
}

// Over unit time X'=-d-kY, Y'=kX. In r=2 tan(k t/2)/k both coordinates
// are quadratic rationals. No radius division or small-camber cutoff.
export function traceLabel(x,y,d,k,a,b){
  if(Math.abs(x)>a||Math.abs(y)>b||Math.abs(k)>=Math.PI)throw Error('invalid material arc');
  const parts=[];
  let t=0;
  while(t<1){
    const u=d+k*y,c=k*k/4;
    const rx=outward(-c*(x+a),-u,x-a),lx=outward(c*(x-a),u,-x-a);
    const ry=outward(-k*d/2-c*(y+b),k*x,y-b),ly=outward(k*d/2+c*(y-b),-k*x,-y-b);
    const end=k===0?1-t:2*Math.tan(k*(1-t)/2)/k;
    const r=Math.min(end,lx,rx,ly,ry),den=1+c*r*r;
    const X=r===lx?-a:r===rx?a:x-(u+2*c*x*r)*r/den;
    const Y=r===ly?-b:r===ry?b:y+k*(x-u*r/2)*r/den;
    const next=r===end?1:t+(k===0?r:2*Math.atan(k*r/2)/k);
    if(Math.abs(X)>a||Math.abs(Y)>b||next<t||parts.length>=12)throw Error('unresolved material crossing');
    const exit=next<1;
    parts.push({x:(x+X)/2,y:(y+Y)/2,T:next-t,exit});
    x=exit&&(r===lx||r===rx)?-X:X;
    y=exit&&(r===ly||r===ry)?-Y:Y;
    t=next;
  }
  return {x,y,parts};
}

// Positive quadrature of the continuous parabolic pressure. Normalize
// the imposed normal resultant, never any velocity or shear stress.
function pressure(p,X,Y,N){
  let sum=0;
  const values=X.map((x,i)=>{
    const v=(1-(2*x/p.length)**2)*(1-(2*Y[i]/p.width)**2);
    if(!(v>=0))throw Error('material outside patch');
    sum+=v;
    return v;
  });
  if(!(sum>0))throw Error('unresolved pressure quadrature');
  const factor=p.n*p.mu*N/sum;
  return values.map(v=>factor*v);
}

function storage(p,h){
  let sum=0;
  for(let i=0;i<p.n;i++)sum+=h.x[i]**2/p.kx+h.y[i]**2/p.ky;
  return sum/(2*p.n);
}

// The discrete gradient supplies the mean load of the positive part
// of the depth chord, at fixed normal speed. Its exact time integral
// must also bound tangential impulse. Include the contact event itself.
export function normalPath({d0,d1},N,count){
  const times=Array.from({length:count+1},(_,j)=>j/count);
  if(N===0||d0===undefined&&d1===undefined)return times.map(t=>({t,N}));
  if(![d0,d1].every(Number.isFinite)||Math.max(d0,d1)<=0)throw Error('inconsistent depth chord');
  const crossing=d0*d1<0?d0/(d0-d1):null;
  if(crossing!==null&&!times.includes(crossing))times.splice(Math.ceil(crossing*count),0,crossing);
  const duration=crossing===null?1:Math.max(d0,d1)/Math.abs(d1-d0);
  const mean=.5*(Math.max(0,d0)+Math.max(0,d1))*duration;
  return times.map(t=>({t,N:t===crossing?0:N*Math.max(0,(1-t)*d0+t*d1)/mean}));
}

// Geometry and pressure are independent of the carcass translation rate.
// Cache only within this evaluation of the outer velocity residual.
export function materialTrial(p,h,g,v,N,dt){
  if(!(Number.isFinite(N)&&N>=0&&Number.isFinite(dt)&&dt>0))throw Error('invalid material load');
  const {tread,twist}=materialFlow(g,v),{n,length,width}=p;
  const normal=cross(g.fwd,g.lat),omega=dot(mul(g.angularJ,v),normal);
  const vel=mul(g.J,v),sx=-dot(vel,g.fwd),sy=-dot(vel,g.lat);
  // Resolve at least two samples per traversal and stay within one
  // tangent-half-angle chart. Extra resolution is prescribed explicitly.
  const count=Math.max(p.substeps,Math.ceil(dt*Math.max(
    2*(Math.abs(tread)+Math.abs(twist)*width/2)/length,
    Math.abs(twist)*length/width,Math.abs(twist))));
  if(!Number.isSafeInteger(count))throw Error('invalid material resolution');
  const knots=normalPath(g,N,count),plan=[];
  let {X,Y}=h,base=pressure(p,X,Y,knots[0].N),exits=0;
  for(let j=1;j<knots.length;j++){
    const T=dt*(knots[j].t-knots[j-1].t);
    const paths=X.map((x,i)=>traceLabel(x,Y[i],T*tread,T*twist,length/2,width/2));
    X=paths.map(o=>o.x);
    Y=paths.map(o=>o.y);
    const end=pressure(p,X,Y,knots[j].N);
    for(let i=0;i<n;i++){
      for(const arc of paths[i].parts){
        plan.push({i,arc,duration:T*arc.T,start:base[i],end:arc.exit?0:end[i]});
        if(arc.exit){base[i]=0;exits++;}
      }
    }
    base=end;
  }
  const initial=storage(p,h);
  return rate=>{
    const x=h.x.slice(),y=h.y.slice(),z=h.z.slice(),w=h.w.slice();
    let ix=0,iy=0,mz=0,plastic=0,release=0,maxCap=0,work=0;
    for(const {i,arc,start,end,duration} of plan){
      if(duration>0){
        const vx=sx+omega*arc.y-rate[0],vy=sy-omega*arc.x-rate[1];
        const q=memorySegment(p,x[i],y[i],z[i],w[i],vx,vy,start,duration,end);
        ix+=q.ix;iy+=q.iy;mz+=arc.x*q.iy-arc.y*q.ix;
        work+=vx*q.ix+vy*q.iy;
        plastic+=q.plastic;release+=q.release;
        maxCap=Math.max(maxCap,Math.hypot(q.x,q.y)-q.cap);
        x[i]=q.x;y[i]=q.y;w[i]=q.w;z[i]=q.z;
      }
      if(arc.exit){
        if(x[i]!==0||y[i]!==0)throw Error('nonzero traction leaving patch');
        w[i]=z[i]=1;
      }
    }
    const F=add(scale(g.fwd,ix/(n*dt)),scale(g.lat,iy/(n*dt)));
    const moment=scale(normal,mz/(n*dt));
    const Q=add(transposeMul(g.J,F),transposeMul(g.angularJ,moment));
    const history={X,Y,x,y,z,w},energy=storage(p,history);
    // The return on entry to the next normal-speed chord is performed
    // at fixed total displacement on the SAME points. There is no
    // reconstruction. Count the spring drop once as mechanical plastic
    // work, and expose this subset separately for resolution studies.
    const pressureReturn=release/n;
    plastic=plastic/n+pressureReturn;work/=n;
    const balance=energy-initial+plastic-work;
    if(!Number.isFinite(balance))throw Error('invalid material balance');
    return {history,Q,F,moment,energy,plastic,pressureReturn,release:0,work,balance,tread,maxCap,exits,count,
      temporal:0,upwind:0,outflow:0,remap:0,limiter:0};
  };
}
