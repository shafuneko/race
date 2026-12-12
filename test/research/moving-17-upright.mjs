// Moving 17-velocity reference: two front steer joints, four straight
// suspension guides with prescribed camber gain, axisymmetric rotors,
// isotropic upright rotational inertia. Normal-only thin disk contact.
// State: pos3, quat4, travel4, shaft angles5, steer2, v17, work, loss.
import {dot,cross,mul,transposeMul,pointJacobian,solveSPD} from './suspension-jacobian.mjs';
import {rotate,add,sub,scale} from './suspension-dynamics-3d.mjs';
import {patchTraction} from './moving-patch-traction.mjs';
import {huntCrossley} from './normal-impact-hc.mjs';
const Z=n=>Array(n).fill(0),N=17,unit=x=>scale(x,1/Math.hypot(...x));
const axisRotation=(a,t)=>[...scale(a,Math.sin(t/2)),Math.cos(t/2)];
const ex=[1,0,0],ey=[0,1,0],ez=[0,0,1];
function angularJacobian(){return Array.from({length:3},(_,i)=>Array.from({length:N},(_,j)=>j===i+3?1:0));}
function column(J,i,a){for(let j=0;j<3;j++)J[j][i]=a[j];}
function tensor(a,Ip,Ia){return Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>(i===j?Ip:0)+(Ia-Ip)*a[i]*a[j]));}
function accumulate(M,J,I){for(let i=0;i<N;i++)for(let j=0;j<N;j++)for(let k=0;k<3;k++)for(let l=0;l<3;l++)M[i][j]+=J[k][i]*I[k][l]*J[l][j];}
function bodyTensor(q,d){const b=[ex,ey,ez].map(a=>rotate(q,a));return Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>b.reduce((s,a,k)=>s+d[k]*a[i]*a[j],0)));}
const eye=m=>tensor(ex,m,m);
export function uprightGeometry(p,y){
 const pos=y.slice(0,3),q=unit(y.slice(3,7)),s=y.slice(7,11),steer=y.slice(16,18),v=y.slice(18,35),V=v.slice(0,3),w=v.slice(3,6),R=a=>rotate(q,a);
 const M=Array.from({length:N},()=>Z(N)),I=bodyTensor(q,p.inertia);
 for(let j=0;j<3;j++){M[j][j]=p.mass;for(let k=0;k<3;k++)M[j+3][k+3]=I[j][k];}
 const engineAxis=R(p.engine.axis),EJ=angularJacobian();column(EJ,10,engineAxis);
 const eOmega=mul(EJ,v),eI=tensor(engineAxis,p.engine.Ip,p.engine.Ia),eL=mul(eI,eOmega),eBias=scale(cross(w,engineAxis),v[10]);
 accumulate(M,EJ,eI);
 const engine={J:EJ,I:eI,omega:eOmega,L:eL,bias:eBias};
 const wheels=p.wheels.map((a,i)=>{
  const guide=R(a.guide),center=R(add(a.base,scale(a.guide,s[i]))),J=pointJacobian(center,guide,i,4).map(r=>[...r,...Z(7)]);
  const velocity=mul(J,v),bias=add(cross(w,cross(w,center)),scale(cross(w,guide),2*v[6+i]));
  const di=i<2?15+i:null,d=i<2?steer[i]:0,dd=i<2?v[di]:0;
  const Y=R(ey),yaw=axisRotation(ey,d),Zaxis=R(rotate(yaw,ez)),gamma=a.camber+a.gain*s[i];
  const axle=R(rotate(yaw,rotate(axisRotation(ez,gamma),ex)));
  const B=angularJacobian();column(B,6+i,scale(Zaxis,a.gain));if(di!==null)column(B,di,Y);
  const carrierOmega=mul(B,v),carrierBias=add(scale(cross(w,Y),dd),scale(cross(add(w,scale(Y,dd)),Zaxis),a.gain*v[6+i]));
  const BI=eye(a.Iu),BL=mul(BI,carrierOmega);
  const G=B.map(r=>r.slice());column(G,11+i,axle);
  const omega=mul(G,v),RI=tensor(axle,a.Ip,a.Ia),L=mul(RI,omega),rotorBias=add(carrierBias,scale(cross(carrierOmega,axle),v[11+i]));
  accumulate(M,J,eye(a.mass));accumulate(M,B,BI);accumulate(M,G,RI);
  let contact=null;
  if(p.road){
   const n=p.road.n,proj=sub(n,scale(axle,dot(n,axle))),beta=Math.hypot(...proj);
   if(!(beta>1e-8))throw Error('degenerate upright disk support');
   const offset=scale(proj,-a.radius/beta),point=add(pos,add(center,offset)),CJ=J.map(r=>r.slice());
   for(let j=0;j<N;j++){const spin=G.map(r=>r[j]),r=cross(spin,offset);for(let k=0;k<3;k++)CJ[k][j]+=r[k];}
   const cv=mul(CJ,v),depth=(p.road.height??0)-dot(n,point),vn=dot(n,cv),hc=huntCrossley({k:a.tireK,alpha:a.hcAlpha,d:depth,u:-vn});
   contact={point,offset,J:CJ,velocity:cv,depth,vn,N:hc.N,F:scale(n,hc.N),loss:hc.loss,U:.5*a.tireK*Math.max(0,depth)**2};
   if(p.diagnosticPatch)contact.patch=patchTraction({...p.diagnosticPatch,normal:n,axle,contact,angularJ:G,v,load:hc.N});
  }
  return {...a,guide,center,J,velocity,bias,axle,Y,Zaxis,carrier:{J:B,I:BI,omega:carrierOmega,L:BL,bias:carrierBias},rotor:{J:G,I:RI,omega,L,bias:rotorBias},contact};
 });
 return {pos,q,s,steer,v,V,w,M,I,engine,wheels};
}
const angularDerivative=(a,acc)=>add(mul(a.I,add(mul(a.J,acc),a.bias)),cross(a.omega,a.L));
export function evaluateUpright(p,y,torque=Z(7)){
 const g=uprightGeometry(p,y),{pos,q,s,v,V,w,M,I,wheels,engine}=g;
 let Q=[...scale(p.gravity,p.mass),...scale(cross(w,mul(I,w)),-1),...Z(4),...torque],loss=0;
 const parts=[engine,...wheels.flatMap(a=>[a.carrier,a.rotor])];
 for(const a of parts)Q=sub(Q,transposeMul(a.J,angularDerivative(a,Z(N))));
 for(let i=0;i<4;i++){
  const a=wheels[i];Q=add(Q,transposeMul(a.J,scale(sub(p.gravity,a.bias),a.mass)));
  Q[6+i]+=-a.k*(s[i]-a.rest)-a.c*v[6+i];loss+=a.c*v[6+i]**2;
  if(a.contact){Q=add(Q,transposeMul(a.contact.J,a.contact.F));loss+=a.contact.loss;
   if(a.contact.patch){Q=add(Q,a.contact.patch.Q);loss+=a.contact.patch.loss;}}
 }
 const acc=solveSPD(M,Q),A=acc.slice(0,3),aw=acc.slice(3,6),power=dot(torque,v.slice(10));
 let Pd=scale(A,p.mass),Ld=add(cross(pos,Pd),add(mul(I,aw),cross(w,mul(I,w))));
 let F=scale(p.gravity,p.mass),T=cross(pos,F),Ed=p.mass*dot(V,sub(A,p.gravity))+dot(w,mul(I,aw));
 for(let i=0;i<4;i++){
  const a=wheels[i],r=add(pos,a.center),pa=add(mul(a.J,acc),a.bias),f=scale(pa,a.mass),grav=scale(p.gravity,a.mass);
  Pd=add(Pd,f);Ld=add(Ld,cross(r,f));F=add(F,grav);T=add(T,cross(r,grav));
  Ed+=a.mass*dot(a.velocity,sub(pa,p.gravity))+a.k*(s[i]-a.rest)*v[6+i];
  if(a.contact){F=add(F,a.contact.F);T=add(T,cross(a.contact.point,a.contact.F));Ed-=a.tireK*Math.max(0,a.contact.depth)*a.contact.vn;
   if(a.contact.patch){const b=a.contact.patch;F=add(F,b.F);T=add(T,add(cross(a.contact.point,b.F),b.moment));}}
 }
 for(const a of parts){const ld=angularDerivative(a,acc);Ld=add(Ld,ld);Ed+=dot(a.omega,ld);}
 const qr=[...scale(add(scale(w,q[3]),cross(w,q.slice(0,3))),.5),-.5*dot(w,q.slice(0,3))];
 return {acc,rate:[...V,...qr,...v.slice(6),...acc,power,loss],forceResidual:Math.hypot(...sub(mul(M,acc),Q)),powerResidual:Ed+loss-power,PdotError:Math.hypot(...sub(Pd,F)),LdotError:Math.hypot(...sub(Ld,T))};
}
export function uprightInvariants(p,y){
 const {pos,s,V,w,I,M,v,wheels,engine}=uprightGeometry(p,y);
 let P=scale(V,p.mass),L=add(cross(pos,P),mul(I,w)),T=.5*p.mass*dot(V,V)+.5*dot(w,mul(I,w)),U=-p.mass*dot(p.gravity,pos);
 for(let i=0;i<4;i++){
  const a=wheels[i],r=add(pos,a.center),pv=scale(a.velocity,a.mass);
  P=add(P,pv);L=add(L,cross(r,pv));T+=.5*a.mass*dot(a.velocity,a.velocity);
  U+=-a.mass*dot(p.gravity,r)+.5*a.k*(s[i]-a.rest)**2+(a.contact?.U??0);
 }
 for(const a of [engine,...wheels.flatMap(a=>[a.carrier,a.rotor])]){L=add(L,a.L);T+=.5*dot(a.omega,a.L);}
 return {P,L,E:T+U,work:y[35],loss:y[36],kineticError:T-.5*dot(v,mul(M,v))};
}
export function uprightStep(p,y,dt,torque=Z(7)){
 const f=z=>evaluateUpright(p,z,torque).rate,a=f(y),b=f(add(y,scale(a,dt/2))),c=f(add(y,scale(b,dt/2))),d=f(add(y,scale(c,dt)));
 const out=add(y,scale(add(add(a,scale(b,2)),add(scale(c,2),d)),dt/6));out.splice(3,4,...unit(out.slice(3,7)));return out;
}
