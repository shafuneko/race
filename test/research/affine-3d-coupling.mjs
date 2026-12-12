// Affine-configuration 15-velocity reference. Constant mass/Jacobians;
// signed normal compression and suspension travel are integrated, not prescribed.
// This is a local linearization, not a moving-orientation vehicle.
import {dot,mul,transposeMul,solveSPD} from './suspension-jacobian.mjs';
import {validateStep,validateAffine} from './coupling-validation.mjs';
import {tireKinematics} from './tire-contact-kinematics.mjs';
import {huntCrossley} from './normal-impact-hc.mjs';
import {stateKV} from './normal-contact-state.mjs';
import {frictionSolve} from './frozen-3d-coupling.mjs';
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),scale=(a,s)=>a.map(x=>x*s),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function affineStorage(sys,state,parameters){
 return .5*dot(state.v,mul(sys.M,state.v))+sys.contacts.reduce((s,a,i)=>{
  const p=parameters[i];return s+a.b.energy()+.5*p.tireK*(state.normalDeflection?.[i]??Math.max(0,state.depth[i]))**2+.5*p.springK*(state.travel[i]-p.rest)**2;
 },0);
}
export function coupledAffineStep(sys,state,{dt,parameters,torque,links,external=Array(15).fill(0),normalLaw='clip',treadMode='relative'}){
 const {M,contacts}=sys,{v:v0,depth:depth0,travel:travel0}=state;
 validateStep({dt,v:v0,torque,external,links});validateAffine(state,parameters,normalLaw);
 if(!['relative','absolute'].includes(treadMode))throw Error('unknown tread mode');
 if(!['clip','stateKV','hc'].includes(normalLaw))throw Error('unknown normal law');
 if(normalLaw==='stateKV'&&(!Array.isArray(state.normalDeflection)||state.normalDeflection.length!==4))throw Error('stateKV requires normalDeflection');
 if(normalLaw==='clip'&&state.normalDeflection!==undefined)throw Error('cannot reinterpret stateKV history as clipped KV');
 const snap=contacts.map(({b})=>({x:b.brush.x.slice(),y:b.brush.y.slice(),z:b.brush.z.slice(),qx:b.qx,qy:b.qy,ux:b.lastUx,uy:b.lastUy,fb:b.fallbacks}));
 const restore=()=>contacts.forEach(({b},i)=>{const s=snap[i];b.brush.x.set(s.x);b.brush.y.set(s.y);b.brush.z.set(s.z);b.qx=s.qx;b.qy=s.qy;b.lastUx=s.ux;b.lastUy=s.uy;b.fallbacks=s.fb;});
 const ext=external.slice();for(let i=0;i<5;i++)ext[10+i]+=torque[i];
 const normals=contacts.map(a=>transposeMul(a.full,a.n));
 let v=frictionSolve(M,add(v0,solveSPD(M,scale(ext,dt))),links,dt).v;
 try{
  for(let k=1;k<=200;k++){
   restore();let Q=ext.slice(),loss=0;
   const depth=[],travel=[],loads=[],capacities=[],normalDeflection=[];
   const tire=contacts.map((a,i)=>{
    const p=parameters[i],vn=dot(normals[i],v),sd=v[6+i];
    const d=depth0[i]-dt*vn,s=travel0[i]+dt*sd,elastic=p.tireK*Math.max(0,d);
    const nc=normalLaw==='stateKV'?stateKV({dt,k:p.tireK,c:p.tireC,d,d0:depth0[i],delta0:state.normalDeflection[i]}):null;
    const hc=normalLaw==='hc'?huntCrossley({k:p.tireK,alpha:p.hcAlpha,d,u:-vn}):null;
    const N=nc?nc.N:hc?hc.N:d>0?Math.max(0,elastic-p.tireC*vn):0,D=p.mu*N;
    if(nc)normalDeflection.push(nc.delta);
    depth.push(d);travel.push(s);loads.push(N);capacities.push(D);
    Q=add(Q,scale(normals[i],N));
    Q[6+i]+=-p.springK*(s-p.rest)-p.springC*sd;
    // For positive compression, (elastic-N)*vn is nonnegative even
    // during separation when tensile normal force is clipped to zero.
    const normalLoss=nc?nc.damping:hc?hc.loss:d>0?(elastic-N)*vn:0;
    // Convex normal potential Bregman remainder for backward Euler, including
    // open/contact transitions. No balancing loss inferred from total energy.
    const normalNumerical=nc?nc.numerical:hc?elastic*(d-depth0[i])-.5*p.tireK*(Math.max(0,d)**2-Math.max(0,depth0[i])**2):0;
    loss+=normalLoss+p.springC*sd*sd;
    const kinematics=tireKinematics(a,v,i,treadMode),o=a.b.step(dt,kinematics.vx,kinematics.vy,kinematics.tread,D);
    const F=add(scale(a.fwd,o.fx),scale(a.axle,o.fy));Q=add(Q,transposeMul(a.full,F));
    loss+=o.viscousPower;
    return {...o,kinematics,normalLoss,normalNumerical,normalGapWork:nc?.gapWork??0,springLoss:p.springC*sd*sd,vn,F};
   });
   const rot=frictionSolve(M,add(v0,solveSPD(M,scale(Q,dt))),links,dt),impulses=rot.rows.map(r=>({...r,slip:dot(r.a,v)}));
   let res=sub(mul(M,sub(v,v0)),scale(Q,dt));
   for(const r of impulses)res=add(res,scale(r.a,r.lambda));
   const residual=Math.hypot(...res),frictionResidual=Math.max(0,...impulses.map(r=>Math.abs(clamp(r.lambda+r.slip/r.den,-r.cap,r.cap)-r.lambda)));
   if(residual<1e-9&&frictionResidual<1e-10)return {v,depth,travel,...(normalLaw==='stateKV'?{normalDeflection}:{}),loads,capacities,tire,impulses,residual,frictionResidual,iterations:k,loss:dt*loss+impulses.reduce((s,r)=>s+r.lambda*r.slip,0),externalWork:dt*dot(ext,v)};
   v=add(v,scale(sub(rot.v,v),.55));
  }
  throw Error('affine 15 velocity coupling did not converge');
 }catch(e){restore();throw e;}
}
