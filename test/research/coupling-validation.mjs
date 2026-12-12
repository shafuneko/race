// Entry validation for research frozen/affine step; not production input policy.
export function vector(x,n,name,{nonnegative=false}={}){
 if(!Array.isArray(x)||x.length!==n||!Array.from(x).every(v=>Number.isFinite(v)&&(!nonnegative||v>=0)))throw Error('invalid '+name);
}
export function validateStep({dt,v,torque,external,links}){
 if(!Number.isFinite(dt)||dt<=0)throw Error('invalid dt');
 vector(v,15,'velocity');vector(torque,5,'torque');vector(external,15,'external');
 if(!Array.isArray(links))throw Error('invalid links');
 for(const l of links){
  if(!l||!Number.isFinite(l.capacity)||l.capacity<0)throw Error('invalid link capacity');
  vector(l.a,5,'link row');if(!l.a.some(x=>x!==0))throw Error('invalid zero link row');
 }
}
export function validateAffine(state,parameters,normalLaw){
 vector(state.depth,4,'depth');vector(state.travel,4,'travel');
 if(!Array.isArray(parameters)||parameters.length!==4)throw Error('invalid parameters');
 for(const p of parameters){
  if(!p||!Number.isFinite(p.tireK)||p.tireK<=0)throw Error('invalid tireK');
  for(const key of ['tireC','springK','springC','mu']){
   if(!Number.isFinite(p[key])||p[key]<0)throw Error('invalid '+key);
  }
  if(!Number.isFinite(p.rest))throw Error('invalid rest');
  if(normalLaw==='hc'&&(!Number.isFinite(p.hcAlpha)||p.hcAlpha<0))throw Error('invalid hcAlpha');
  if(normalLaw==='stateKV'&&p.tireC<=0)throw Error('invalid tireC for stateKV');
 }
 if(normalLaw==='stateKV'){
  vector(state.normalDeflection,4,'normalDeflection',{nonnegative:true});
  if(state.normalDeflection.some((d,i)=>d<state.depth[i]-1e-12))throw Error('invalid normalDeflection geometry');
 }else if(state.normalDeflection!==undefined)throw Error('unexpected normalDeflection');
}
