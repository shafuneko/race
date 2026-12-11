// Frozen-configuration generalized velocity/force reference.
// qdot = world body linear velocity (3), world angular velocity (3), travel rates (N).
// A travel derivative is a world vector per metre of suspension coordinate.
// Wheel center and contact levers need not coincide. No empirical force relocation.
export const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function pointJacobian(r,a,index,n){
 const j=Array.from({length:3},()=>Array(6+n).fill(0));
 for(let k=0;k<3;k++){
  j[k][k]=1;j[k][6+index]=a[k];
  for(let axis=0;axis<3;axis++){const unit=[0,0,0];unit[axis]=1;j[k][3+axis]=cross(unit,r)[k];}
 }
 return j;
}
export const mul=(A,x)=>A.map(r=>dot(r,x));
export function transposeMul(A,x){return A[0].map((_,i)=>A.reduce((s,r,k)=>s+r[i]*x[k],0));}
export function massMatrix(bodyMass,inertiaWorld,wheels){
 const n=6+wheels.length,A=Array.from({length:n},()=>Array(n).fill(0));
 for(let k=0;k<3;k++){A[k][k]=bodyMass;for(let l=0;l<3;l++)A[k+3][l+3]=inertiaWorld[k][l];}
 for(let i=0;i<wheels.length;i++){
  const w=wheels[i],j=pointJacobian(w.center,w.axis,i,wheels.length);
  for(let k=0;k<n;k++)for(let l=0;l<n;l++)for(let a=0;a<3;a++)A[k][l]+=w.mass*j[a][k]*j[a][l];
 }
 return A;
}
export function solveSPD(A,b){
 const n=b.length,L=Array.from({length:n},()=>Array(n).fill(0));
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
  let v=A[i][j];for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];
  if(i===j){if(!(v>0))throw Error('non-positive mass matrix');L[i][j]=Math.sqrt(v);}
  else L[i][j]=v/L[j][j];
 }
 const y=Array(n).fill(0),x=Array(n).fill(0);
 for(let i=0;i<n;i++){let v=b[i];for(let j=0;j<i;j++)v-=L[i][j]*y[j];y[i]=v/L[i][i];}
 for(let i=n-1;i>=0;i--){let v=y[i];for(let j=i+1;j<n;j++)v-=L[j][i]*x[j];x[i]=v/L[i][i];}
 return x;
}
