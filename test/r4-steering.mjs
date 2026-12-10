import assert from 'node:assert/strict';
import {Controls} from '../src/game/input.js';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
import {RACK_RATE} from '../src/assist/steering-limits.js';
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const rad=Math.PI/180,dt=.001;let n=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']) for(const device of ['keyboard','gamepad','touch']) for(const side of [-1,1]) {
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat), ctl=new Controls();c.reset(new V3(),0);c.vLocal.set(side*18*Math.tan(20*rad),0,18);c.angVel.set(0,-side*.55,0);c.acc.set(side*-8,9.81,0);
 for(const w of c.wheels){w.contact=true;w.Fz=3000;w.fy=side*-2400;}
 ctl.device=device;ctl.settings={style:'drift',steerAssist:true,assistLevel:'std'};ctl.raw.throttle=ctl.f.throttle=.8;
 ctl.apply(c,dt);const d=ctl.steeringDebug,base=d.base,bias=d.bias;
 assert.ok(Math.abs(bias)<=3*rad+1e-12);assert.ok(side*bias<=0);assert.ok(Math.abs(bias)>0);assert.ok(Math.abs(base)<=Math.abs(d.align));
 for(const s of [-1,-.5,0,.5,1]){
  ctl.raw.steer=ctl.f.steer=s;const prev=ctl._steerCmd;ctl.apply(c,dt);assert.equal(d.base,base);assert.equal(d.bias,bias);assert.ok(Math.abs(d.target-(d.base+d.trim))<1e-12);assert.ok(Math.abs(ctl._steerCmd-prev)<=RACK_RATE*dt+1e-12);n++;
 }
 ctl.raw.throttle=ctl.f.throttle=0;ctl.apply(c,dt);assert.equal(Math.abs(d.bias),0);n++;
 ctl.raw.throttle=ctl.f.throttle=.8;ctl.raw.brake=ctl.f.brake=1;ctl.apply(c,dt);assert.equal(Math.abs(d.bias),0);n++;
 for(const style of ['grip','sim']){ctl.settings.style=style;ctl.apply(c,dt);assert.equal(d.base,0);assert.equal(d.bias,0);n++;}
}
console.log(`PASS ${n} powered-slide steering cases (4 cars, 3 devices, both directions)`);
