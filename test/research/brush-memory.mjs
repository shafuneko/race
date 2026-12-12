// Optional constitutive experiment. Two causal relaxation stages, each
// with time constant tau/2, preserve the integral and first moment of the
// former one-pole kernel. The transient change needs material data.
import {returnMultiplier} from './brush-return-fast.mjs';

const U=(p,x,y)=>.5*(x*x/p.kx+y*y/p.ky);

export function projectStress(p,x,y,D){
  if(D===0)return [0,0];
  if(Math.hypot(x,y)<=D)return [x,y];
  const a=returnMultiplier(x,y,p.kx,p.ky,D);
  return [x/(1+a*p.kx),y/(1+a*p.ky)];
}

// Last contact of the elastic trial line with an affine capacity cone.
// Starts inside (possibly on the surface), ends strictly outside.
// In particular a reversal may unload and reach the opposite surface.
function crossing(x,y,dx,dy,D,dD){
  const norm=Math.hypot(x,y),c=Math.max(0,(D-norm)*(D+norm));
  const a=dx*dx+dy*dy-dD*dD,b=x*dx+y*dy-D*dD;
  const d=Math.sqrt(Math.max(0,b*b+a*c));
  if(b>0)return Math.min(1,c/(b+d));
  if(a>0)return Math.min(1,(d-b)/a);
  // Possible at a touching endpoint within rounding of the cone.
  let lo=0,hi=1;
  for(let j=0;j<54;j++){
    const t=(lo+hi)/2;
    if(Math.hypot(x+t*dx,y+t*dy)<=D+t*dD)lo=t;else hi=t;
  }
  return lo;
}

export function memorySegment(p,ox,oy,z,w,sx,sy,base,T){
  if(base===0)return {x:0,y:0,z:1,w:1,cap:0,ix:0,iy:0,plastic:0,temporal:0,release:U(p,ox,oy)};
  const {kx,ky,ratio,tau,v0}=p,blend=-Math.expm1(-2*T/tau);
  // Lie update of the triangular state law. The endpoint capacity and
  // the stored z use the SAME value. w affects the next derivative.
  const z1=z+blend*(w-z);
  const D=base*(ratio+(1-ratio)*z),cap=base*(ratio+(1-ratio)*z1);
  const [ax,ay]=projectStress(p,ox,oy,D);
  // Zero-duration release at a load jump has no assigned heat source.
  const release=.5*((ox-ax)*(ox+ax)/kx+(oy-ay)*(oy+ay)/ky);
  const dx=T*kx*sx,dy=T*ky*sy,tx=ax+dx,ty=ay+dy;
  const slide=Math.hypot(tx,ty)>cap;
  const e=slide?crossing(ax,ay,dx,dy,D,cap-D):1;
  const ex=ax+e*dx,ey=ay+e*dy;
  const [x,y]=slide?projectStress(p,tx,ty,cap):[tx,ty];
  const px=(tx-x)/kx,py=(ty-y)/ky;
  const vp=Math.hypot(px,py)/T,target=1/(1+(vp/v0)**2);
  const ix=T*(e*(ax+ex)/2+(1-e)*x),iy=T*(e*(ay+ey)/2+(1-e)*y);
  return {x,y,z:z1,w:w+blend*(target-w),cap,ix,iy,release,
    plastic:x*px+y*py,temporal:U(p,x-ex,y-ey)};
}
