// Scalar normal contact comparison, n=1 Hunt-Crossley-type law.
// Positive compression d, closing speed u=-vn. No external forces.
// alpha has units s/m, chosen for comparison only, not calibrated.
export function huntCrossley({k,alpha,d,u}){
 if(![k,alpha,d,u].every(Number.isFinite)||k<=0||alpha<0)throw Error('invalid HC input');
 const elastic=k*Math.max(0,d),N=elastic*Math.max(0,1+alpha*u);
 return {N,loss:(N-elastic)*u};
}
export function hcStep({dt,k,alpha,m,d0,u0}){
 if(![dt,k,alpha,m,d0,u0].every(Number.isFinite)||dt<=0||k<=0||alpha<0||m<=0)throw Error('invalid HC step');
 const df=d0+dt*u0;
 if(df<=0||1+alpha*u0<=0)return {N:0,d:df,u:u0,loss:huntCrossley({k,alpha,d:df,u:u0}).loss};
 // On positive-force branch, d and (1+alpha*u) both decrease with N.
 // Bracket at geometric contact loss, where force vanishes.
 let lo=0,hi=m*df/(dt*dt);
 const evalAt=N=>{const u=u0-dt*N/m,d=d0+dt*u;return {u,d,...huntCrossley({k,alpha,d,u})};};
 for(let i=0;i<80;i++){const mid=(lo+hi)/2;if(evalAt(mid).N>mid)lo=mid;else hi=mid;}
 const N=(lo+hi)/2,o=evalAt(N);
 return {...o,N,residual:o.N-N};
}
// Continuous unforced impact restitution from the separable ODE:
// m*u*du/dd = -k*d*(1+alpha*u). At return to d=0,
// alpha*u-ln(1+alpha*u) equals its incoming value.
export function hcRestitution(alpha,u){
 if(alpha===0)return 1;
 const target=alpha*u-Math.log1p(alpha*u);let lo=0,hi=Math.min(u,(1-1e-15)/alpha);
 for(let i=0;i<80;i++){
  const r=(lo+hi)/2,f=-alpha*r-Math.log1p(-alpha*r);
  if(f<target)lo=r;else hi=r;
 }
 return (lo+hi)/(2*u);
}
