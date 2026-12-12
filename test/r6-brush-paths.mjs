import assert from 'node:assert/strict';
import {dot} from './research/suspension-jacobian.mjs';
import {brushPatch,freshHistory,advancePatch,historyEnergy} from './research/moving-history-patch.mjs';
import {MaterialScalarPlasticBrush} from './research/brush-material-scalar-plastic.mjs';
import {brushForce} from './research/brush-steady.mjs';
import {pathSegment} from './research/brush-paths.mjs';

const patch=opts=>brushPatch({transport:'paths',ny:1,...opts});
const geom=p=>({fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,
  angularJ:[[0,0,1,0],[0,0,0,1],[0,0,0,0]],rows:p.p.map((_,i)=>{
    const x=p.length*(.5-(i%p.nx+.5)/p.nx),y=p.width*((Math.floor(i/p.nx)+.5)/p.ny-.5);
    return {r:[y,0,x],x:[1,0,-1,-y],y:[0,1,0,x]};
  })});
const stats={steps:0};
function check(name,error,bound,detail={}){
  assert.ok(error>=0&&error<bound,JSON.stringify({name,error,bound,...detail}));
  stats[name]=Math.max(stats[name]??0,error);
}
function step(p,h,g,v,load,dt){
  const old=historyEnergy(p,h),o=advancePatch(p,h,g,v,load,dt);
  stats.steps++;
  const E=historyEnergy(p,o.history);
  check('balance',Math.abs(E-old+o.plastic+o.temporal+o.remap+o.limiter+o.outflow-o.work),1e-9);
  check('work',Math.abs(o.work+dt*dot(o.Q,v)),1e-9);
  check('cap',o.maxCap,1e-8);
  check('totalExcess',Math.max(0,Math.hypot(...o.F)-p.mu*load),1e-8);
  check('moment',Math.abs(o.Q[3]-o.moment[1]),1e-9);
  assert.ok(o.plastic>=-1e-11&&o.temporal>=0&&o.remap>=0&&o.limiter>=0&&o.outflow>=0);
  assert.ok(o.history.z.every(z=>z>=0&&z<=1+1e-13));
  if(!load)assert.ok(E===0&&o.history.z.every(z=>Math.abs(z-1)<1e-13));
  return o;
}

// Independent space-time integral for a fresh elastic patch. At age t the
// spatial mean age is t - t^2/(2R) until a complete residence time R.
for(const nx of [1,8,17])for(const V of [-30,0,30])for(const C of [1e-12,.125,.9999999999999999,1,1.0000000000000002,2.35,18,75]){
  const p=patch({nx}),dt=V===0?.001:C*p.length/(nx*Math.abs(V)),g=geom(p);
  const sx=.25,sy=-.125,R=p.length/Math.abs(V),t=Math.min(R,dt);
  const age=t-.5*t*t/R,avg=(.5*t*t-t*t*t/(6*R)+(dt-t)*age)/dt;
  const o=step(p,freshHistory(p),g,[V-sx,-sy,V,0],1e9,dt);
  for(const [a,b,k,s] of [[o.F[2],o.history.x,p.kx,sx],[o.F[0],o.history.y,p.ky,sy]]){
    check('freshMeanN',Math.abs(a-k*s*avg),1e-8,{nx,V,C});
    check('freshEndN',Math.abs(b.reduce((x,y)=>x+y,0)/nx-k*s*age),1e-8);
  }
}

// A subcycled call must integrate the same law on each substep, with
// the impulse summed over the macro step, including through-flow.
for(const V of [-50,0,50]){
  const p=patch({nx:5,ny:2}),g=geom(p),v=[V-.5,.25,V,1.5];
  let h=freshHistory(p),work=0,F=[0,0,0];
  const o=step({...p,substeps:4},h,g,v,2500,.008);
  for(let j=0;j<4;j++){
    const a=step(p,h,g,v,2500,.002);
    work+=a.work;F=F.map((x,i)=>x+a.F[i]/4);h=a.history;
  }
  assert.deepEqual(o.history,h);
  assert.deepEqual(o.F,F);
  assert.equal(o.work,work);
}

// Loading, release and opposite yield at zero advection. The exact scalar
// material solver is independent of path cuts and anisotropic return.
for(const D of [0,500,3500])for(const dt of [.00025,.001,.004]){
  const p=patch({nx:1,ratio:1,mu:1}),g=geom(p),ref=new MaterialScalarPlasticBrush({C:90000,D});
  let h=freshHistory(p);
  for(let i=0;i<120;i++){
    const s=i%9===0?0:.7*Math.sin(i*.27),r=ref.step(dt,s,0);
    const o=step(p,h,g,[-s,0,0,0],D,dt);
    check('scalarForceN',Math.abs(o.history.x[0]-r.force),1e-8);
    check('scalarWorkJ',Math.max(Math.abs(o.work-r.work),Math.abs(o.plastic-r.plastic)),1e-10);
    h=o.history;
  }
}

// At fixed isotropic capacity, starting on the circle perpendicular to a
// constant loading direction, associated sliding has exact x/D=tanh(Kst/D),
// y/D=sech(Kst/D). Check non-collinear flow, work and time convergence.
{
  const p=patch({nx:1,ratio:1,Cy:90000}),s=.25,D=1200,T=.008,a=p.kx*s*T/D;
  const ref=[D*Math.tanh(a),D/Math.cosh(a)],work=D*D/p.kx*Math.log(Math.cosh(a));
  let last;
  for(const m of [8,16,32,64,128,256]){
    let x=0,y=D,W=0;
    for(let j=0;j<m;j++){
      const o=pathSegment(p,x,y,1,s,0,D,T/m);
      x=o.x;y=o.y;W+=s*o.ix;
    }
    const error=Math.hypot(x-ref[0],y-ref[1]),workError=Math.abs(W-work);
    if(last)assert.ok(error<.6*last.error&&workError<.6*last.workError);
    console.log(JSON.stringify({case:'circle',m,error,workError}));
    last={error,workError};
  }
}

// Steady affine profile is a fixed point for fractional and multiple shifts.
// Advance from zero for 15 residence times as in the split comparator.
for(const nx of [8,16,32])for(const C of [.125,.5,1,2,2.75,48]){
  const p=patch({nx}),g=geom(p),V=10,dt=C*p.length/(nx*V),s=.125;
  let h=freshHistory(p),o;
  for(let j=0;j<Math.ceil(15*nx/C);j++){o=step(p,h,g,[V-s,0,V,0],1e9,dt);h=o.history;}
  check('steadyRelative',Math.abs(o.F[2]/(90000*s/V)-1),1e-10,{nx,C});
}

// Joint refinement against the exact parabolic-pressure isotropic cubic
// law. Nonuniform capacities, combined slip, reverse the direction as well.
for(const sign of [-1,1]){
  const V=sign*10,sx=.4,sy=-.3,D=3000,ref=brushForce(V-sx,-sy,V,90000,90000,D);
  const errors=[];
  for(const nx of [8,16,32,64,128]){
    const p=patch({nx,Cy:90000,mu:1,ratio:1}),g=geom(p),dt=p.length/(nx*Math.abs(V));
    let h=freshHistory(p),o;
    for(let j=0;j<2*nx;j++){o=step(p,h,g,[V-sx,-sy,V,0],D,dt);h=o.history;}
    const error=Math.hypot(o.F[2]-ref.fx,o.F[0]-ref.fy);
    errors.push(error);
    console.log(JSON.stringify({case:'cubic',V,nx,dt,error}));
  }
  assert.ok(errors.at(-1)<errors[0]/8);
}

for(const substeps of [1,4])for(const nx of [8,16,32])for(const dt of [.000125,.0005,.002])for(const speed of [-30,-1,0,1,30]){
  const p=patch({nx,ny:3,substeps}),g=geom(p);
  let h=freshHistory(p);
  for(let i=0;i<100;i++){
    const V=i%20<15?speed:-speed,v=[V+.4*Math.sin(i*.2),.3*Math.cos(i*.1),V,3*Math.cos(i*.13)];
    const o=step(p,h,g,v,i%25<5?0:3500,dt);
    h=o.history;
  }
}
console.log(JSON.stringify({case:'paths',...stats}));
