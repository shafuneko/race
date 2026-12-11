// Independent conditions not used in the gain sweep.
import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
const dt=.001;
function run(id,scenario,speed,mu,mode){
 let t=-1;
 const surface={query(x,z,h,o){
   const grip=scenario==='split'?(x>0?mu:1):scenario==='transition'?(t<.45?1:mu):mu;
   return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:grip,drag:0,type:0,d:0,s:0,bump:0});
 }};
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),surface);
 c.previewTire='r5';c.r5Abs=mode==='new';c.abs=false;c.tc=false;c.auto=false;
 c.reset(new V3(),0);c.gear=0;c.input.clutch=1;
 for(let i=0;i<500;i++)c.step(dt);
 c.vel.set(0,0,speed);c.prevVel.copy(c.vel);
 for(const w of c.wheels){w.omega=speed/w.Rl;w.prevHv.copy(c.vel);}
 c.abs=mode!=='off';
 let locks=0,n=0,path=0,maxYaw=0,maxBeta=0,stopTime=null,stopDistance=null,maxRelease=0;
 for(let i=0;i<Math.ceil(Math.max(4,speed/Math.max(.25,mu)/5)*1000);i++){
  t=i*dt;
  const brake=scenario==='pulse'?(t<.4||(t>=.7&&t<1.2)?1:0):scenario==='coast'?0:1;
  c.input.brake=brake;c.input.steer=0;
  c.step(dt);
  path+=Math.hypot(c.vel.x,c.vel.z)*dt;
  const v=c.q.irotate(c.vel,new V3());
  if(Math.hypot(v.x,v.z)>4){
   maxYaw=Math.max(maxYaw,Math.abs(c._angVelLocalY()*180/Math.PI));
   maxBeta=Math.max(maxBeta,Math.abs(Math.atan2(v.x,v.z)*180/Math.PI));
  }
  assert.ok([c.vel.x,c.vel.y,c.vel.z,c.pos.x,c.pos.y,c.pos.z,c.rpm].every(Number.isFinite));
  for(const w of c.wheels){
   assert.ok([w.omega,w.fx,w.fy,w.brakeT,w.absP].every(Number.isFinite));
   assert.ok(w.absP>=0&&w.absP<=1&&w.brakeT>=0);
   if(!brake){assert.equal(w.absP,1);assert.equal(w.brakeT,0);maxRelease=Math.max(maxRelease,w.brakeT);}
   if(brake&&w.contact&&Math.abs(w.Vx)>4){n++;if(1-w.omega*w.Rl/w.Vx>.9)locks++;}
  }
  if(c.vel.len()<.5){stopTime=(i+1)*dt;stopDistance=path;break;}
  if((scenario==='pulse'||scenario==='coast')&&t>=1.8)break;
 }
 return {id,scenario,speed,mu,mode,lockFraction:locks/Math.max(1,n),stopTime,stopDistance,path,residualSpeed:c.vel.len(),maxYaw,maxBeta,maxRelease};
}
let cases=0;
for(const id of ['NIS_S15','TOY_86']){
 for(const speed of [10,30])for(const mu of [.35,.8,1.2]){
  const old=run(id,'straight',speed,mu,'old'),candidate=run(id,'straight',speed,mu,'new');
  for(const x of [old,candidate])console.log(JSON.stringify({case:'absHoldout',...x}));
  assert.ok(candidate.stopTime!==null,'no stop '+JSON.stringify(candidate));
  assert.ok(candidate.lockFraction<.05,'lock bound '+JSON.stringify(candidate));
  cases+=2;
 }
 for(const scenario of ['split','transition','pulse','coast']){
  const old=run(id,scenario,20,.35,'old'),candidate=run(id,scenario,20,.35,'new');
  for(const x of [old,candidate])console.log(JSON.stringify({case:'absHoldout',...x}));
  if(scenario==='coast')assert.deepEqual({...run(id,scenario,20,.35,'off'),mode:'new'},candidate);
  cases+=2;
 }
}
console.log('PASS '+cases+' holdout comparisons; uniform-road stop and lock checks, pedal release and coast parity');
