// First-order simultaneous endpoint reference. No free-flight predictor or
// split contact kick. All trial histories start at the old accepted state.
import {dot,cross,mul,transposeMul,solveSPD} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightInvariants} from './moving-17-upright.mjs';
import {patchRows} from './moving-history-patch.mjs';
import {advanceCarcass,totalPatchEnergy} from './moving-patch-carcass.mjs';
import {solveShaftMetric17} from './moving-17-shaft-impulse.mjs';
import {implicitRoot} from './implicit-root.mjs';
import {validateResolution} from './brush-material.mjs';
import {vector} from './coupling-validation.mjs';

const zeros=n=>Array(n).fill(0),sum=obj=>Object.values(obj).reduce((s,x)=>s+x,0);
const positive=x=>Number.isFinite(x)&&x>0;
export function validateImplicit17(p,y,patches,histories,links,dt,torque){
  if(!positive(dt)||!p.road||p.diagnosticPatch||!positive(p.mass)||p.wheels?.length!==4||
     patches?.length!==4||histories?.length!==4||!Array.isArray(links))throw Error('invalid implicit input');
  vector(y,37,'upright state');vector(torque,7,'torque');vector(p.gravity,3,'gravity');
  vector(p.inertia,3,'body inertia');
  if(!p.inertia.every(positive)||![p.engine.Ia,p.engine.Ip].every(positive))throw Error('invalid inertia');
  for(const [a,n] of [[p.road.n,3],[p.engine.axis,3],[y.slice(3,7),4]]){
    vector(a,n,'orientation');
    if(Math.abs(Math.hypot(...a)-1)>1e-10)throw Error('invalid unit vector');
  }
  for(const link of links){
    vector(link?.a,5,'shaft row');
    if(!link.a.some(x=>x!==0)||!Number.isFinite(link.capacity*dt)||!Number.isFinite(link.capacity)||link.capacity<0)
      throw Error('invalid shaft link');
  }
  for(let i=0;i<4;i++){
    const w=p.wheels[i],b=patches[i],h=histories[i];
    if(!w||!b||!h)throw Error('invalid wheel input');
    if(![w.mass,w.Ip,w.Ia,w.Iu,w.radius,w.tireK].every(positive)||
       ![w.k,w.c,w.hcAlpha].every(x=>Number.isFinite(x)&&x>=0)||
       ![w.camber,w.gain,w.rest].every(Number.isFinite))throw Error('invalid wheel');
    vector(w.guide,3,'guide');vector(w.base,3,'base');
    if(!['upwind','linearRemap','paths','movingPaths','material'].includes(b.transport)||
       ![b.nx,b.ny,b.substeps].every(k=>Number.isInteger(k)&&k>0)||b.n!==b.nx*b.ny||
       (b.transport==='upwind'&&b.substeps!==1)||
       ![b.length,b.width,b.kx,b.ky,b.tau,b.v0,b.ratio].every(positive)||
       b.ratio>1||!Number.isFinite(b.mu)||b.mu<0)throw Error('invalid patch law');
    vector(b.p,b.n,'pressure',{nonnegative:true});
    if(Math.abs(b.p.reduce((x,y)=>x+y,0)/b.n-1)>1e-10)throw Error('invalid pressure normalization');
    const material=b.transport==='material';
    for(const key of material||b.transport==='upwind'?['x','y','z']:['x','y','z','bx','by'])vector(h[key],b.n,'brush '+key);
    if(h.z.some(x=>x<0||x>1+1e-12))throw Error('invalid weakening history');
    if(b.resolution!==undefined)validateResolution(b,h);
    if(material){
      if(b.nx<2||b.ny<2||b.pressure!=='parabolic'||!(b.weakening==='cascade'||b.weakening==='none'&&b.ratio===1))
        throw Error('invalid material model');
      vector(h.X,b.n,'material X');vector(h.Y,b.n,'material Y');
      if(h.X.some(x=>Math.abs(x)>b.length/2)||h.Y.some(y=>Math.abs(y)>b.width/2))
        throw Error('invalid material position');
    }else if(!['lagged','cascade'].includes(b.weakening??'lagged'))throw Error('invalid weakening');
    if(!material&&!['cell','faces'].includes(b.pressure??'cell'))throw Error('invalid pressure model');
    if(b.pressure==='faces'){
      if(b.weakening!=='cascade'||b.nx<2)throw Error('invalid face pressure');
      vector(b.left,b.n,'left pressure',{nonnegative:true});vector(b.right,b.n,'right pressure',{nonnegative:true});
      for(let j=0;j<b.n;j++){
        if((b.left[j]+b.right[j])/2!==b.p[j]||b.left[j]!==((j%b.nx)?b.right[j-1]:0)||
           ((j+1)%b.nx===0&&b.right[j]!==0))throw Error('inconsistent face pressure');
      }
    }
    if(material||b.weakening==='cascade'){
      if(!['paths','movingPaths','material'].includes(b.transport))throw Error('invalid memory transport');
      vector(h.w,b.n,'activation history');
      if(h.w.some(w=>w<0||w>1+1e-12))throw Error('invalid activation history');
    }
    if(b.carcass){
      const offset=b.carcass.offset??'nominal';
      if(!['shear','nominal'].includes(offset)||offset==='shear'&&b.resolution?.scheme!=='tread')
        throw Error('invalid carcass offset');
      vector(h.q,2,'carcass q');vector(h.u,2,'carcass rate');
      for(const a of [b.carcass.K,b.carcass.C]){
        vector(a,2,'carcass coefficients');
        if(!a.every(positive))throw Error('invalid carcass coefficients');
      }
    }
  }
}

// Left multiplication by exp(dt * world angular velocity / 2).
function endpoint(y,v,dt){
  const w=v.slice(3,6),r=Math.hypot(...w),angle=.5*dt*r;
  const a=scale(w,r===0?.5*dt:Math.sin(angle)/r),c=Math.cos(angle),b=y.slice(3,6);
  const q=[...add(add(scale(b,c),scale(a,y[6])),cross(a,b)),c*y[6]-dot(a,b)];
  return [...add(y.slice(0,3),scale(v.slice(0,3),dt)),...scale(q,1/Math.hypot(...q)),
    ...add(y.slice(7,18),scale(v.slice(6),dt)),...v,y[35],y[36]];
}

function angularParts(g){
  return [g.engine,...g.wheels.flatMap(w=>[w.carrier,w.rotor])];
}

// Sum endpoint virtual impulses of the constituents. The first six rows
// enforce world P and world-origin L, including moving orbital levers.
function mechanics(p,g0,g,dt,torque,tire){
  const {V,w,v}=g,dpos=scale(V,dt),dV=sub(V,g0.V),dw=sub(w,g0.w);
  const bodySpin=sub(mul(g.I,w),mul(g0.I,g0.w));
  let eq=[...scale(sub(dV,scale(p.gravity,dt)),p.mass),...bodySpin,...zeros(4),...scale(torque,-dt)];
  let orbit=scale(cross(dpos,g0.V),p.mass);
  const terms={massTime:.5*p.mass*dot(dV,dV),angularTime:.5*dot(dw,mul(g0.I,dw)),
    suspensionTime:0,suspensionDamping:0,normalTime:0,normalDamping:0};
  const geometry={rotatingInertia:.5*dot(w,sub(mul(g.I,w),mul(g0.I,w))),gravity:0,normal:0};
  const old=angularParts(g0);
  for(const [j,r] of angularParts(g).entries()){
    const a=old[j],d=sub(r.omega,a.omega);
    eq=add(eq,transposeMul(r.J,sub(r.L,a.L)));
    terms.angularTime+=.5*dot(d,mul(a.I,d));
    geometry.rotatingInertia+=.5*dot(r.omega,sub(r.L,mul(a.I,r.omega)));
  }
  for(let i=0;i<4;i++){
    const a=g0.wheels[i],b=g.wheels[i],c=b.contact,ds=dt*v[6+i];
    const dv=sub(b.velocity,a.velocity),dx=add(dpos,sub(b.center,a.center));
    eq=add(eq,transposeMul(b.J,scale(sub(dv,scale(p.gravity,dt)),b.mass)));
    orbit=add(orbit,scale(cross(dx,a.velocity),b.mass));
    eq[6+i]+=dt*(b.k*(g.s[i]-b.rest)+b.c*v[6+i]);
    eq=sub(eq,scale(add(transposeMul(c.J,c.F),tire[i].Q),dt));
    terms.massTime+=.5*b.mass*dot(dv,dv);
    terms.suspensionTime+=.5*b.k*ds*ds;
    terms.suspensionDamping+=dt*b.c*v[6+i]**2;
    terms.normalDamping+=dt*c.loss;
    const d0=a.contact.depth,d1=c.depth,compression=Math.max(0,d1);
    terms.normalTime+=b.tireK*(.5*(compression-Math.max(0,d0))**2+compression*Math.max(0,-d0));
    geometry.gravity+=b.mass*dot(p.gravity,sub(dx,scale(b.velocity,dt)));
    geometry.normal+=b.tireK*compression*(-dt*c.vn-(d1-d0));
  }
  for(let i=0;i<3;i++)eq[i+3]+=orbit[i];
  geometry.orbit=dot(w,orbit);
  return {eq,terms,geometry};
}

export function implicitStep17(p,y,patches,histories,links,dt,torque=zeros(7),options={}){
  validateImplicit17(p,y,patches,histories,links,dt,torque);
  const g0=uprightGeometry(p,y);
  const evaluate=v=>{
    const state=endpoint(y,v,dt),g=uprightGeometry(p,state);
    const tire=g.wheels.map((w,i)=>{
      const rows=patchRows(patches[i],w,p.road.n);
      return advanceCarcass(patches[i],histories[i],rows,v,w.contact.N,dt);
    });
    const {eq,terms,geometry}=mechanics(p,g0,g,dt,torque,tire);
    // Eliminate shaft multipliers in the trial mass metric. Only the full
    // equations at v (not the inner solver's velocity) can accept a step.
    const shaft=solveShaftMetric17(g.M,sub(v,solveSPD(g.M,eq)),links,dt);
    const rows=shaft.rows.map(r=>({...r,slip:dot(r.a,v)}));
    let frictionResidual=0;
    terms.shaftPhysical=0;
    for(const r of rows){
      for(let i=0;i<17;i++)eq[i]+=r.a[i]*r.lambda;
      const projected=Math.max(-r.cap,Math.min(r.cap,r.lambda+r.slip/r.den));
      frictionResidual=Math.max(frictionResidual,Math.abs(projected-r.lambda));
      terms.shaftPhysical+=r.slip*r.lambda;
    }
    const residual=Math.hypot(...eq),accepted=residual<1e-9&&frictionResidual<1e-10;
    return {state,tire,rows,residual,frictionResidual,terms,geometry,accepted,defect:sub(v,shaft.v)};
  };
  const weights=g0.M.map((r,i)=>Math.sqrt(r[i]));
  const a=implicitRoot(evaluate,g0.v,weights,options);
  const {state,v,tire,terms,geometry}=a;
  for(const key of ['plastic','temporal','release','upwind','outflow','carcassDamping','carcassTemporal'])
    terms[key]=tire.reduce((s,t)=>s+(t[key]??0),0);
  const work=dt*dot(torque,v.slice(10)),loss=sum(terms);
  state[35]+=work;state[36]+=loss;
  const dTire=tire.reduce((s,t,i)=>s+t.energy-totalPatchEnergy(patches[i],histories[i]),0);
  const dE=uprightInvariants(p,state).E-uprightInvariants(p,y).E+dTire;
  // Signed geometric work discrepancies stay out of the loss accumulator.
  const defect=dE+loss-work,balance=defect+sum(geometry);
  if(!Number.isFinite(balance))throw Error('invalid implicit energy');
  return {state,tire,histories:tire.map(t=>t.history),rows:a.rows,terms,geometry,work,loss,defect,balance,
    residual:a.residual,frictionResidual:a.frictionResidual,iterations:a.iterations,
    evaluations:a.evaluations,rebuilds:a.rebuilds};
}
