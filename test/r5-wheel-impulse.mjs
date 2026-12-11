// Same source is run against the accepted preview, Claude proposal, and research candidate.
import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
const label=process.argv[2]||'candidate';
const flat=mu=>({query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu,drag:0,type:0,d:0,s:0,bump:0});}});
const prox=(v,a)=>Math.sign(v)*Math.max(0,Math.abs(v)-a);
let count=0;
for(const id of ['TOY_86','NIS_S15'])for(const dt of [.00025,.001,.002])for(const mu of [.35,1.2])for(const scenario of ['brake','drive','recovery']){
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat(mu));
 c.previewTire='r5';c.researchUnclampedWheel=true;c.auto=c.abs=c.tc=c.tcSport=c.tcDrift=false;
 c.reset(new V3(),0);c.gear=0;c.input.clutch=1;
 for(let i=0;i<Math.round(.5/dt);i++)c.step(dt);
 const V=scenario==='brake'?10:18,beta=scenario==='recovery'?35*Math.PI/180:0;
 c.vel.set(V*Math.sin(beta),0,V*Math.cos(beta));c.prevVel.copy(c.vel);c.angVel.set(0,0,0);
 for(const w of c.wheels){w.omega=V*Math.cos(beta)/w.Rl;w.prevHv.copy(c.vel);w._previewBrush=undefined;}
 if(scenario!=='brake'){c.gear=2;c.input.clutch=0;c.engineW=c.inputShaft()*c.gearRatio();}
 let maxImpulse=0,maxForceRatio=0,capHits=0,frictionViolations=0,steps=0,peakYaw=0,path=0,lockSteps=0;
 const original=c._drivetrain;
 c._drivetrain=function(d,t,b){
  const before=this.wheels.map(w=>({omega:w.omega,fx:w.fx}));
  original.call(this,d,t,b);
  for(const w of this.wheels){
   if(!w.contact)continue;
   const prev=before[w.i],roll=.012*w.Fz*w.Rl*Math.max(-1,Math.min(1,prev.omega*2));
   const expected=prox(prev.omega+d*(w.driveT-roll-w.fx*w.Rl)/w.inertia,d*w.brakeT/w.inertia);
   const limit=(Math.abs(w.Vx)+70)/w.Rl;
   if(Math.abs(expected)>limit)capHits++;
   maxImpulse=Math.max(maxImpulse,Math.abs(w.omega-expected)*w.inertia);
   const D=(w.front?this.tireF:this.tireR).mu(w.Fz,w.surfMu)*w.Fz;
   if(D>0){const ratio=Math.hypot(w.fx,w.fy)/D;maxForceRatio=Math.max(maxForceRatio,ratio);if(ratio>1+1e-6)frictionViolations++;}
  }
 };
 const N=Math.round((scenario==='brake'?2.5:1.2)/dt);
 for(let i=0;i<N;i++){
  const t=i*dt;c.input.brake=scenario==='brake'?.3:0;
  c.input.throttle=scenario==='brake'?0:scenario==='drive'?1:t<.5?.65:.25;
  c.input.steer=scenario==='recovery'?.30*(1-Math.min(1,t/.8)):0;
  c.step(dt);steps++;
  assert.ok([c.pos.x,c.pos.y,c.pos.z,c.vel.x,c.vel.y,c.vel.z,c.rpm,...c.wheels.flatMap(w=>[w.omega,w.fx,w.fy])].every(Number.isFinite));
  path+=Math.hypot(c.vel.x,c.vel.z)*dt;peakYaw=Math.max(peakYaw,Math.abs(c._angVelLocalY()*180/Math.PI));
  if(c.wheels.some(w=>w.contact&&Math.abs(w.Vx)>2&&Math.abs(w.omega*w.Rl)<.05))lockSteps++;
  if(scenario==='brake'&&c.vel.len()<1.5)break;
 }
 const v=c.q.irotate(c.vel,new V3());
 const out={case:'wheelVehicle',label,id,dt,mu,scenario,steps,path,speed:c.vel.len(),beta:Math.atan2(v.x,v.z)*180/Math.PI,peakYaw,maxImpulse,maxForceRatio,capHits,frictionViolations,lockSteps};
 console.log(JSON.stringify(out));
 if(label==='candidate'){assert.equal(frictionViolations,0);assert.equal(capHits,0);assert.ok(maxImpulse<1e-9,'wheel momentum residual');}
 count++;
}
console.log('PASS '+count+' wheel vehicle diagnostic runs '+label);
