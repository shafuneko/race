// Research candidate: unilateral compliant element with a recovering internal
// compression delta. Signed geometric depth d need not equal delta when open.
// Retain old clipped KV as a diagnostic comparator; do not conflate this
// finite-step continuous map with continuous-time impact force continuity.
export function stateKV({dt,k,c,d,d0,delta0}){
 if(![dt,k,c,d,d0,delta0].every(Number.isFinite)||!(dt>0&&k>0&&c>0&&delta0>=0&&delta0>=d0-1e-12))throw Error('invalid normal contact state');
 const relax=delta0/(1+k*dt/c);
 const delta=Math.max(d,relax),rate=(delta-delta0)/dt;
 // Compute in this form to make opening force exactly zero.
 const N=(k+c/dt)*Math.max(0,d-relax);
 const damping=c*rate*rate;
 const numerical=.5*k*(delta-delta0)**2;
 const gapWork=N*(delta0-d0);
 return {N,delta,damping,numerical,gapWork};
}
// Exact scalar implicit solution, independent of the iterative 15-velocity solver.
// u is the freely predicted closing speed (>0), df=d0+dt*u.
export function scalarClippedKV({dt,k,c,m,u,df}){
 const den=1+dt*c/m+dt*dt*k/m;
 const N=(k*df+c*u)/den,d=(df-dt*dt*c*u/m)/den;
 return {openValid:df<=0,closedValid:N>0&&d>0,N,d,threshold:dt*dt*c*u/m};
}
export function scalarStateKV({dt,k,c,m,df,delta0}){
 const relax=delta0/(1+k*dt/c),a=k+c/dt;
 const N=a*Math.max(0,df-relax)/(1+a*dt*dt/m);
 return {N,d:df-dt*dt*N/m};
}
