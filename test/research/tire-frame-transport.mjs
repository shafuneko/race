// Frame geometry reference, NOT a chosen physical evolution law for the footprint.
// Tangent frame has orthonormal columns e1,e2 with n=e1 cross e2.
// Distinguish passive re-expression, material co-rotation, and normal-only transport.
export const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
export const mul=(A,x)=>A.map(r=>dot(r,x));
const transpose=A=>A[0].map((_,i)=>A.map(r=>r[i]));
const mm=(A,B)=>A.map(r=>transpose(B).map(c=>dot(r,c)));
export const norm=a=>Math.hypot(...a);
export const diag=(x,y)=>[[x,0],[0,y]];
export function frame(e1,e2){
 if(e1.length!==3||e2.length!==3||![...e1,...e2].every(Number.isFinite)||Math.abs(norm(e1)-1)>1e-10||Math.abs(norm(e2)-1)>1e-10||Math.abs(dot(e1,e2))>1e-10)throw Error('invalid tangent frame');
 return {e1:[...e1],e2:[...e2],n:cross(e1,e2)};
}
export const world=(F,x)=>add(scale(F.e1,x[0]),scale(F.e2,x[1]));
export const local=(F,x)=>[dot(F.e1,x),dot(F.e2,x)];
export const energy=(K,q)=>.5*dot(q,mul(K,q));
export function rotation(axis,theta){
 if(axis.length!==3||Math.abs(norm(axis)-1)>1e-10||!Number.isFinite(theta))throw Error('invalid rotation');
 const c=Math.cos(theta),s=Math.sin(theta);
 return v=>add(add(scale(v,c),scale(cross(axis,v),s)),scale(axis,(1-c)*dot(axis,v)));
}
export function normalRotation(n0,n1){
 const c=dot(n0,n1);
 if(c< -1+1e-10)throw Error('antipodal normal requires a specified transport path');
 const u=cross(n0,n1);
 return v=>add(add(v,cross(u,v)),scale(cross(u,cross(u,v)),1/(1+c)));
}
// Q maps old tangent components after an explicitly supplied physical transport
// into the destination frame. It must be an isometry of the tangent plane.
export function tangentMap(oldFrame,newFrame,transport=v=>v){
 const a=transport(oldFrame.e1),b=transport(oldFrame.e2);
 if(Math.abs(dot(a,newFrame.n))>1e-10||Math.abs(dot(b,newFrame.n))>1e-10||Math.abs(norm(a)-1)>1e-10||Math.abs(norm(b)-1)>1e-10||Math.abs(dot(a,b))>1e-10)throw Error('transport does not map tangent frames isometrically');
 const Q=[local(newFrame,a),local(newFrame,b)];
 const T=transpose(Q);
 if(Math.abs(T[0][0]*T[1][1]-T[0][1]*T[1][0]-1)>1e-10)throw Error('transport must preserve orientation');
 return T;
}
export const transformTensor=(Q,K)=>mm(mm(Q,K),transpose(Q));
// Transform deformation, force and velocity-like warm start. Scalars such as
// weakening state remain unchanged. No cell remapping/advection is implied.
export function transformHistory(Q,h){
 return {K:transformTensor(Q,h.K),C:transformTensor(Q,h.C),q:mul(Q,h.q),u:mul(Q,h.u),f:mul(Q,h.f),z:h.z};
}
// If actual material stiffness is changed, report the storage change at fixed
// deformation. It is not numerical dissipation; it requires physical work/accounting.
export const stiffnessStorageChange=(q,Kold,Knew)=>energy(Knew,q)-energy(Kold,q);
