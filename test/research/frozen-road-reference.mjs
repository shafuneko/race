// Independent fixed-rig reference. Read only kinematic data and loads.
// A material point is advanced by rotating a physical root in road axes,
// keeping its tip fixed, then solving the unilateral sliding condition.
// Continuous pressure has known integral: no discrete renormalization.
// No calls to the vehicle's path, plastic return or pressure routines.
const a=.075,b=.095,kx=1.2e6,ky=1e6,mu=1.1;
const dot=(x,y)=>x.reduce((v,u,i)=>v+u*y[i],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const shape=(x,y)=>2.25*mu*(1-x*x/(a*a))*(1-y*y/(b*b));
const sinc=x=>x===0?1:Math.sin(x)/x;

// Supply the same measured endpoint and mean loads per accepted step.
// A centered plateau with equal ramp durations conserves the mean.
function windows({N,g},dt,h){
  if(!N)return [[dt,0,0]];
  const start=g.d0<0?dt*(-g.d0)/(g.d1-g.d0):0;
  const end=g.d1<0?dt*g.d0/(g.d0-g.d1):dt;
  const left=g.d0>0?g.N0:0,right=g.d1>0?g.N1:0;
  const mean=N*dt/(end-start);
  const ramp=Math.min(.5,mean/(left+right));
  const peak=(mean-.5*ramp*(left+right))/(1-ramp);
  const t1=start+ramp*(end-start),t2=ramp===.5?t1:end-ramp*(end-start);
  const cuts=new Set([0,dt,start,end,t1,t2]);
  const count=Math.ceil(dt/h);
  for(let j=1;j<count;j++)cuts.add(dt*j/count);
  const load=t=>t<=start?(t<start?0:left):t>=end?(t>end?0:right):
    t<t1?left+(peak-left)*(t-start)/(t1-start):t>t2?right+(peak-right)*(end-t)/(end-t2):peak;
  const out=[];
  let total=0,prev=0;
  for(const t of [...cuts].sort((x,y)=>x-y)){
    if(t>prev){
      out.push([t-prev,load(prev),load(t)]);
      total+=(t-prev)*(load(prev)+load(t))/2;
    }
    prev=t;
  }
  if(Math.abs(total-dt*N)>1e-10)throw Error('inconsistent normal impulse');
  return out;
}
function data(wheel,mid){
  const {g,u}=wheel,n=cross(g.fwd,g.lat);
  const om=g.angularJ.map(row=>dot(row,mid)),v=g.J.map(row=>dot(row,mid));
  const roll=dot(om,g.lat)/dot(g.axle,g.lat);
  const spin=dot(om,n),twist=roll*dot(g.axle,n);
  const tread=roll*g.R;
  return {yaw:spin-twist,twist,tread,spin,vx:dot(v,g.fwd)+u[0],vy:dot(v,g.lat)+u[1]};
}
function arc(o,h){
  const th=o.twist*h,psi=o.yaw*h,s=Math.sin(th),c=1-2*Math.sin(th/2)**2;
  const ds=o.tread*h*sinc(th/2),translation=h*sinc(psi/2);
  const C=Math.cos(psi/2),S=Math.sin(psi/2),vx=o.vx+o.tread;
  return {h,c,s,dx:-ds*Math.cos(th/2),dy:-ds*Math.sin(th/2),
    ax:translation*(C*vx-S*o.vy),ay:translation*(S*vx+C*o.vy),
    cp:Math.cos(psi),sp:Math.sin(psi),th,angle:o.spin*h};
}

// Use monotone X and bracket an interior turning point of Y at X=0.
// Event time is found on the exact trigonometric arc by bisection.
function boundary(x,y,X,Y,o,z){
  let end=z.h,edge=0;
  const xx=t=>x*Math.cos(o.twist*t)-y*Math.sin(o.twist*t)-o.tread*t*sinc(o.twist*t);
  const yy=t=>x*Math.sin(o.twist*t)+y*Math.cos(o.twist*t)-o.tread*t*sinc(o.twist*t/2)*Math.sin(o.twist*t/2);
  function hit(f,hi){
    let lo=0;
    for(let j=0;j<48;j++){
      const m=(lo+hi)/2;
      if(f(m))hi=m;else lo=m;
    }
    return (lo+hi)/2;
  }
  if(Math.abs(X)>a){
    const sign=Math.sign(X);
    end=hit(t=>sign*xx(t)>=a,z.h);edge=sign;
  }
  if(o.twist){
    const sign=Math.sign(o.twist*x);
    if(x*X<0&&Math.abs(y)+Math.abs(o.twist)*z.h*Math.abs(x)>b){
      const turn=hit(t=>x*xx(t)<=0,z.h);
      if(sign*yy(turn)>b){
        const t=hit(t=>sign*yy(t)>=b,turn);
        if(t<end){end=t;edge=2*sign;}
      }
    }
    if(Math.abs(Y)>b){
      const dir=Math.sign(Y),t=hit(t=>dir*yy(t)>=b,z.h);
      if(t<end){end=t;edge=2*dir;}
    }
  }
  return {end,edge};
}

export function point(x,y){
  return {x,y,phi:0,dx:0,dy:0,P:0,M:0,W:0,I:0,E:0,active:0};
}
export function advance(p,o,z,A,B,stats){
  const x=p.x,y=p.y,h=z.h;
  const X=z.c*x-z.s*y+z.dx,Y=z.s*x+z.c*y+z.dy;
  if(Math.abs(X)>a||Math.abs(Y)>b||
     (x*X<0&&Math.abs(y)+Math.abs(o.twist)*h*Math.abs(x)>b)){
    const {end,edge}=boundary(x,y,X,Y,o,z);
    if(edge){
      const q=arc(o,end);
      const U=edge===1?a:edge===-1?-a:q.c*x-q.s*y+q.dx;
      const V=edge===2?b:edge===-2?-b:q.s*x+q.c*y+q.dy;
      if(Math.abs(U)>a||Math.abs(V)>b)throw Error('unresolved exit');
      segment(p,o,q,U,V,A,0,stats);
      p.x=Math.abs(edge)===1?-U:U;p.y=Math.abs(edge)===2?-V:V;
      p.phi=0;stats.exits++;
      if(h>end)advance(p,o,arc(o,h-end),0,B,stats);
      return;
    }
  }
  segment(p,o,z,X,Y,A,B,stats);
}

function segment(p,o,z,X,Y,A,B,stats){
  const x=p.x,y=p.y,t=p.phi;
  p.x=X;p.y=Y;p.phi+=z.th;
  if(!A&&!B&&!p.E)return;
  const c=Math.cos(t),s=Math.sin(t),f=kx*p.dx,g=ky*p.dy;
  const fx=c*f-s*g,fy=s*f+c*g;
  const M0=x*fy-y*fx+p.dx*g-p.dy*f;
  // World tip minus world root. Express in the new material axes.
  const rx=x+c*p.dx-s*p.dy-z.ax-z.cp*X+z.sp*Y;
  const ry=y+s*p.dx+c*p.dy-z.ay-z.sp*X-z.cp*Y;
  const C=Math.cos(t+z.angle),S=Math.sin(t+z.angle);
  const tx=C*rx+S*ry,ty=C*ry-S*rx;
  const D=B*shape(X,Y),D0=A*shape(x,y);
  const F=kx*tx,G=ky*ty,r2=F*F+G*G;
  let dx=tx,dy=ty;
  if(!D){dx=0;dy=0;}
  else if(r2>D*D){
    // Solve |(I+lambda K)^(-1) f_trial|^2 = D^2, starting
    // at a lower bound. Convex decreasing, strictly positive slope magnitude.
    let l=(Math.sqrt(r2)/D-1)/kx;
    for(let i=0;i<12;i++){
      const ax=1/(1+l*kx),ay=1/(1+l*ky);
      dx=tx*ax;dy=ty*ay;
      const xx=(kx*dx)**2,yy=(ky*dy)**2,e=xx+yy-D*D;
      if(Math.abs(e)<=1e-14*D*D)break;
      if(i===11)throw Error('independent return did not converge');
      l+=.5*e/(kx*xx*ax+ky*yy*ay);
    }
  }
  const h=z.h,delta=Math.sqrt((tx-dx)**2+(ty-dy)**2);
  // Estimate the rate-independent dissipation by cap times slip length.
  // The energy residual is a separate time quadrature diagnostic.
  p.P+=.5*(D0+D)*delta;
  if(D>0)p.active|=delta>0?2:1;
  p.I+=h*(D0+D)/2;
  p.dx=dx;p.dy=dy;
  const u=Math.cos(p.phi),v=Math.sin(p.phi);
  const fx1=u*kx*dx-v*ky*dy,fy1=v*kx*dx+u*ky*dy;
  const M1=X*fy1-Y*fx1+(ky-kx)*dx*dy;
  p.M+=h*(M0+M1)/2;
  p.W-=h*(o.vx*(fx+fx1)+o.vy*(fy+fy1)+o.spin*(M0+M1))/2;
  p.E=.5*(kx*dx*dx+ky*dy*dy);
  stats.cap=Math.max(stats.cap,Math.sqrt((dx*kx)**2+(dy*ky)**2)-D);
}

export function frozenWheel(rec,i,h){
  const out=[];
  for(const {wheels,mid,dt} of rec){
    const w=wheels[i],o=data(w,mid);
    if(Math.abs(o.tread)<b*Math.abs(o.twist)||Math.abs(o.twist*dt)>.2)throw Error('outside reference chart');
    out.push(windows(w,dt,h).map(([t,A,B])=>({o,z:arc(o,t),A,B})));
  }
  return out;
}
