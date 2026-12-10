import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
let n=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
  const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat);
  for(const tm of [c.tireF,c.tireR])for(const fz of [500,2500,5000])for(const k of [-1,-.15,0,.15,1])for(const a of [-1.2,-.2,0,.2,1.2]){
    const o=tm.forces(k,a,fz,1,0,{});
    assert.ok(Number.isFinite(o.fx)&&Number.isFinite(o.fy));
    // Steady-state, zero camber: force must oppose contact sliding.
    assert.ok(o.fx*k+o.fy*a>=-1e-9);
    n++;
  }
}
console.log('PASS '+n+' steady-state tire sign and finiteness checks (zero camber)');
function simulate(id,dt,steer){
  const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat);
  c.reset(new V3(),0);c.auto=false;c.tc=false;c.abs=false;
  for(let i=0;i<Math.round(1/dt);i++)c.step(dt);
  c.gear=2;c.vel.set(0,0,15);c.engineW=15/c.spec.wheelRadius*c.gearRatio();
  for(const w of c.wheels)w.omega=15/w.Rl;
  c.input.throttle=.25;c.input.steer=steer;
  for(let i=0;i<Math.round(2/dt);i++){
    c.step(dt);
    assert.ok(Number.isFinite(c.pos.x+c.pos.y+c.pos.z+c.vel.x+c.vel.y+c.vel.z+c.rpm));
    assert.ok(Math.abs(Math.hypot(c.q.x,c.q.y,c.q.z,c.q.w)-1)<1e-9);
  }
  return {x:c.pos.x,z:c.pos.z,speed:c.vel.len(),yaw:c._angVelLocalY()};
}
for(const id of ['NIS_S15','TOY_86'])for(const steer of [0,.08]){
  const a=simulate(id,.002,steer),b=simulate(id,.001,steer),ref=simulate(id,.0005,steer);
  const err=v=>({position_m:Math.hypot(v.x-ref.x,v.z-ref.z),speed_mps:Math.abs(v.speed-ref.speed),yaw_radps:Math.abs(v.yaw-ref.yaw)});
  // Report step-size sensitivity, not a claim of convergence against an exact solution.
  console.log(JSON.stringify({id,steer,reference_dt:.0005,dt_2ms:err(a),dt_1ms:err(b)}));
}
console.log('PASS integration finite-state and quaternion normalization checks');
