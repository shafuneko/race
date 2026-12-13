// Rate-independent elastic Coulomb reference, in the local material axes.
// The angular speed is that of these axes relative to the stationary road.
// H=K^-1. Midpoint spin and the SAME mean traction in work and torque.
import {projectStress} from './brush-memory.mjs';

// (I + b J + lambda K) delta = rhs, |K delta| = cap.
// For positive K the norm is strictly decreasing in lambda if
// b²(kx-ky)² < 4 kx ky. Bracket with ||rhs|| / cap, from coercivity.
function constrained(kx,ky,rx,ry,b,cap){
  if(!cap)return [0,0];
  const ax=1/kx,ay=1/ky,c=b*ay,d=b*ax;
  let lo=0,hi=Math.hypot(rx,ry)/cap,lambda=0;
  for(let j=0;j<64;j++){
    const A=ax+lambda,B=ay+lambda,s=1/(A*B+c*d);
    const x=(B*rx+c*ry)*s,y=(A*ry-d*rx)*s;
    const r=Math.hypot(x,y);
    if(r<=cap){
      if(!lambda||cap-r<=8*Number.EPSILON*cap)return [x,y];
      hi=lambda;
    }else lo=lambda;
    const slope=s*(B*x*x+(c-d)*x*y+A*y*y);
    // Newton on reciprocal radius. Fall back to the live bracket.
    const next=lambda+(r-cap)*r*r/(cap*slope);
    lambda=next>lo&&next<hi?next:(lo+hi)/2;
    if(hi-lo<=4*Number.EPSILON*hi)lambda=hi;
  }
  throw Error('material multiplier did not converge');
}

// Bound the whole free midpoint arc, not just its endpoints. With
// w=1+b²t², the force is f0+t(A+tC)/w. Its deviation from the chord
// is t(1-t)[b²(1+t)A-(1-b²t)C]/(w(1+b²)). If endpoint slack does
// not cover that bound, test w²(|f|²-D(t)²) in the Bernstein basis.
// The scalar test also handles an isotropic circular arc on the cap.
function possibleExcursion(x,y,ax,ay,cx,cy,b2,D,end,slack){
  const bound=2*b2*(Math.abs(ax)+Math.abs(ay))+Math.abs(cx)+Math.abs(cy);
  if(slack>=bound)return false;
  const dx=cx+b2*x,dy=cy+b2*y,d=end-D;
  const c0=x*x+y*y-D*D;
  const c1=2*(x*ax+y*ay-D*d);
  const c2=ax*ax+ay*ay+2*(x*dx+y*dy)-d*d-2*b2*D*D;
  const c3=2*(ax*dx+ay*dy)-4*b2*D*d;
  const c4=dx*dx+dy*dy-2*b2*d*d-b2*b2*D*D;
  const c5=-2*b2*b2*D*d;
  // B_i=sum_{j<=i} c_j binom(i,j)/binom(6,j). The two endpoints
  // have already been checked, so c6 is never needed here.
  const peak=Math.max(c1/6,c1/3+c2/15,c1/2+c2/5+c3/20,
    2*c1/3+2*c2/5+c3/5+c4/15,5*c1/6+2*c2/3+c3/2+c4/3+c5/6);
  const scale=(D*D+end*end)*(1+b2)**2+ax*ax+ay*ay+dx*dx+dy*dy;
  return c0+peak>64*Number.EPSILON*scale;
}

// Integrate an affine-strength visit. The ramp is continuous within
// this visit. A prior instantaneous drop has already been resolved.
function visit(p,x0,y0,sx,sy,D,T,cap,omega,depth){
  if(depth>24)throw Error("unresolved elastic crossing");
  const {kx,ky}=p,b=omega*T/2;
  const u=x0/kx,v=y0/ky;
  // Unconstrained midpoint trajectory at fraction t.
  const rx=T*sx+b*v,ry=T*sy-b*u;
  const elastic=t=>{
    const a=t*b,l=u+t*rx,m=v+t*ry,s=1/(1+a*a);
    return [kx*(l+a*m)*s,ky*(m-a*l)*s];
  };
  const [ex,ey]=elastic(1);
  const split=()=>{
    if(depth>=20)throw Error('unresolved material rotation or reversal');
    const mid=(D+cap)/2;
    const a=visit(p,x0,y0,sx,sy,D,T/2,mid,omega,depth+1);
    const c=visit(p,a.x,a.y,sx,sy,mid,T/2,cap,omega,depth+1);
    return {...c,ix:a.ix+c.ix,iy:a.iy+c.iy,couple:a.couple+c.couple,plastic:a.plastic+c.plastic};
  };
  if(b*b*(kx-ky)**2>=4*kx*ky)return split();
  let x=ex,y=ey,px=0,py=0;
  const r=Math.hypot(x0,y0);
  const normal=x0*kx*(sx+omega*v)+y0*ky*(sy-omega*u);
  const outward=T*normal-r*(cap-D);
  const finalRadius=Math.hypot(ex,ey);
  if(finalRadius>cap){
    // End of the elastic part, including unloading through a reversal.
    // At a yield point coming from a previous return, ignore only
    // relative roundoff in deciding on which side the arc starts.
    if((r<D*(1-32*Number.EPSILON)||outward<0)&&D>0){
      let lo=0,hi=1;
      for(let j=0;j<54;j++){
        const t=(lo+hi)/2,[fx,fy]=elastic(t);
        if(Math.hypot(fx,fy)<=D+t*(cap-D))lo=t;else hi=t;
      }
      if(lo>0&&lo<1){
        const [a,c]=elastic(lo),h=T*lo;
        const other=visit(p,a,c,sx,sy,D+lo*(cap-D),T-h,cap,omega,depth+1);
        const fx=(x0+a)/2,fy=(y0+c)/2;
        return {...other,ix:h*fx+other.ix,iy:h*fy+other.iy,
          couple:h*fx*fy*(1/kx-1/ky)+other.couple};
      }
    }
    // Half the initial normal flow explicitly. The terminal normal
    // multiplier enforces the yield surface on the remaining displacement.
    const denom=kx*x0*x0+ky*y0*y0;
    const a=denom?Math.max(0,outward)/(2*denom):0;
    const hx=u+rx-a*x0,hy=v+ry-a*y0;
    [x,y]=constrained(kx,ky,hx,hy,b,cap);
    px=u+rx-x/kx+b*y/ky;
    py=v+ry-y/ky-b*x/kx;
    if((x0+x)*px+(y0+y)*py<0)return split();
  }else if(b!==0){
    const du=rx+b*v,dv=ry-b*u;
    if(possibleExcursion(x0,y0,kx*du,ky*dv,b*kx*dv,-b*ky*du,b*b,D,cap,
      (D-r)+(cap-finalRadius)))return split();
  }
  const fx=(x0+x)/2,fy=(y0+y)/2;
  return {x,y,ix:T*fx,iy:T*fy,couple:T*fx*fy*(1/kx-1/ky),plastic:fx*px+fy*py};
}

export function objectiveVisit(p,x,y,sx,sy,D,T,cap,omega){
  const [a,c]=projectStress(p,x,y,D);
  const release=.5*((x-a)*(x+a)/p.kx+(y-c)*(y+c)/p.ky);
  const q=visit(p,a,c,sx,sy,D,T,cap,omega,0);
  return {...q,z:1,w:1,cap,release};
}
