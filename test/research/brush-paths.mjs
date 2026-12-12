// Space-time quadrature on material paths, in units of longitudinal cells.
// One path may load, yield and leave without appearing in either history.
import {dot,cross,mul} from './suspension-jacobian.mjs';
import {add,scale} from './suspension-dynamics-3d.mjs';
import {memorySegment,projectStress} from './brush-memory.mjs';
import {fitFaces} from './brush-faces.mjs';
import {materialFlow,lateralSweep} from './patch-material-flow.mjs';
import {linearEnergy,limitSlope} from './brush-linear-remap.mjs';

const zeros=n=>Array(n).fill(0), G=1/(2*Math.sqrt(3));
const energy=(p,x,y)=>.5*(x*x/p.kx+y*y/p.ky);

// Last intersection |a + t*b| = D, given |a| <= D and |a+b| > D.
// The positive root also handles unloading through the opposite side.
function elasticFraction(x,y,dx,dy,D){
  const b=x*dx+y*dy, a=dx*dx+dy*dy;
  const c=Math.max(0,(D-Math.hypot(x,y))*(D+Math.hypot(x,y)));
  const d=Math.sqrt(b*b+a*c);
  return Math.min(1,b>0?c/(b+d):(d-b)/a);
}

// Cellwise constant source, pressure and lagged weakening. A capacity drop
// first returns the incoming state at zero external work. Integrate elastic
// traction exactly up to yield, then use associated BE for the sliding tail.
export function pathSegment(p,ox,oy,z,sx,sy,base,T){
  const {kx,ky,ratio,tau,v0}=p, cap=base*(ratio+(1-ratio)*z);
  if(cap===0)return {x:0,y:0,z:1,cap,ix:0,iy:0,plastic:0,temporal:energy(p,ox,oy)};
  const [ax,ay]=projectStress(p,ox,oy,cap);
  const dx=T*kx*sx,dy=T*ky*sy,tx=ax+dx,ty=ay+dy;
  const sliding=Math.hypot(tx,ty)>cap;
  const e=sliding?elasticFraction(ax,ay,dx,dy,cap):1;
  const ex=ax+e*dx,ey=ay+e*dy;
  const [x,y]=sliding?projectStress(p,tx,ty,cap):[tx,ty];
  const ix=T*(e*(ax+ex)/2+(1-e)*x),iy=T*(e*(ay+ey)/2+(1-e)*y);
  const jx=(ox-ax)/kx,jy=(oy-ay)/ky,px=(tx-x)/kx,py=(ty-y)/ky;
  const plastic=ax*jx+ay*jy+x*px+y*py;
  const temporal=energy(p,ax-ox,ay-oy)+energy(p,x-ex,y-ey);
  // Segment-mean plastic displacement rate, including pressure transitions.
  const vp=Math.hypot(jx+px,jy+py)/T;
  const target=1/(1+(vp/v0)**2);
  return {x,y,z:(z+(T/tau)*target)/(1+T/tau),cap,ix,iy,plastic,temporal};
}

// Orient the coordinate from inflow to outflow. Split resident origins at
// both old and translated faces. Fresh paths use their *destination* as
// label. Full traversals of the patch have identical histories.
function paths(nx,c,visit){
  const gauss=(l,r,f)=>{
    if(!(r>l))return;
    const m=(l+r)/2,d=r-l;
    f(m-G*d,d/2);
    f(m+G*d,d/2);
  };
  const cut=1-(c-Math.floor(c));
  for(let i=0;i<nx;i++){
    const old=(u,w)=>visit(i+u,Math.min(i+u+c,nx),w,false,i+u+c>=nx);
    gauss(0,cut,old);
    gauss(cut,1,old);
    if(i<c)gauss(i,Math.min(i+1,c),(u,w)=>visit(0,u,w,true,false));
  }
  if(c>nx)visit(0,nx,c-nx,true,true);
}

export function advancePaths(p,initial,g,v,load,dt,rate){
  const {nx,ny,n,kx,ky}=p,{rows,fwd,lat}=g;
  const {tread,twist}=p.transport==='movingPaths'?materialFlow(g,v):
    {tread:g.R*dot(g.axle,mul(g.angularJ,v)),twist:0};
  const lateral=lateralSweep(p,initial,twist,dt),h=lateral.history;
  const next={x:zeros(n),y:zeros(n),bx:zeros(n),by:zeros(n),z:zeros(n)};
  const cascade=p.weakening==='cascade',faces=p.pressure==='faces';
  if(cascade){
    if(!Array.isArray(h.w)||h.w.length!==n)throw Error('missing brush memory');
    next.w=zeros(n);
  }
  const cells=rows.map((r,i)=>({
    left:faces?p.mu*load*p.left[i]:0,right:faces?p.mu*load*p.right[i]:0,
    sx:-dot(r.x,v)-rate[0],sy:-dot(r.y,v)-rate[1],base:p.mu*load*p.p[i],
    ix:0,iy:0,cap:0,weight:0,samples:[]
  }));
  let plastic=0,temporal=0,release=0,outflow=lateral.outflow,work=0,maxCap=0;
  for(let j=0;j<ny;j++){
    // Longitudinal coordinate increases towards the rear of the patch.
    const speed=tread+twist*p.width*((j+.5)/ny-.5),c=Math.abs(speed)*dt*nx/p.length;
    if(!Number.isFinite(c))throw Error('invalid characteristic displacement');
    const index=i=>j*nx+(speed<0?nx-1-i:i),sign=speed<0?-1:1;
    paths(nx,c,(a,b,w,fresh,exit)=>{
      const first=Math.min(nx-1,Math.floor(a)),last=exit?nx-1:Math.min(nx-1,Math.floor(b));
      const k=index(first),t=sign*(a-first-.5);
      let x=fresh?0:h.x[k]+h.bx[k]*t,y=fresh?0:h.y[k]+h.by[k]*t,z=fresh?1:h.z[k],cap;
      let memory=cascade&&!fresh?h.w[k]:1;
      for(let u=first;u<=last;u++){
        const cell=cells[index(u)],width=Math.min(b,u+1)-Math.max(a,u);
        // Retain dt in the same-cell case even when adding c rounds away.
        const T=first===last&&!fresh&&!exit?dt:dt*(width/c);
        if(!(T>0))continue;
        let start=cell.base,end=cell.base;
        if(faces){
          const l=sign>0?cell.left:cell.right,r=sign>0?cell.right:cell.left;
          const t0=Math.max(a,u)-u,t1=Math.min(b,u+1)-u;
          start=(1-t0)*l+t0*r;end=(1-t1)*l+t1*r;
        }
        const o=cascade?memorySegment(p,x,y,z,memory,cell.sx,cell.sy,start,T,end):
          pathSegment(p,x,y,z,cell.sx,cell.sy,cell.base,T);
        if(cascade){memory=o.w;release+=w*o.release/n;}
        x=o.x;y=o.y;z=o.z;cap=o.cap;
        cell.ix+=w*o.ix;cell.iy+=w*o.iy;
        plastic+=w*o.plastic/n;temporal+=w*o.temporal/n;
        work+=w*(o.ix*cell.sx+o.iy*cell.sy)/n;
        maxCap=Math.max(maxCap,Math.hypot(x,y)-cap);
      }
      if(exit){outflow+=w*energy(p,x,y)/n;return;}
      const i=index(last),s=sign*(b-last-.5),cell=cells[i];
      cell.samples.push({s,w,x,y});cell.weight+=w;cell.cap+=w*cap;
      next.x[i]+=w*x;next.y[i]+=w*y;next.z[i]+=w*z;
      if(cascade)next.w[i]+=w*memory;
      next.bx[i]+=12*w*s*x;next.by[i]+=12*w*s*y;
    });
  }
  let remap=lateral.remap,limiter=0,Q=zeros(v.length),F=zeros(3),moment=zeros(3);
  for(let i=0;i<n;i++){
    const {ix,iy,weight,cap,samples}=cells[i],r=rows[i];
    if(!(Math.abs(weight-1)<1e-11))throw Error('characteristic coverage');
    next.z[i]/=weight;
    if(cascade)next.w[i]/=weight;
    const x=next.x[i],y=next.y[i],bx=next.bx[i],by=next.by[i];
    for(const a of samples)remap+=a.w*energy(p,a.x-x-bx*a.s,a.y-y-by*a.s)/n;
    if(faces){
      const strength=p.ratio+(1-p.ratio)*next.z[i];
      const L=cells[i].left*strength,R=cells[i].right*strength;
      const fit=fitFaces(p,x,y,bx,by,L,R);
      next.x[i]=fit.x;next.y[i]=fit.y;next.bx[i]=fit.bx;next.by[i]=fit.by;
      limiter+=fit.loss/n;
      maxCap=Math.max(maxCap,Math.hypot(fit.x-fit.bx/2,fit.y-fit.by/2)-L,
        Math.hypot(fit.x+fit.bx/2,fit.y+fit.by/2)-R);
    }else{
      // Average the capacities used by the path law. For the cascade,
      // capacity is affine in updated z so this agrees with stored z.
      const theta=limitSlope(x,y,bx,by,cap);
      limiter+=(1-theta*theta)*(bx*bx/kx+by*by/ky)/(24*n);
      next.bx[i]*=theta;next.by[i]*=theta;
      for(const s of [-.5,.5])maxCap=Math.max(maxCap,Math.hypot(x+s*next.bx[i],y+s*next.by[i])-cap);
    }
    const fx=ix/(dt*n),fy=iy/(dt*n);
    const f=add(scale(fwd,fx),scale(lat,fy));
    F=add(F,f);moment=add(moment,cross(r.r,f));
    Q=add(Q,add(scale(r.x,fx),scale(r.y,fy)));
  }
  const E=linearEnergy(p,next),upwind=remap+limiter;
  const balance=E-linearEnergy(p,initial)+plastic+temporal+release+upwind+outflow-work;
  return {history:next,Q,F,moment,energy:E,plastic,temporal,release,upwind,remap,limiter,outflow,work,balance,tread,maxCap,
    lateralRemap:lateral.remap,lateralOutflow:lateral.outflow};
}
