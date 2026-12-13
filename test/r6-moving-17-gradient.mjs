// Independent impulse reconstruction uses original world-coordinate
// kinematics, never the reduced momenta solved by the integrator.
import assert from 'node:assert/strict';
import {dot,cross,mul} from './research/suspension-jacobian.mjs';
import {add,sub,scale,rotate} from './research/suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightStep} from './research/moving-17-upright.mjs';
import {fixture,inputs,measure,zeros,mag,check} from './research/implicit-fixture.mjs';
import {hcRestitution} from './research/normal-impact-hc.mjs';
import {gradientInterval17} from './research/moving-17-gradient.mjs';
import {configuration,massGradient} from './research/moving-17-discrete-geometry.mjs';

const mode=process.argv[2]??'mechanics',out=a=>console.log(JSON.stringify(a));
const stats={steps:0,requested:0,rejected:0,worstTrial:0,depth:0,iterations:0,minWork:0};
const example=(speed=8,nx=8,ny=3)=>fixture(speed,nx,ny,'cascade','faces');
const totalMass=p=>p.wheels.reduce((m,w)=>m+w.mass,p.mass);
function center(p,y){
  return p.wheels.reduce((x,w,i)=>{
    const r=rotate(y.slice(3,7),add(w.base,scale(w.guide,y[7+i])));
    return add(x,scale(r,w.mass/totalMass(p)));
  },y.slice(0,3));
}
function audit(p,patches,y,prev,o,torque){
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
function trajectory(f,dt,T,control,observe=()=>{},options={}){
  const {p,patches}=f;
  let {y,h}=f;
  const start=measure(p,y,patches,h),N=Math.round(T/dt),terms={};
  let prev=start,peak=0,postPeak=0,elapsed=0,steps=0,energy=0,P=0,L=0;
  let secantPeak=0,pressureReturn=0,alignedPeak=0,visits=0;
  const sample=y=>Math.max(...uprightGeometry(p,y).wheels.map(w=>w.contact.N));
  const initial=sample(y);
  peak=initial;
  assert.ok(Math.abs(N*dt-T)<1e-14);
  for(let j=0;j<N;j++){
    const {links,torque}=control(j*dt);
    const a=gradientInterval17(p,y,patches,h,links,dt,torque,options);
    assert.equal(a.steps.length,a.rejected+1);
    stats.requested++;stats.rejected+=a.rejected;
    stats.worstTrial=Math.min(stats.worstTrial,a.worstTrial);
    stats.depth=Math.max(stats.depth,a.deepest);
    for(const o of a.steps){
      const b=audit(p,patches,y,prev,o,torque);
      steps++;elapsed+=o.dt;
      y=o.state;h=o.histories;prev=b;
      energy=Math.max(energy,Math.abs(b.E-start.E+(b.loss-start.loss)-(b.work-start.work)));
      P=Math.max(P,mag(sub(b.P,start.P)));L=Math.max(L,mag(sub(b.L,start.L)));
      for(const [k,x] of Object.entries({...o.terms,shaftQuadrature:o.shaftQuadrature}))
        terms[k]=(terms[k]??0)+x;
      peak=Math.max(peak,sample(y));
      secantPeak=Math.max(secantPeak,...o.wheels.map(w=>w.contact.N));
      for(const t of o.tire){
        pressureReturn+=t.pressureReturn??0;
        visits+=t.count??0;
      }
      observe(elapsed,y);
    }
    postPeak=Math.max(postPeak,sample(y));
    if((j+1)*dt>=.001)alignedPeak=Math.max(alignedPeak,sample(y));
  }
  check(stats,'duration',elapsed-T,1e-12);
  check(stats,'cumulative',energy,1e-6);
  const endEstimate=terms.suspensionDamping+terms.normalDamping+terms.carcassDamping+terms.shaftEnd+terms.plastic;
  return {y,dt,N,steps,initial,peak,postPeak,alignedPeak,secantPeak,pressureReturn,visits,P,L,energy,dE:prev.E-start.E,
    endEstimate,meanWork:endEstimate+terms.shaftQuadrature,terms};
}
const unforced=()=>({links:[],torque:zeros(7)});
const free=f=>{
  f.p.road.height=-100;f.p.gravity=zeros(3);
  for(const w of f.p.wheels)w.c=0;
  return f;
};
if(mode==='landing'){
  // The reviewed rolled case already carries load on two wheels at t=0.
  // Also examine the same tilt with 66.7 mm initial minimum clearance.
  for(const [name,height,vy,roll] of [['four',.66,-1.5,.04],['preloaded',.62,-1,.12],['airborne',.745,-1,.12]]){
    const peaks=[];
    for(const dt of [.004,.002,.001,.0005]){
      const f=example(),y=f.y;
      y[1]=height;y[19]=vy;y[5]=Math.sin(roll/2);y[6]=Math.cos(roll/2);
      const depth=uprightGeometry(f.p,y).wheels.map(w=>w.contact.depth);
      if(name!=='preloaded')assert.ok(Math.max(...depth)<0);
      const {N,steps,initial,peak,postPeak,alignedPeak,secantPeak,energy}=trajectory(f,dt,.12,()=>inputs(8,.4,false));
      // Compare the same physical observation window on both grids.
      // Exclude the initial preload. Never substitute a secant load.
      if(name==='preloaded')assert.ok(initial>postPeak&&postPeak>=alignedPeak);
      else assert.ok(initial===0&&postPeak>0);
      peaks.push(name==='preloaded'?alignedPeak:postPeak);
      out({name,height,dt,N,steps,initial,peak,postPeak,alignedPeak,secantPeak,energy});
    }
    assert.ok(peaks.at(-1)>0&&Math.abs(peaks.at(-2)/peaks.at(-1)-1)<.02);
  }
}else if(mode==='drive'){
  for(const speed of [8,-8]){
    const series=[];
    for(const dt of [.004,.002,.001,.0005,.00025]){
      const {N,steps,energy,endEstimate,meanWork,terms}=trajectory(example(speed),dt,.032,t=>inputs(speed,.4,t>=.016));
      out({speed,dt,N,steps,energy,endEstimate,meanWork,terms});
      series.push({endEstimate,meanWork});
    }
    for(const key of ['endEstimate','meanWork']){
      const diff=Math.abs(1-series[0][key]/series[3][key]);
      out({speed,key,diff});
      if(key==='meanWork')assert.ok(diff<.005);
    }
  }
}else if(mode==='mechanics'){
  for(const axis of [0,1])for(const dt of [.01,.005,.0025]){
    const f=free(example(0,4,2)),{y,p}=f;
    for(let i=0;i<4;i++)y[7+i]=p.wheels[i].rest;
    y.fill(0,18,35);y.fill(.02,21,24);y[21+axis]=1.5;
    const {N,P,L,dE,energy}=trajectory(f,dt,4,unforced);
    out({axis,dt,N,P,L,dE,energy});
    assert.ok(P<1e-7&&L<1e-7&&energy<.01);
  }
}else if(mode==='smooth'){
  // Independent continuous world equations with a refined RK4 integration.
  const f=free(example(8,2,1)),torque=[120,-20,10,-30,15,8,-6];
  const reference=n=>{
    let y=f.y;
    for(let i=0;i<n;i++)y=uprightStep(f.p,y,.04/n,torque);
    return y;
  };
  const r=reference(640),rr=reference(1280);
  const error=(a,b)=>mag(sub(a.slice(18,35),b.slice(18,35)));
  check(stats,'rkRefinement',error(r,rr),1e-9);
  let prior;
  for(const dt of [.004,.002,.001,.0005,.00025]){
    const {y,energy,P,L}=trajectory(f,dt,.04,()=>({torque,links:[]}));
    const e=error(y,rr),order=prior?Math.log2(prior/e):null;
    if(prior)assert.ok(order>1.9);
    out({case:'flight',dt,e,order,energy,P,L});
    prior=e;
  }

  // Direct mass identity for arbitrary configurations and velocities.
  let seed=7047;
  const rand=()=>2*((seed=seed*16807%2147483647)/2147483647)-1;
  for(let i=0;i<400;i++){
    const config=()=>configuration(f.p,Array.from({length:11},(_,j)=>rand()*(j<4?.15:1)));
    const vel=()=>Array.from({length:17},()=>10*rand());
    const a=config(),b=config(),v0=vel(),v1=vel();
    const delta=dot(v1,sub(mul(b.M,v0),mul(a.M,v0)));
    check(stats,'massIdentity',delta-dot(massGradient(a,b,v0,v1),sub(b.s,a.s)),1e-8);
  }

  // Equal wheel travel with vertical guides yields a single relative
  // oscillator. Implicit midpoint advances the phase by 2 atan(h omega/2).
  const vertical=()=>{
    const f=example(0,2,1);
    f.y=[0,.54,0,0,0,0,1,...zeros(30)];
    for(const w of f.p.wheels)Object.assign(w,{guide:[0,-1,0],gain:0,camber:0});
    return f;
  };
  const v=vertical(),w=v.p.wheels[0],g=-v.p.gravity[1];
  const s=w.rest-v.p.mass*g/(4*w.k),d=(v.p.mass/4+w.mass)*g/w.tireK;
  v.y.fill(s,7,11);v.y[1]+=s-d;
  const fixed=trajectory(v,.004,.08,unforced);
  check(stats,'static',mag(sub(v.y,fixed.y)),1e-9);
  const osc=free(vertical()),amplitude=.05;
  osc.y.fill(w.rest+amplitude,7,11);
  const freq=Math.sqrt(w.k*(1/w.mass+4/v.p.mass));
  for(const dt of [.005,.0025,.00125]){
    const phase=2*Math.atan(dt*freq/2);
    let max=0;
    const {energy,dE}=trajectory(osc,dt,1,unforced,(t,y)=>{
      check(stats,'oscillator',y[7]-w.rest-amplitude*Math.cos(Math.round(t/dt)*phase),1e-10);
      max=Math.max(max,Math.abs(y[7]-w.rest-amplitude*Math.cos(freq*t)));
    });
    out({case:'undamped',dt,max,dE,energy});
  }
  const impact=free(vertical());
  impact.p.road.height=0;
  impact.y.fill(3,24,28);
  for(const wheel of impact.p.wheels)wheel.k=0;
  const exact=hcRestitution(w.hcAlpha,3);
  let coarse;
  for(const dt of [.004,.002,.001,.0005,.00025]){
    const {y,energy}=trajectory(impact,dt,.08,unforced);
    const e=-y[24]/3,err=Math.abs(exact-e);
    if(dt===.004)coarse=err;
    if(dt===.00025)assert.ok(err<coarse&&err<.0001);
    out({case:'restitution',dt,e,exact,err,energy});
  }

  const smooth=free(example(8,2,1));
  const reverse=y=>[...y.slice(0,18),...scale(y.slice(18,35),-1),...y.slice(35)];
  const end=trajectory(smooth,.004,.04,unforced);
  const back=trajectory({...smooth,y:reverse(end.y)},.004,.04,unforced);
  check(stats,'reversal',mag(sub(smooth.y,reverse(back.y))),1e-8);

  // Alternate root method, failed iteration and invalid geometry must
  // leave the supplied histories and the vehicle state unchanged.
  const q=example(),{p,y,patches,h}=q,{links,torque:T}=inputs(8,.4,false);
  const before=structuredClone([q,links,T]);
  const step=options=>gradientInterval17(p,y,patches,h,links,.002,T,options);
  const left=step({}),right=step({method:'newton'});
  check(stats,'root',error(left.state,right.state),1e-8);
  assert.throws(()=>step({maxIterations:1}),/did not converge/);
  assert.deepEqual([q,links,T],before);
  patches[0].right[0]*=.9;
  assert.throws(()=>step({}),/face pressure/);
}else if(['material','constant','material-space','material-events'].includes(mode)){
  const law=mode==='constant'?'none':'cascade';
  const probing=mode==='material-events';
  const run=(speed,nx,ny,dt,substeps,T)=>{
    const f=fixture(speed,nx,ny,law,'parabolic',{transport:'material',ratio:law==='none'?1:.75,substeps});
    const a=trajectory(f,dt,T,t=>inputs(speed,.4,t>=T/2),undefined,probing?{shaftProbes:4}:{});
    const {N,steps,visits,pressureReturn,terms,energy,meanWork}=a;
    assert.ok(terms.upwind===0&&terms.outflow===0&&terms.temporal===0&&terms.release===0);
    assert.ok(terms.plastic>0&&pressureReturn>=0&&pressureReturn<=terms.plastic);
    out({mode,speed,nx,ny,dt,substeps,T,N,steps,visits,velocity:a.y.slice(18,21),
      energy,meanWork,plastic:terms.plastic,pressureReturn,shaftQuadrature:terms.shaftQuadrature});
    return a;
  };
  if(mode==='material-space'){
    for(const speed of [8,-8])for(const [nx,ny] of [[8,3],[16,6],[32,12]]){
      run(speed,nx,ny,.001,4,.032);
      run(speed,nx,ny,.008/nx,4,.032);
    }
  }else{
    const m=Number(process.argv[3]??2);
    assert.ok(Number.isSafeInteger(m)&&m>0);
    const runs=(probing?[8,1]:[8,4,2,1]).map(k=>run(8,8,3,.0005*k,k*m,.8));
    for(const key of ['plastic','meanWork']){
      const values=runs.map(a=>key==='plastic'?a.terms.plastic:a.meanWork);
      const change=Math.abs(values[0]/values.at(-1)-1);
      out({mode,key,change,successive:values.slice(1).map((v,i)=>v-values[i])});
      assert.ok(change<.005);
    }
  }
}else if(mode==='long'){
  // Keep the original geometry, materials, normal loads and torque split.
  // Only the observation horizon and time of the drive/brake switch change.
  const f=free(example(8,8,3));
  f.y.fill(0,18,35);
  f.y.fill(.02,21,24);f.y[21]=1.5;
  for(let i=0;i<4;i++)f.y[7+i]=f.p.wheels[i].rest;
  const spin=trajectory(f,.005,12,unforced);
  out({case:'longFlight',steps:spin.steps,P:spin.P,L:spin.L,dE:spin.dE,energy:spin.energy});
  assert.ok(spin.P<1e-7&&spin.L<1e-7&&spin.energy<.01);
  const runs=[];
  for(const dt of [.004,.002,.001,.0005]){
    const t=trajectory(example(8),dt,.8,time=>inputs(8,.4,time>=.4));
    runs.push(t);
    out({case:'longDrive',dt,N:t.N,steps:t.steps,velocity:t.y.slice(18,21),energy:t.energy,
      endEstimate:t.endEstimate,meanWork:t.meanWork,terms:t.terms});
  }
  const fine=runs.at(-1);
  for(const key of ['endEstimate','meanWork']){
    const change=Math.abs(runs[0][key]/fine[key]-1);
    const successive=runs.slice(1).map((t,j)=>Math.abs(t[key]-runs[j][key]));
    out({case:'longSensitivity',key,successive,change,withinHalfPercent:change<.005});
  }
}else if(mode==='stress'){
  for(const speed of [-45,-.01,0,.01,45])for(const split of [0,.4,1])for(const dt of [.001,.004,.008]){
    const f=example(speed),bank=split===.4?.08:-.06;
    f.p.road.n=[Math.sin(bank),Math.cos(bank),0];
    const {N,steps,energy}=trajectory(f,dt,.016,t=>inputs(speed,split,t>=.008));
    out({speed,split,dt,N,steps,energy});
  }
}else throw Error('unknown gradient test');
assert.equal(stats.steps,stats.requested+stats.rejected);
out({mode,...stats});
