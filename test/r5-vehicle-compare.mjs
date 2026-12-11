// Full-car comparison, research only. Production sources are read, not edited.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
import {WeakeningBrush} from './research/brush-weakening.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {CarcassBrush} from './research/brush-carcass.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
const contactURL=new URL('../src/sim/physics/contact.js',import.meta.url);
const carURL=new URL('../src/sim/car.js',import.meta.url);
const absolute=(s,u)=>s.replace(/from '(\.\.?\/[^']+)'/g,(_,p)=>"from '"+new URL(p,u).href+"'");
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
function replace(s,a,b){assert.ok(s.includes(a)&&s.indexOf(a)===s.lastIndexOf(a),'source anchor '+a);return s.replace(a,b);}
let contact=await readFile(contactURL,'utf8');
contact=replace(contact,
 'const out = this.previewTire === \'r5\' ? previewForce(this,w,tm,dt,Fz,surf.mu) : this.previewTire === \'legacy\' ? tm.forces(w.kappa,tanA,Fz,surf.mu,0,this._tireOut,1,1,1) : tm.forces(w.kappa, tanA, Fz, surf.mu, w.camber, this._tireOut, mx, my, w.therm.stiffFactor());',
 'const out = this._researchForce ? this._researchForce(w,tm,dt,Fz,surf.mu) : this._neutralTire ? tm.forces(w.kappa,tanA,Fz,surf.mu,0,this._tireOut,1,1,1) : tm.forces(w.kappa,tanA,Fz,surf.mu,w.camber,this._tireOut,mx,my,w.therm.stiffFactor());');
contact=replace(contact,"if (this.previewTire !== 'r5' && lowF > 0 && Fz > 0) {",'if (!this._researchForce && lowF > 0 && Fz > 0) {');
let car=absolute(await readFile(carURL,'utf8'),carURL);
car=replace(car,"from '"+contactURL.href+"'","from '"+data(absolute(contact,contactURL))+"'");
const {Car}=await import(data(car));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001,rad=Math.PI/180;
let count=0,steps=0;
function simulate(id,scenario,mode){
 const sp=buildSpec('F','RWD',null,'I6_NA',id);
 const c=new Car(sp,flat);c.reset(new V3(),0);
 c.auto=false;c.abs=false;c.tc=false;c.tcSport=false;c.tcDrift=false;
 c.input.clutch=1;c.gear=0;
 c._neutralTire=true;
 for(const w of c.wheels){w.therm.update=()=>{};w.brk.update=()=>{};}
 // Identical neutral legacy warm-up; switch only at start of experiment.
 for(let i=0;i<500;i++)c.step(dt);
 const speed=scenario==='deepRecovery'?18:20;
 const beta=scenario==='deepRecovery'?35*rad:0;
 c.vel.set(speed*Math.sin(beta),0,speed*Math.cos(beta));c.angVel.set(0,0,0);
 c.pos.x=0;c.pos.z=0;c.prevVel.copy(c.vel);
 for(const w of c.wheels){
  w.omega=speed*Math.cos(beta)/w.Rl;w.u=0;w.v=0;w.prevHv.copy(c.vel);
 }
 c.gear=scenario==='deepRecovery'?2:0;
 if(c.gear===2)c.engineW=c.inputShaft()*c.gearRatio();
 let iters=0,calls=0,maxEnergyResidual=0;
 if(mode!=='legacy'){
  for(const w of c.wheels){
   const tm=w.front?c.tireF:c.tireR;
   const fz=c.mTot*9.81*(w.front?sp.frontWeight:1-sp.frontWeight)/2;
   const D=tm.mu(fz,1)*fz;
   const Brush=mode==='fastReturn'?FastWeakeningBrush:WeakeningBrush;
   const b=new Brush({Cx:tm.Bx*tm.Cx*D*tm.muX,Cy:tm.By*tm.Cy*D,cells:16,length:.15,ratio:.75,v0:.25,tau:.005});
   w._brush=mode==='carcass'?new CarcassBrush(b):(mode==='fastCarcass'||mode==='fastReturn')?new FastCarcassBrush(b):b;
  }
  c._researchForce=(w,tm,dt,Fz,mu)=>{
   const D=Fz>0?tm.mu(Fz,mu)*Fz:0;
   const b=w._brush,E=b.energy();
   const o=b.step(dt,w.Vx,w.Vy,w.omega*w.Rl,D);
   const work=dt*(o.fx*(w.omega*w.Rl-w.Vx)-o.fy*w.Vy);
   const res=o.energy-E+dt*(o.viscousPower||0)-work;
   assert.ok(res<1e-6,'local energy residual '+res);
   assert.ok(Math.hypot(o.fx,o.fy)<=D+1e-6);
   maxEnergyResidual=Math.max(maxEnergyResidual,res);iters+=o.iterations||1;calls++;
   return {fx:o.fx,fy:o.fy,util:D>0?Math.hypot(o.fx,o.fy)/D:0};
  };
 }
 let maxYaw=0,maxBeta=0,peakF=0,peakJerk=0,lockSteps=0,path=0,prev=c.pos.clone(),prevAx=null,prevAz=null;
 const samples=[],t0=performance.now(),N=1200;
 for(let i=0;i<N;i++){
  const t=i*dt;
  if(scenario==='brake'){
   c.input.brake=t<.10?0:t<.65?.85:0;
  }else if(scenario==='trail'){
   c.input.steer=t<.1?0:.10;
   c.input.brake=t<.15?0:t<.65?.5:0;
  }else{
   c.input.clutch=0;c.input.steer=.30*(1-Math.min(1,t/.8));
   c.input.throttle=t<.5?.65:.25;
  }
  c.step(dt);
  const v=c.q.irotate(c.vel,new V3()),beta=Math.atan2(v.x,v.z)/rad,yaw=c._angVelLocalY()/rad;
  assert.ok([c.pos.x,c.pos.y,c.pos.z,c.vel.x,c.vel.y,c.vel.z,c.rpm,beta,yaw,...c.wheels.flatMap(w=>[w.omega,w.fx,w.fy,w.Fz])].every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(c.q.x,c.q.y,c.q.z,c.q.w)-1)<1e-9);
  path+=Math.hypot(c.pos.x-prev.x,c.pos.z-prev.z);prev.copy(c.pos);
  maxYaw=Math.max(maxYaw,Math.abs(yaw));maxBeta=Math.max(maxBeta,Math.abs(beta));
  peakF=Math.max(peakF,...c.wheels.map(w=>Math.hypot(w.fx,w.fy)));
  if(i>20&&prevAx!==null)peakJerk=Math.max(peakJerk,Math.hypot(c.acc.x-prevAx,c.acc.z-prevAz)/dt);
  prevAx=c.acc.x;prevAz=c.acc.z;
  if(c.wheels.some(w=>w.contact&&Math.abs(w.omega*w.Rl)<.05&&Math.abs(w.Vx)>2))lockSteps++;
  if([199,399,599,799,999,1199].includes(i))samples.push({t:(i+1)*dt,x:c.pos.x,z:c.pos.z,beta,yaw,speed:c.vel.len(),rpm:c.rpm,rearFx:c.wheels[2].fx+c.wheels[3].fx,rearFy:c.wheels[2].fy+c.wheels[3].fy});
  steps++;
 }
 const elapsed=performance.now()-t0;
 return {id,scenario,mode,maxYaw,maxBeta,peakF,peakJerk,lockSteps,path,elapsedMs:elapsed,realtimeFactor:N*dt*1000/elapsed,meanIterations:calls?iters/calls:0,fallbacks:c.wheels.reduce((n,w)=>n+(w._brush?.fallbacks||0),0),maxEnergyResidual,samples};
}
for(const id of ['NIS_S15','TOY_86'])for(const scenario of ['brake','trail','deepRecovery']){
 const results={};
 for(const mode of ['legacy','brush','carcass','fastCarcass','fastReturn']){
  const result=simulate(id,scenario,mode);
  results[mode]=result;
  console.log(JSON.stringify(result));count++;
 }
 for(const [baseline,candidate] of [['carcass','fastCarcass'],['fastCarcass','fastReturn']]){
 const a=results[baseline],b=results[candidate];
 let position=0,beta=0,yaw=0,speed=0,force=0;
 for(let i=0;i<a.samples.length;i++){
  const p=a.samples[i],q=b.samples[i];
  position=Math.max(position,Math.hypot(p.x-q.x,p.z-q.z));
  beta=Math.max(beta,Math.abs(p.beta-q.beta));yaw=Math.max(yaw,Math.abs(p.yaw-q.yaw));
  speed=Math.max(speed,Math.abs(p.speed-q.speed));
  force=Math.max(force,Math.hypot(p.rearFx-q.rearFx,p.rearFy-q.rearFy));
 }
 console.log(JSON.stringify({case:'solverComparison',baseline,candidate,id,scenario,position,beta,yaw,speed,force,oldEvaluations:a.meanIterations,newEvaluations:b.meanIterations,speedup:a.elapsedMs/b.elapsedMs,fallbacks:b.fallbacks}));
 assert.ok(position<.001&&beta<.001&&yaw<.01&&speed<.001&&force<1,'solver trajectory mismatch');
 }
}
console.log('PASS '+count+' full-car diagnostic runs, '+steps+' vehicle steps; no production model changes');
