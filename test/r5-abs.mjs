import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
import {r5AbsPressure} from '../src/sim/control/r5-abs.js';
const dt=.001;
const fake={contact:true,Vx:20,Vy:0,Rl:.3,omega:65,Fz:3000,surfMu:1,fx:-2000,driveT:0,inertia:1,brk:{factor:()=>1},_previewBrush:{brush:{kx:600000,length:.15}}};
const tm={mu:()=>1};
const p=r5AbsPressure(fake,tm,1000,0);
assert.ok(p>=0&&p<=1);
assert.equal(r5AbsPressure({...fake,Vx:-20,omega:-65,fx:2000},tm,1000,-0),p);
assert.equal(r5AbsPressure({...fake,contact:false},tm,1000,0),1);
assert.equal(r5AbsPressure({...fake,Vx:0},tm,1000,0),1);
assert.equal(r5AbsPressure(fake,tm,0,0),1);
export function run(id,mu,dir,scenario,mode,config){
 const surface={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu,drag:0,type:0,d:0,s:0,bump:0});}};
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),surface);
 c.previewTire='r5';c.r5Abs=mode==='new';c.r5AbsConfig=config;c.abs=false;c.tc=false;c.auto=false;
 c.reset(new V3(),0);c.gear=0;c.input.clutch=1;
 for(let i=0;i<500;i++)c.step(dt);
 c.vel.set(0,0,20*dir);c.prevVel.copy(c.vel);
 for(const w of c.wheels){w.omega=20*dir/w.Rl;w.prevHv.copy(c.vel);}
 c.abs=mode!=='off';
 let locks=0,opportunities=0,path=0,yaw=0,beta=0,avgPressure=0,n=0,maxSlip=0;
 for(let i=0;i<1800;i++){
  c.input.brake=scenario==='handbrake'?0:1;
  c.input.handbrake=scenario==='handbrake'?.8:0;
  c.input.steer=scenario==='trail'?.10:0;
  c.step(dt);
  const v=c.q.irotate(c.vel,new V3());
  path+=Math.hypot(c.vel.x,c.vel.z)*dt;
  yaw=Math.max(yaw,Math.abs(c._angVelLocalY()*180/Math.PI));
  beta=Math.max(beta,Math.abs(Math.atan2(v.x*dir,v.z*dir)*180/Math.PI));
  for(const w of c.wheels){
   assert.ok([w.omega,w.fx,w.fy,w.absP,w.brakeT,c.pos.x,c.pos.z,c.vel.x,c.vel.z].every(Number.isFinite));
   assert.ok(w.absP>=0&&w.absP<=1&&w.brakeT>=0);
   if(scenario==='handbrake')assert.equal(w.absP,1);
   if(w.contact&&Math.abs(w.Vx)>4){
    opportunities++;
    const k=1-w.omega*w.Rl/w.Vx;
    maxSlip=Math.max(maxSlip,k);
    if(k>.9)locks++;
    avgPressure+=w.absP;n++;
   }
  }
 }
 return {id,mu,dir,scenario,mode,lockFraction:locks/Math.max(1,opportunities),path,speed:c.vel.len(),yaw,beta,avgPressure:avgPressure/Math.max(1,n),maxSlip};
}
export function regression(){
let cases=0;
for(const id of ['NIS_S15','TOY_86'])for(const mu of [.5,1])for(const dir of [-1,1]){
 const off=run(id,mu,dir,'straight','off'),old=run(id,mu,dir,'straight','old'),candidate=run(id,mu,dir,'straight','new');
 for(const o of [off,old,candidate])console.log(JSON.stringify({case:'absRun',...o}));
 assert.ok(candidate.lockFraction<.05,'excessive lock '+JSON.stringify(candidate));
 cases+=3;
}
for(const id of ['NIS_S15','TOY_86'])for(const scenario of ['trail','handbrake']){
 const off=run(id,1,1,scenario,'off'),candidate=run(id,1,1,scenario,'new');
 for(const o of [off,candidate])console.log(JSON.stringify({case:'absRun',...o}));
 if(scenario==='handbrake')assert.deepEqual({...off,mode:'new'},candidate);
 cases+=2;
}
console.log('PASS '+cases+' R5 ABS vehicle runs; handbrake parity and straight lock bound');
}
if(process.argv[1] && new URL(import.meta.url).pathname===process.argv[1])regression();
