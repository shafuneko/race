// Rigid tangent patch attached to the geometric rim support of a circular
// disk on a fixed plane. Motion relative to this frame is not road slip.
import {cross,dot,mul} from './suspension-jacobian.mjs';

export function materialFlow(g,v){
  const n=cross(g.fwd,g.lat),beta=dot(g.lat,g.axle),gamma=dot(n,g.axle);
  if(!(beta>1e-8&&Math.abs(beta*beta+gamma*gamma-1)<1e-10&&g.R>0))
    throw Error('invalid support frame');
  // omega = yaw*n + inclinationRate*fwd + roll*axle in this basis.
  const omega=mul(g.angularJ,v),roll=dot(omega,g.lat)/beta;
  const twist=gamma*roll,yaw=dot(omega,n)-twist,tread=g.R*roll;
  if(![yaw,twist,tread].every(Number.isFinite))throw Error('invalid support rate');
  return {yaw,roll,twist,tread};
}

// First directional sweep: dy/dt = twist * xForward. At each column center
// this is a translation of the piecewise constant lateral reconstruction.
// Mix whole longitudinal polynomials, charging the variance independently.
export function lateralSweep(p,h,twist,dt){
  if(twist===0)return {history:h,remap:0,outflow:0};
  const {nx,ny,n,kx,ky}=p,keys=['x','y','bx','by','z'];
  if(p.weakening==='cascade')keys.push('w');
  const next=Object.fromEntries(keys.map(k=>[k,Array(n)]));
  const value=(k,i)=>i===-1?(k==='z'||k==='w'?1:0):h[k][i];
  function energyDifference(a,b){
    const d=k=>value(k,a)-value(k,b);
    return ((d('x')**2+d('bx')**2/12)/kx+(d('y')**2+d('by')**2/12)/ky)/(2*n);
  }
  let remap=0,outflow=0;
  for(let i=0;i<nx;i++){
    const x=p.length*(.5-(i+.5)/nx),shift=dt*twist*x*ny/p.width;
    const whole=Math.floor(Math.abs(shift)),f=Math.abs(shift)-whole,dir=Math.sign(shift);
    const row=j=>j<0||j>=ny?-1:j*nx+i;
    for(let j=0;j<ny;j++){
      const k=row(j),a=row(j-dir*whole),b=row(j-dir*(whole+1));
      for(const key of keys)next[key][k]=(1-f)*value(key,a)+f*value(key,b);
      remap+=f*(1-f)*energyDifference(a,b);
      const cellsToEdge=dir>0?ny-1-j:j;
      outflow+=Math.min(1,Math.max(0,Math.abs(shift)-cellsToEdge))*energyDifference(k,-1);
    }
  }
  return {history:next,remap,outflow};
}
