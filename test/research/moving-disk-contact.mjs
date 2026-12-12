// Thin circular undeformed rim against a fixed plane n dot x = height.
// Contact force is applied at nominal rim support point, not at the
// projected/deformed footprint. Finite width/crown and steer joints absent.
import {dot,cross,pointJacobian,mul,transposeMul} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
export function diskContact({pos,center,guide,axle,radius,n,height=0,v,index}){
 if(!Number.isFinite(radius)||radius<=0||Math.abs(Math.hypot(...n)-1)>1e-10||Math.abs(Math.hypot(...axle)-1)>1e-10)throw Error('invalid disk geometry');
 const gamma=dot(n,axle),projected=sub(n,scale(axle,gamma)),beta=Math.hypot(...projected);
 if(!(beta>1e-8))throw Error('degenerate disk support');
 const offset=scale(projected,-radius/beta),r=add(center,offset),point=add(pos,r);
 const fwd=scale(cross(axle,n),1/beta),lat=cross(n,fwd);
 const J=pointJacobian(r,guide,index,4).map(a=>[...a,0,0,0,0,0]);
 const spin=cross(axle,offset);
 for(let k=0;k<3;k++)J[k][11+index]=spin[k];
 const velocity=mul(J,v),depth=height-dot(n,point),vn=dot(n,velocity);
 return {point,offset,r,depth,vn,velocity,J,normalRow:transposeMul(J,n),fwd,lat,beta,gamma};
}
