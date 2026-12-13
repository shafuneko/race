// COM translation in world axes, angular velocity in body axes, internal
// rates in the original joint coordinates. No integration of wheel phases
// in the inertia tensor (all spinning bodies are axisymmetric).
import {cross,dot,mul} from './suspension-jacobian.mjs';
import {rotate,add,scale,sub} from './suspension-dynamics-3d.mjs';
import {uprightGeometry} from './moving-17-upright.mjs';
const Z=n=>Array(n).fill(0),Y=[0,1,0],unit=x=>scale(x,1/Math.hypot(...x));
const sinc=x=>x===0?1:Math.sin(x)/x,tanc=x=>x===0?1:Math.tan(x)/x;
const mean=(a,b)=>scale(add(a,b),.5);
const columns=f=>Array.from({length:17},(_,j)=>f(j));
const transpose=A=>A[0].map((_,i)=>A.map(r=>r[i]));
const basis=j=>[+(j===0),+(j===1),+(j===2)];

// In the body frame eliminate the sprung translation in favor of the
// center of mass. The Schur complement is the exact internal mass.
export function configuration(p,s){
  const g=uprightGeometry({...p,road:null},[...Z(6),1,...s,...Z(19)]);
  const mass=g.M[0][0],c=g.wheels.reduce((x,w)=>add(x,scale(w.center,w.mass/mass)),Z(3));
  const D=g.M.slice(0,3).map(row=>scale(row.slice(3),1/mass));
  const M=g.M.map((row,i)=>row.map((a,j)=>i<3||j<3?(i===j?mass:0):
    a-mass*D.reduce((sum,d)=>sum+d[i-3]*d[j-3],0)));
  return {s,mass,c,D,M,wheels:g.wheels};
}

export function reduced(y,a){
  const q=y.slice(3,7),inv=[-q[0],-q[1],-q[2],q[3]];
  const w=[...rotate(inv,y.slice(21,24)),...y.slice(24,35)];
  const v=[...add(y.slice(18,21),rotate(q,mul(a.D,w))),...w];
  return {q,v,pos:add(y.slice(0,3),rotate(q,a.c)),mom:mul(a.M,v)};
}

export function endpoint(p,a,start,v,dt){
  const u=mean(start.v,v),h=scale(u.slice(3,6),.5*dt),q0=start.q.slice(0,3);
  const q=unit([...add(q0,add(scale(h,start.q[3]),cross(q0,h))),start.q[3]-dot(q0,h)]);
  const pos=add(start.pos,scale(u.slice(0,3),dt));
  const b=configuration(p,add(a.s,scale(u.slice(6),dt)));
  const state=[...sub(pos,rotate(q,b.c)),...q,...b.s,
    ...sub(v.slice(0,3),rotate(q,mul(b.D,v.slice(3)))),...rotate(q,v.slice(3,6)),...v.slice(6)];
  // A=(R0+R1)/2=R0 (I-[h]x)^-1.  B=A^-T.  C=cof(A).
  const A=x=>mean(rotate(start.q,x),rotate(q,x));
  const B=x=>rotate(start.q,add(x,cross(h,x)));
  const C=x=>scale(B(x),1/(1+dot(h,h)));
  return {b,q,pos,v,u,state,A,B,C,angle:2*Math.hypot(...h),mom:mul(b.M,v)};
}

// Exact discrete derivative of v1' M(s) v0. Apply the symmetric product
// rule to each constituent, with the two velocities held FIXED. Cyclic
// shaft angles have zero derivatives. No differencing of large energies.
export function massGradient(a,b,v0,v1){
  const gradient=Z(11);
  for(let i=0;i<4;i++){
    const w=a.wheels[i],z=b.wheels[i],d=i<2?(a.s[9+i]+b.s[9+i])/2:0;
    const hd=i<2?(b.s[9+i]-a.s[9+i])/2:0;
    const hc=w.gain*(b.s[i]-a.s[i])/2,c=w.camber+w.gain*(b.s[i]+a.s[i])/2;
    const X=[Math.cos(d),0,-Math.sin(d)],Zaxis=[Math.sin(d),0,Math.cos(d)];
    const part=v=>{
      const om=v.slice(3,6),steer=i<2?v[15+i]:0,spin=v[11+i];
      const center=sub(add(cross(om,mean(w.center,z.center)),scale(w.guide,v[6+i])),
        mean(mul(a.D,v.slice(3)),mul(b.D,v.slice(3))));
      const carrier=mean(mul(w.carrier.J,v),mul(z.carrier.J,v));
      const axial=dot(mean(w.axle,z.axle),om)+steer*Math.sin(c)*Math.cos(hc);
      return {center,dc:cross(om,w.guide),carrier,
        dCarrier:scale(X,sinc(hd)*w.gain*v[6+i]),
        spinWeight:(w.Ia-w.Ip)*axial+w.Ia*spin,
        dTravel:w.gain*sinc(hc)*(Math.cos(c)*(om[1]+steer)-Math.sin(c)*Math.cos(hd)*dot(X,om)),
        dSteer:-Math.cos(c)*Math.cos(hc)*sinc(hd)*dot(Zaxis,om)};
    };
    const l=part(v0),r=part(v1);
    // The derivative of the common COM offset cancels by sum m vrel=0.
    gradient[i]=w.mass*(dot(l.dc,r.center)+dot(r.dc,l.center))+
      l.spinWeight*r.dTravel+r.spinWeight*l.dTravel;
    if(i<2)gradient[9+i]=(w.Ip+w.Iu)*(dot(l.dCarrier,r.carrier)+dot(r.dCarrier,l.carrier))+
      l.spinWeight*r.dSteer+r.spinWeight*l.dSteer;
  }
  return gradient;
}

export class JointChartError extends Error {}

// Along endpoint(..., theta*dt), 0 <= theta <= 1, the COM moves
// affinely. For a Cayley angle 2 atan(theta |h|), ||R'|| <= alpha
// and ||R''|| <= 2 alpha², alpha=2|h|. The wheel offset relative
// to the COM is affine in body coordinates. Bound the axle curvature
// BEFORE taking the projected norm (convex) to avoid a 1/beta pole.
function interiorRisk(d0,d1,angle,joint,r0,r1,radius,scale){
  if(d0>0||d1>0)return false;
  const M=2*angle*angle*Math.max(Math.hypot(...r0),Math.hypot(...r1))+
    2*angle*Math.hypot(...sub(r1,r0))+
    radius*(2*angle*angle+2*angle*joint+joint*joint);
  if(M===0)return false;
  const t=.5+(d1-d0)/M;
  return t>0&&t<1&&(1-t)*d0+t*d1+.5*M*t*(1-t)>64*Number.EPSILON*scale;
}

export function contacts(p,a,start,end){
  const {b,q,A,B,C,u}=end,n=p.road.n;
  const bodyMid=mean(a.c,b.c),origin=mean(start.pos,end.pos);
  return a.wheels.map((w,i)=>{
    const z=b.wheels[i],r=sub(mean(w.center,z.center),bodyMid);
    const hd=i<2?(b.s[9+i]-a.s[9+i])/2:0,hc=w.gain*(b.s[i]-a.s[i])/2;
    if(Math.abs(hd)>=Math.PI/2||Math.abs(hc)>=Math.PI/2)throw new JointChartError('joint increment outside Cayley chart');
    const d=i<2?(a.s[9+i]+b.s[9+i])/2:0;
    const Zaxis=[Math.sin(d),0,Math.cos(d)],axis=mean(w.axle,z.axle);
    const axle=unit(C(axis)),radius=w.radius;
    const support=(body,pos,q,part)=>{
      const orientation=rotate(q,part.axle),gamma=dot(n,orientation);
      const beta=Math.hypot(...cross(n,orientation));
      if(!(beta>1e-8))throw Error('degenerate discrete disk support');
      const center=add(pos,rotate(q,sub(part.center,body.c)));
      return {gamma,beta,depth:(p.road.height??0)-dot(n,center)+radius*beta};
    };
    const l=support(a,start.pos,start.q,w),t=support(b,end.pos,q,z);
    const offset=scale(sub(scale(C(axis),l.gamma+t.gamma),scale(n,2)),radius/(l.beta+t.beta));
    const point=add(origin,add(C(r),offset));
    const spin=columns(j=>{
      if(j<6)return B(basis(j-3));
      if(j===6+i)return B(scale(Zaxis,w.gain*tanc(hc)/Math.cos(hd)));
      if(i<2&&j===15+i)return B(scale(Y,tanc(hd)));
      if(j===11+i)return B(axis);
      return Z(3);
    });
    const J=transpose(columns(j=>{
      if(j<3)return basis(j);
      let center=Z(3);
      if(j<6)center=cross(basis(j-3),r);
      if(j>=6&&j<10){
        const k=j-6;
        center=scale(a.wheels[k].guide,+(k===i)-a.wheels[k].mass/a.mass);
      }
      return add(A(center),cross(spin[j],offset));
    }));
    // Divided difference of 1/2 k max(d,0)^2 including partial contact.
    const d0=l.depth,d1=t.depth,vn=dot(n,mul(J,u));
    const meanCompression=d0>=0&&d1>=0?(d0+d1)/2:d0<=0&&d1<=0?0:
      .5*Math.max(d0,d1)**2/Math.abs(d1-d0);
    const elastic=w.tireK*meanCompression,N=elastic*Math.max(0,1-w.hcAlpha*vn);
    const possibleContact=d0<=0&&d1<=0&&interiorRisk(d0,d1,end.angle,2*(Math.abs(hd)+Math.abs(hc)),
      sub(w.center,a.c),sub(z.center,b.c),radius,1+radius+Math.hypot(...start.pos)+Math.hypot(...end.pos));
    const contact={J,point,N,vn,elastic,d0,d1,possibleContact,loss:(elastic-N)*vn,F:scale(n,N)};
    return {axle,radius,rotor:{J:transpose(spin)},contact};
  });
}
