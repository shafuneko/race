// Rotational network reference. Fixed ideal gear ratio and prescribed clutch/LSD
// and brake capacities. Each dissipative element has a relative-speed row a.
// Torque impulse on rotors = -a^T lambda, |lambda|<=dt*capacity.
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
export function solveRotors({dt,inertia,omega,torque,links}){
 const n=inertia.length;
 if(!(dt>0&&inertia.every(x=>Number.isFinite(x)&&x>0)&&omega.length===n&&torque.length===n&&[...omega,...torque].every(Number.isFinite)))throw Error('invalid rotor state');
 const free=omega.map((x,i)=>x+dt*torque[i]/inertia[i]),v=free.slice();
 const rows=links.map(({a,capacity,name})=>{
  if(a.length!==n||!a.every(Number.isFinite)||!Number.isFinite(capacity)||capacity<0)throw Error('invalid link');
  const inv=a.map((x,i)=>x/inertia[i]),den=dot(a,inv);
  if(!(den>0))throw Error('zero link row');
  return {a,inv,den,cap:dt*capacity,lambda:0,name};
 });
 let residual=Infinity;
 for(let k=1;k<=2000;k++){
  for(const r of rows){
   const next=clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap),d=next-r.lambda;
   r.lambda=next;for(let i=0;i<n;i++)v[i]-=r.inv[i]*d;
  }
  // Projected stationarity residual measured in impulse units.
  residual=Math.max(0,...rows.map(r=>Math.abs(clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap)-r.lambda)));
  if(residual<1e-12){
   const impulses=rows.map(r=>({name:r.name,a:r.a,lambda:r.lambda,slip:dot(r.a,v),cap:r.cap}));
   return {omega:v,impulses,residual,iterations:k};
  }
 }
 throw Error('rotor friction network did not converge: '+residual);
}
export function drivetrainLinks({gear,split,clutch,center,front,rear,brakes}){
 const rows=[],f=split,r=1-split;
 if(gear!==0)rows.push({name:'clutch',a:[1,-gear*f/2,-gear*f/2,-gear*r/2,-gear*r/2],capacity:clutch});
 if(f>0&&r>0)rows.push({name:'center',a:[0,.5,.5,-.5,-.5],capacity:center});
 if(f>0)rows.push({name:'frontLSD',a:[0,1,-1,0,0],capacity:front});
 if(r>0)rows.push({name:'rearLSD',a:[0,0,0,1,-1],capacity:rear});
 for(let i=0;i<4;i++){const a=[0,0,0,0,0];a[i+1]=1;rows.push({name:'brake'+i,a,capacity:brakes[i]});}
 return rows;
}
