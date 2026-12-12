// Partial-pivoted linear solve for a scaled Newton increment.
// Singular numerical Jacobians trigger the residual-descent fallback.
export function solveDense(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let k=0;k<n;k++){
  let p=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[p][k]))p=i;
  if(!Number.isFinite(M[p][k])||Math.abs(M[p][k])<1e-12)return null;
  [M[p],M[k]]=[M[k],M[p]];
  for(let i=k+1;i<n;i++){
   const a=M[i][k]/M[k][k];for(let j=k;j<=n;j++)M[i][j]-=a*M[k][j];
  }
 }
 const x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let a=M[i][n];for(let j=i+1;j<n;j++)a-=M[i][j]*x[j];x[i]=a/M[i][i];}
 return x.every(Number.isFinite)?x:null;
}
