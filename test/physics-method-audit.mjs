// Independent audit; run unchanged on both pinned revisions.
import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
import {updateContact} from '../src/sim/physics/contact.js';
const dt=.001,rad=Math.PI/180;
const surface=(bank=0)=>({query(x,z,h,o){return Object.assign(o,{y:Math.tan(bank)*x,nx:-Math.sin(bank),ny:Math.cos(bank),nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0});}});
function mk(id='TOY_86',bank=0,mode='r5'){const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),surface(bank));c.previewTire=mode;c.auto=c.abs=c.tc=c.tcSport=c.tcDrift=false;c.reset(new V3(),0);c.gear=0;c.input.clutch=1;for(let i=0;i<500;i++)c.step(dt);return c;}
// Exact wheel integration with a controlled contact state: near rolling,
// no initial tire force, neutral gear, brake alone can cross ground speed.
for(const Fz of [10,100,1000])for(const dir of [-1,1]){
 const c=mk(),R=.3,V=10*dir;
 c.force.set(0,0,0);c.torque.set(0,0,0);
 for(const w of c.wheels){
  w.contact=true;w.Fz=Fz;w.surfMu=1;w.Vx=V;w.Vy=0;w.Rl=R;w.omega=V/R+dir*.1;
  w.fx=w.fy=0;w.fwd.set(0,0,1);w.brk.factor=()=>1;w.brk.update=()=>{};
 }
 const w=c.wheels[0],omega0=w.omega;
 c._drivetrain(dt,0,1);
 const D=c.tireF.mu(Fz,1)*Fz;
 const actualBrake=w.inertia*(omega0+(w.driveT-.012*Fz*R*dir-w.fx*R)/w.inertia*dt-w.omega)/dt;
 console.log(JSON.stringify({case:'wheelCrossing',Fz,dir,omega0,omega:w.omega,ground:V/R,fx:w.fx,D,ratio:Math.abs(w.fx)/D,brakeT:w.brakeT,actualBrake,bodyFz:c.force.z}));
 assert.ok([w.omega,w.fx,w.brakeT,D].every(Number.isFinite));
}
// Actual R5 full-car low-speed braking, inspect every tire force after drivetrain.
for(const step of [.001,.0005,.00025]){
 const c=mk(),V=10;c.vel.set(0,0,V);c.prevVel.copy(c.vel);
 for(const w of c.wheels){w.omega=V/w.Rl;w.prevHv.copy(c.vel);w._previewBrush=undefined;}
 let maxRatio=0,violations=0,n=0,maxCorrection=0,maxImpulseResidual=0,sample=null;
 const original=c._drivetrain;
 c._drivetrain=function(d,t,b){
  const before=this.wheels.map(w=>({fx:w.fx,omega:w.omega}));
  original.call(this,d,t,b);
  for(const w of this.wheels){if(!w.contact)continue;
   const D=(w.front?this.tireF:this.tireR).mu(w.Fz,w.surfMu)*w.Fz;
   if(D<=0)continue;
   const ratio=Math.hypot(w.fx,w.fy)/D;n++;
   if(ratio>1+1e-6)violations++;
   if(ratio>maxRatio){maxRatio=ratio;sample={time:this.time,fx:w.fx,fy:w.fy,Fz:w.Fz,D,Vx:w.Vx};}
   maxCorrection=Math.max(maxCorrection,Math.abs(w.fx-before[w.i].fx));
   if(Math.abs(w.omega)>1e-6&&Math.sign(before[w.i].omega)===Math.sign(w.omega)){
    const roll=.012*w.Fz*w.Rl*Math.max(-1,Math.min(1,before[w.i].omega*2));
    const residual=w.inertia*(w.omega-before[w.i].omega)-d*(w.driveT-roll-w.fx*w.Rl-Math.sign(w.omega)*w.brakeT);
    maxImpulseResidual=Math.max(maxImpulseResidual,Math.abs(residual));
   }
  }
 };
 let t=0,path=0,lo=null,hi=null;
 while(t<8&&c.vel.len()>1.5){c.input.brake=.3;c.step(step);t+=step;path+=Math.hypot(c.vel.x,c.vel.z)*step;if(lo===null&&c.vel.len()<8)lo={t,v:c.vel.len()};if(c.vel.len()>3&&lo)hi={t,v:c.vel.len()};}
 console.log(JSON.stringify({case:'actualBrake',step,t,path,decel:lo&&hi?(lo.v-hi.v)/(hi.t-lo.t):null,maxRatio,violations,n,maxCorrection,maxImpulseResidual,sample}));
}
// Contact stage only: compare resultant wrench reconstructed from chassis and
// wheel axis forces against original ground forces at actual contact points.
for(const bank of [0,8*rad])for(const roll of [0,2*rad]){
 const c=mk('NIS_S15',bank);
 const a=bank+roll;c.q.x=0;c.q.y=0;c.q.z=Math.sin(a/2);c.q.w=Math.cos(a/2);c._updateBasis();
 c.vel.set(3,0,20);c.angVel.set(0,0,0);
 for(const w of c.wheels){w.omega=20/w.Rl;w.prevHv.copy(c.vel);w.steer=.1;}
 for(let i=0;i<30;i++){c.force.set(0,0,0);c.torque.set(0,0,0);updateContact.call(c,dt);}
 const force=c.force.clone(),moment=c.torque.clone(),ground=new V3(),groundM=new V3();
 let rcMoment=0;
 for(const w of c.wheels){
  const f=w.n.clone().scale(w.Fz).addScaled(w.fwd,w.fx).addScaled(w.lat,w.fy);
  ground.add(f);groundM.add(new V3().crossVecs(w.cp.clone().sub(c.pos),f));
  const axis=c.up.clone().scale(-w.Fd);
  force.add(axis);moment.add(new V3().crossVecs(w.wc.clone().sub(c.pos),axis));
  rcMoment+=Math.abs(w.fy*c.spec.rollCenter[w.front?0:1]);
 }
 const delta=moment.sub(groundM);
 console.log(JSON.stringify({case:'contactWrench',bank:bank/rad,roll:roll/rad,forceError:force.sub(ground).len(),rollError:delta.dot(c.fwd),pitchError:delta.dot(c.left),yawError:delta.dot(c.up),rcMoment}));
}
// Same MF constitutive law: check direction with unequal component scales,
// and check limiting small-slip Jacobian along mixed versus pure slip.
for(const id of ['TOY_86','NIS_S15']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id),tm=new TireModel(sp.tireRear),Fz=3000;
 for(const deg of [20,45,70]){
  const a=-Math.min(1.2,Math.tan(deg*rad)),k=-1;
  const o=tm.forces(k,a,Fz,1,0,{});
  const forceAngle=Math.atan2(-o.fy,-o.fx)/rad;
  console.log(JSON.stringify({case:'mfDirection',id,deg,forceAngle,error:forceAngle-deg,fx:o.fx,fy:o.fy,kPeak:tm.kPeak,aPeak:tm.aPeak}));
 }
 const e=1e-6,p=tm.forces(e,0,Fz,1,0,{}),q=tm.forces(0,e,Fz,1,0,{}),mix=tm.forces(e,e,Fz,1,0,{});
 console.log(JSON.stringify({case:'mfLinear',id,pureX:p.fx/e,pureY:q.fy/e,mixedX:mix.fx/e,mixedY:mix.fy/e,ratioX:mix.fx/p.fx,ratioY:mix.fy/q.fy}));
}
