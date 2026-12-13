// Synthetic moving-17 benchmark inherited from r6-moving-17-carcass.
import assert from 'node:assert/strict';
import {dot,cross,transposeMul} from './suspension-jacobian.mjs';
import {add,scale,sub} from './suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightInvariants} from './moving-17-upright.mjs';
import {drivetrainLinks} from './drivetrain-rotors.mjs';
import {brushPatch,freshHistory} from './moving-history-patch.mjs';
import {carcassPatch,freshCarcass,totalPatchEnergy} from './moving-patch-carcass.mjs';

export const zeros=n=>Array(n).fill(0),mag=x=>Math.hypot(...x);
export function fixture(speed=8,nx=8,ny=3,weakening='lagged',pressure='cell',patchOptions={}){
  const p={mass:1120,inertia:[1800,2100,500],gravity:[0,-9.81,0],road:{n:[0,1,0],height:0},
    engine:{axis:[0,0,1],Ia:.28,Ip:.14},
    wheels:[1,-1].flatMap(f=>[1,-1].map(side=>({
      base:[side*.76,-.24,f*1.25],guide:[-side*.08,-1,f*.04],mass:45,k:34000,c:2500,
      rest:.09,radius:.3,tireK:220000,hcAlpha:1800/(220000*.015),camber:side*.02,
      gain:side*1.5,Iu:.35,Ia:1.2,Ip:.6
    })))};
  const y=[0,.56,0,0,0,Math.sin(.02),Math.cos(.02),.02,.03,.04,.05,...zeros(5),.08,-.05,
    .5,-.2,speed,.2,-.15,.1,.05,-.1,.03,.08,150,...[1,.8,1.1,.9].map(k=>k*speed/.3),.1,-.1,0,0];
  const {carcassOptions,...options}=patchOptions;
  const patches=p.wheels.map(()=>carcassPatch(brushPatch({nx,ny,transport:'movingPaths',weakening,pressure,...options}),carcassOptions));
  const h=patches.map(b=>freshCarcass(freshHistory(b)));
  return {p,y,patches,h};
}
export function inputs(speed,split,brake){
  const torque=[brake?-20:90,0,0,0,0,4,-4];
  const links=drivetrainLinks({gear:speed>0?6:-6,split,clutch:300,center:120,front:80,rear:100,
    brakes:brake?[400,450,650,700]:zeros(4)});
  return {torque,links};
}

export function measure(p,y,patches,h){
  const a=uprightInvariants(p,y);
  return {...a,E:a.E+patches.reduce((s,b,i)=>s+totalPatchEnergy(b,h[i]),0)};
}

export function check(stats,key,value,bound){
  const e=Math.abs(value);
  assert.ok(e<bound,JSON.stringify({key,value,bound}));
  stats[key]=Math.max(stats[key]??0,e);
}

// Reconstruct spatial impulse from actual endpoint forces and levers,
// independently of the generalized impulse equations in the integrator.
export function audit(stats,prior,p,patches,o,dt,torque){
  const g=uprightGeometry(p,o.state),now=measure(p,o.state,patches,o.histories);
  let F=scale(p.gravity,p.mass),T=cross(g.pos,F);
  const test=(key,e,bound)=>check(stats,key,e,bound);
  for(const [i,w] of g.wheels.entries()){
    const b=o.tire[i],c=w.contact,gravity=scale(p.gravity,w.mass);
    const N=w.tireK*Math.max(0,c.depth)*Math.max(0,1-w.hcAlpha*c.vn);
    const force=add(scale(p.road.n,N),b.F);
    F=add(add(F,gravity),force);
    T=add(T,add(cross(add(g.pos,w.center),gravity),add(cross(c.point,force),b.moment)));
    const Q=add(transposeMul(c.J,b.F),transposeMul(w.rotor.J,b.moment));
    test('wrench',mag(sub(b.Q,Q)),1e-8);
    test('workJ',dt*dot(g.v,Q)+b.work,1e-8);
    test('patchJ',b.balance,1e-8);
    test('interfaceN',b.interfaceResidual,1e-8);
    test('capN',Math.max(b.maxCap,mag(b.F)-N*patches[i].mu),1e-8);
    assert.ok(b.history.z.every(z=>z>=0&&z<=1+1e-12));
    assert.ok(N>=0&&b.plastic>=-1e-10&&b.outflow>=0&&b.upwind>=0);
  }
  for(const r of o.rows){
    const slip=dot(r.a,g.v);
    assert.ok(Math.abs(r.lambda)<=r.cap&&r.lambda*slip>=-1e-9);
    test('shaftGapJ',r.cap*Math.abs(slip)-r.lambda*slip,1e-8);
  }
  test('quat',mag(o.state.slice(3,7))-1,1e-12);
  test('linearImpulse',mag(sub(sub(now.P,prior.P),scale(F,dt))),1e-8);
  test('angularImpulse',mag(sub(sub(now.L,prior.L),scale(T,dt))),1e-8);
  test('actuatorJ',o.state[35]-prior.work-dt*dot(torque,g.v.slice(10)),1e-9);
  test('equation',o.residual,1e-9);
  test('friction',o.frictionResidual,1e-10);
  test('balanceJ',o.balance,1e-7);
  test('ledgerJ',now.E-prior.E+(now.loss-prior.loss)-(now.work-prior.work)+
    Object.values(o.geometry).reduce((s,x)=>s+x,0),1e-7);
  for(const [key,x] of Object.entries(o.terms))assert.ok(x>=-1e-9,key+' '+x);
  stats.steps=(stats.steps??0)+1;
  stats.iterations=Math.max(stats.iterations??0,o.iterations);
  stats.evaluations=Math.max(stats.evaluations??0,o.evaluations);
  stats.rebuilds=(stats.rebuilds??0)+o.rebuilds;
  return now;
}
