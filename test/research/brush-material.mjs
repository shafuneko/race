// Equal-area persistent labels in a moving, rectangular tangent patch.
// Frozen rigid velocity in support coordinates, X forward and Y lateral.
// Opposite edges have identical flux densities. Recycle the quadrature
// slot at the opposite face, NEVER its stress or memory.
import {cross,dot,mul,transposeMul} from './suspension-jacobian.mjs';
import {add,scale} from './suspension-dynamics-3d.mjs';
import {materialFlow} from './patch-material-flow.mjs';
import {memorySegment} from './brush-memory.mjs';
import {objectiveVisit} from './brush-objective.mjs';
import {quadrantRule} from './material-quadrature.mjs';

// Solver tolerances are deliberately separate from tire properties.
// "normal" isolates the change of return mapping in the old frame.
export function validateResolution(p,h){
  const r=p.resolution;
  if(!r||p.transport!=='material'||!['chord','normal','tread'].includes(r.scheme)||
     !['grid','lattice','discrepancy'].includes(r.layout??'grid')||
     !['secant','continuous'].includes(r.load??'secant')||
     (r.alignExits!==undefined&&typeof r.alignExits!=='boolean')||
     (r.scheme!=='chord'&&p.weakening!=='none')||
     ![r.seconds,r.travel,r.angle].every(x=>Number.isFinite(x)&&x>0)||
     r.travel>.5||r.angle>1||
     (['lattice','discrepancy'].includes(r.layout)&&(!Number.isSafeInteger(p.n/4)||p.n<8)))throw Error('invalid material resolution');
  if(h&&r.scheme==='tread'&&(h.angle?.length!==p.n||!h.angle.every(Number.isFinite)))
    throw Error('missing material orientation');
}

// Equal-weight rank-one lattice, reflected in both axes. A low Fourier
// mode (j,l) aliases the constant iff j+a*l=0 mod m. Maximize the shortest
// such wave number without looking at the pressure or vehicle response.
export function latticeGenerator(m){
  if(!Number.isSafeInteger(m)||m<2)throw Error('invalid lattice size');
  let best=0,generator=0;
  for(let a=1;a<=m/2;a++){
    let x=a,y=m;
    while(y)[x,y]=[y,x%y];
    if(x!==1)continue;
    let min=m*m;
    for(let l=1;l*l<min;l++){
      const j=a*l%m;
      min=Math.min(min,l*l+Math.min(j,m-j)**2);
    }
    if(min>best){best=min;generator=a;}
  }
  return generator;
}

export function materialPositions(p){
  const X=[],Y=[];
  const layout=p.resolution?.layout;
  if(layout==='lattice'||layout==='discrepancy'){
    const m=p.n/4,{a,shift}=layout==='lattice'?{a:latticeGenerator(m),shift:0}:quadrantRule(m);
    for(let i=0;i<m;i++)for(const u of [-1,1])for(const v of [-1,1]){
      X.push(u*p.length*(i+.5)/(2*m));
      Y.push(v*p.width*((i*a+shift)%m+.5)/(2*m));
    }
  }else for(let j=0;j<p.ny;j++)for(let i=0;i<p.nx;i++){
    X.push(p.length*(.5-(i+.5)/p.nx));
    Y.push(p.width*((j+.5)/p.ny-.5));
  }
  return {X,Y,...(p.resolution?.scheme==='tread'?{angle:Array(p.n).fill(0)}:{})};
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

// Over unit time X'=-d-k(Y+qy), Y'=k(X+qx). Coordinates are relative
// to the shear footprint. The optional offset is frozen for each trial.
// In r=2 tan(k t/2)/k both coordinates are quadratic rationals.
export function traceLabel(x,y,d,k,a,b,retain=false,qx=0,qy=0){
  if(Math.abs(x)>a||Math.abs(y)>b||Math.abs(k)>=Math.PI)throw Error('invalid material arc');
  const parts=[];
  let t=0;
  while(t<1){
    const u=d+k*(y+qy),c=k*k/4;
    const rx=outward(-c*(x+a+2*qx),-u,x-a),lx=outward(c*(x-a+2*qx),u,-x-a);
    const ry=outward(-k*d/2-c*(y+b+2*qy),k*(x+qx),y-b);
    const ly=outward(k*d/2+c*(y-b+2*qy),-k*(x+qx),-y-b);
    const end=k===0?1-t:2*Math.tan(k*(1-t)/2)/k;
    const r=Math.min(end,lx,rx,ly,ry),den=1+c*r*r;
    const X=r===lx?-a:r===rx?a:x-(u+2*c*(x+qx)*r)*r/den;
    const Y=r===ly?-b:r===ry?b:y+k*(x+qx-u*r/2)*r/den;
    const next=r===end?1:t+(k===0?r:2*Math.atan(k*r/2)/k);
    if(Math.abs(X)>a||Math.abs(Y)>b||next<t||parts.length>=12)throw Error('unresolved material crossing');
    const exit=next<1;
    const arc={x:(x+X)/2,y:(y+Y)/2,T:next-t,exit};
    if(retain)Object.assign(arc,{start:t,end:next,x0:x,y0:y,x1:X,y1:Y});
    parts.push(arc);
    x=exit&&(r===lx||r===rx)?-X:X;
    y=exit&&(r===ly||r===ry)?-Y:Y;
    t=next;
  }
  return {x,y,parts};
}

// Local arcs end exactly on their own boundary. A pressure chord for
// every OTHER label must use that same time to preserve the prescribed
// normal resultant between knots. Reuse the original crossing times,
// including a zero-length exit at the start of a new interval.
function alignedPaths(p,paths,d,k,N0,N1,emit,peers,qx,qy){
  const cuts=new Set([1]);
  const include=path=>{
    for(const arc of path.parts)if(arc.exit)cuts.add(arc.end);
  };
  paths.forEach(include);
  // Optional replay-only sampling points. They contribute times, never
  // stress, pressure, area or force. Transport copies, not peer states.
  if(peers)for(const points of peers)for(let i=0;i<points.X.length;i++){
    const path=traceLabel(points.X[i],points.Y[i],d,k,p.length/2,p.width/2,true,qx,qy);
    include(path);
    points.X[i]=path.x;points.Y[i]=path.y;
  }
  const index=Array(p.n).fill(0);
  function point(a,t){
    if(t===a.end)return [a.x1,a.y1];
    if(t===a.start)return [a.x0,a.y0];
    if(!(t>a.start&&t<a.end))throw Error('inconsistent pressure interval');
    // Use the closer endpoint to preserve an almost coincident event.
    const left=t-a.start<a.end-t;
    const x=left?a.x0:a.x1,y=left?a.y0:a.y1,h=left?t-a.start:t-a.end;
    const r=k===0?h:2*Math.tan(k*h/2)/k,c=k*k/4,u=d+k*(y+qy);
    return [x-(u+2*c*(x+qx)*r)*r/(1+c*r*r),y+k*(x+qx-u*r/2)*r/(1+c*r*r)];
  }
  let t0=0;
  for(const t1 of [...cuts].sort((a,b)=>a-b)){
    const arcs=paths.map((o,i)=>o.parts[index[i]]);
    const xy=arcs.map(a=>point(a,t1));
    const cap=pressure(p,xy.map(z=>z[0]),xy.map(z=>z[1]),(1-t1)*N0+t1*N1);
    for(const [i,a] of arcs.entries()){
      const exit=a.exit&&a.end===t1,[x,y]=point(a,t0);
      emit(i,{x:(x+xy[i][0])/2,y:(y+xy[i][1])/2,T:t1-t0,exit},cap[i]);
      if(exit)index[i]++;
      // Two simultaneous crossings can occur at a corner.
      while(paths[i].parts[index[i]]?.end===t1&&paths[i].parts[index[i]].exit){
        emit(i,paths[i].parts[index[i]++],0);
      }
    }
    t0=t1;
  }
  return cuts.size-(cuts.has(0)?1:0);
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

// Interpolate the actual endpoint loads, retaining exactly the mean
// impulse used by the normal equation. Contact occupies only the positive
// depth chord. The two endpoint triangles take at most half the
// integral. Allow the longest such ramps, with a common plateau.
export function continuousPath(g,N,count){
  const {d0,d1,N0,N1}=g;
  if(![d0,d1,N0,N1,N].every(Number.isFinite)||Math.min(N0,N1,N)<0)
    throw Error('invalid continuous loads');
  if(N===0)return normalPath(g,N,count);
  const from=d0<0?d0/(d0-d1):0,to=d1<0?d0/(d0-d1):1;
  if(!(from>=0&&to>from&&to<=1&&Math.max(d0,d1)>0))throw Error('invalid contact duration');
  const left=d0>0?N0:0,right=d1>0?N1:0;
  const mean=N/(to-from),sum=left+right;
  const width=sum<=2*mean ? .5 : mean/sum;
  const level=(mean-width*sum/2)/(1-width);
  const a=from+width*(to-from),b=width===.5?a:to-width*(to-from);
  if(!(a>from&&b<to))throw Error('unresolved normal load ramp');
  const times=new Set([from,a,b,to]);
  for(let i=0;i<=count;i++)times.add(i/count);
  const value=t=>t<from||t>to?0:t===from?left:t===to?right:
    t<a?left+(level-left)*((t-from)/(a-from)):
    t>b?right+(level-right)*((to-t)/(to-b)):level;
  return [...times].sort((a,b)=>a-b).map(t=>({t,N:value(t)}));
}

// Only a nominal footprint is independent of the unknown carcass rate.
// Rebuild the full geometry for each trial of a moving shear footprint.
export function materialTrial(p,h,g,v,N,dt,peerPositions){
  if(!(Number.isFinite(N)&&N>=0&&Number.isFinite(dt)&&dt>0))throw Error('invalid material load');
  if(p.resolution)validateResolution(p,h);
  if(p.carcass?.offset==='shear'){
    if(h.q?.length!==2||!h.q.every(Number.isFinite)||p.resolution?.scheme!=='tread')
      throw Error('invalid translated shear footprint');
    return rate=>{
      const qx=h.q[0]+dt*rate[0]/2,qy=h.q[1]+dt*rate[1]/2;
      if(!Number.isFinite(qx)||!Number.isFinite(qy))throw Error('invalid shear offset');
      return prepare(p,h,g,v,N,dt,peerPositions,qx,qy)(rate);
    };
  }
  return prepare(p,h,g,v,N,dt,peerPositions,0,0);
}

function prepare(p,h,g,v,N,dt,peerPositions,qx,qy){
  const {tread,twist}=materialFlow(g,v),{n,length,width}=p;
  const normal=cross(g.fwd,g.lat),omega=dot(mul(g.angularJ,v),normal);
  const vel=mul(g.J,v),sx=-dot(vel,g.fwd),sy=-dot(vel,g.lat);
  // Resolve at least two samples per traversal and stay within one
  // tangent-half-angle chart. Extra resolution is prescribed explicitly.
  const r=p.resolution,objective=r?.scheme==='tread',second=objective||r?.scheme==='normal';
  if(peerPositions&&!r?.alignExits)throw Error('shared replay requires aligned exits');
  const peers=peerPositions?.map(({X,Y})=>{
    if(X.length!==Y.length)throw Error('inconsistent replay positions');
    return {X:X.slice(),Y:Y.slice()};
  });
  const travel=r?.travel??.5,limit=r?.angle??1;
  const count=Math.max(p.substeps,Math.ceil(dt*Math.max(
    (Math.abs(tread+twist*qy)+Math.abs(twist)*width/2)/(travel*length),
    Math.abs(twist)*(length/2+Math.abs(qx))/(travel*width),Math.abs(twist)/limit,
    r?Math.abs(omega)/limit:0,r?1/r.seconds:0)));
  if(!Number.isSafeInteger(count))throw Error('invalid material resolution');
  const knots=r?.load==='continuous'?continuousPath(g,N,count):normalPath(g,N,count),plan=[];
  const angle=objective?h.angle.slice():null;
  let {X,Y}=h,base=pressure(p,X,Y,knots[0].N),exits=0,capacityImpulse=0,segments=0;
  for(let j=1;j<knots.length;j++){
    const T=dt*(knots[j].t-knots[j-1].t);
    const paths=X.map((x,i)=>traceLabel(x,Y[i],T*tread,T*twist,length/2,width/2,r?.alignExits,qx,qy));
    X=paths.map(o=>o.x);
    Y=paths.map(o=>o.y);
    const emit=(i,arc,end)=>{
      const duration=T*arc.T;
      const phi=objective?angle[i]+twist*duration/2:0;
      plan.push({i,arc,duration,start:base[i],end,c:Math.cos(phi),s:Math.sin(phi)});
      capacityImpulse+=duration*(base[i]+end)/(2*n);
      if(objective)angle[i]=arc.exit?0:angle[i]+twist*duration;
      if(arc.exit)exits++;
      base[i]=end;
    };
    if(r?.alignExits&&(peers||paths.some(o=>o.parts.length>1))){
      segments+=alignedPaths(p,paths,T*tread,T*twist,knots[j-1].N,knots[j].N,emit,peers,qx,qy);
    }else{
      const end=pressure(p,X,Y,knots[j].N);
      for(let i=0;i<n;i++)for(const arc of paths[i].parts)emit(i,arc,arc.exit?0:end[i]);
      segments++;
    }
  }
  const initial=storage(p,h);
  return rate=>{
    const x=h.x.slice(),y=h.y.slice(),z=h.z.slice(),w=h.w.slice();
    let ix=0,iy=0,mz=0,plastic=0,release=0,maxCap=0,work=0;
    let spinImpulse=0;
    for(const {i,arc,start,end,duration,c,s} of plan){
      if(duration>0){
        const X=arc.x+qx,Y=arc.y+qy;
        const vx=sx+omega*Y-rate[0],vy=sy-omega*X-rate[1];
        const q=second?objectiveVisit(p,x[i],y[i],c*vx+s*vy,c*vy-s*vx,start,duration,end,objective?omega:0):
          memorySegment(p,x[i],y[i],z[i],w[i],vx,vy,start,duration,end);
        const fx=c*q.ix-s*q.iy,fy=s*q.ix+c*q.iy;
        const couple=objective?q.couple:0;
        ix+=fx;iy+=fy;mz+=X*fy-Y*fx+couple;
        spinImpulse+=couple;
        work+=vx*fx+vy*fy-omega*couple;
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
    const history={X,Y,x,y,z,w,...(objective?{angle}:{})},energy=storage(p,history);
    // The return on entry to the next normal-speed chord is performed
    // at fixed total displacement on the SAME points. There is no
    // reconstruction. Count the spring drop once as mechanical plastic
    // work, and expose this subset separately for resolution studies.
    const pressureReturn=release/n;
    plastic=plastic/n+pressureReturn;work/=n;
    const balance=energy-initial+plastic-work;
    if(!Number.isFinite(balance))throw Error('invalid material balance');
    return {history,Q,F,moment,energy,plastic,pressureReturn,release:0,work,balance,tread,maxCap,exits,count:segments,
      capacityImpulse,
      spinWork:-omega*spinImpulse/n,
      temporal:0,upwind:0,outflow:0,remap:0,limiter:0};
  };
}
