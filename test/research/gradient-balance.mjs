// World-coordinate reconstruction using endpoint mass properties.
import assert from 'node:assert/strict';
import {dot,cross,mul} from './suspension-jacobian.mjs';
import {add,sub,scale,rotate} from './suspension-dynamics-3d.mjs';
import {measure,mag,check} from './implicit-fixture.mjs';

export const totalMass=p=>p.wheels.reduce((m,w)=>m+w.mass,p.mass);
export function center(p,y){
  return p.wheels.reduce((x,w,i)=>{
    const r=rotate(y.slice(3,7),add(w.base,scale(w.guide,y[7+i])));
    return add(x,scale(r,w.mass/totalMass(p)));
  },y.slice(0,3));
}
export function auditGradient(stats,p,patches,y,prev,o,torque){
  const {dt,state,mid}=o,now=measure(p,state,patches,o.histories);
  let force=scale(p.gravity,totalMass(p));
  let moment=cross(scale(add(center(p,y),center(p,state)),.5),force);
  const test=(name,val,bound)=>check(stats,name,val,bound);
  for(const [i,w] of o.wheels.entries()){
    const c=w.contact,t=o.tire[i],b=patches[i],f=add(c.F,t.F);
    force=add(force,f);
    moment=add(moment,add(cross(c.point,f),t.moment));
    test('depthError',c.d1-c.d0+dt*c.vn,1e-10);
    const energy=d=>.5*p.wheels[i].tireK*Math.max(0,d)**2;
    test('normalWork',energy(c.d1)-energy(c.d0)+dt*(c.N*c.vn+c.loss),1e-8);
    test('capN',Math.max(t.maxCap,mag(t.F)-b.mu*c.N),1e-8);
    test('patchJ',t.balance,1e-8);
    test('interfaceN',t.interfaceResidual,1e-8);
    const omega=mul(w.rotor.J,mid);
    const power=dot(mul(c.J,mid),t.F)+dot(omega,t.moment);
    test('wrenchWork',dt*power+t.work,1e-9);
    assert.ok(c.N>=0&&t.plastic>=-1e-10&&t.release>=-1e-10&&t.upwind>=-1e-10);
  }
  let shaft=0;
  for(const r of o.rows){
    const s0=dot(r.a,y.slice(18,35)),s1=dot(r.a,state.slice(18,35)),work=(s0+s1)*r.lambda/2;
    stats.minWork=Math.min(stats.minWork,work);
    assert.ok(work>=-1.01e-10&&Math.abs(r.lambda)<=r.cap);
    test('shaftGap',r.cap*Math.abs(s1)-r.lambda*s1,1e-8);
    shaft+=work;
  }
  test('shaftWork',shaft-o.terms.shaftEnd-o.shaftQuadrature,1e-8);
  test('linear',mag(sub(sub(now.P,prev.P),scale(force,dt))),1e-7);
  test('angular',mag(sub(sub(now.L,prev.L),scale(moment,dt))),1e-7);
  test('energy',now.E-prev.E+o.loss-o.work,1e-7);
  test('ledger',now.E-prev.E+(now.loss-prev.loss)-(now.work-prev.work),1e-7);
  test('actuator',dot(torque,sub(state.slice(11,18),y.slice(11,18)))-o.work,1e-8);
  test('norm',mag(state.slice(3,7))-1,1e-12);
  test('relativeToBound',o.scaled,1);
  test('residual',o.residual,1e-9);
  test('complementarity',o.frictionResidual,1e-11);
  stats.iterations=Math.max(stats.iterations,o.iterations);
  stats.steps++;
  return now;
}
