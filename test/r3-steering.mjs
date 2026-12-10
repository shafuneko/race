import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3, atan2 } from '../src/sim/dmath.js';
import { RACK_RATE } from '../src/assist/steering-limits.js';
const dt=.001, deg=180/Math.PI;
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const make=(id,dev,style)=>{const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat), ctl=new Controls();c.reset(new V3(),0);ctl.device=dev;ctl.settings={style,assistLevel:'std',steerAssist:true};return [c,ctl];};
const pose=(c,u,b,y)=>{c.vLocal.set(u*Math.tan(b/deg),0,u);c.angVel.set(0,y/deg,0);};
let checks=0;
for(const id of ['TOY_86','NIS_S15','MCL_720S','KAZE_GT']) for(const dev of ['gamepad','keyboard','touch']){
 const [c,ctl]=make(id,dev,'drift');
 for(const side of [-1,1]){
  pose(c,18,25*side,-30*side);ctl.raw.steer=ctl.f.steer=0;ctl.apply(c,dt);
  const d=ctl.steeringDebug, a=c.spec.wheelbase*(1-c.spec.frontWeight), expected=atan2(c.vLocal.x+a*c._angVelLocalY(),18);
  assert.equal(d.weight,1);assert.equal(d.base,expected);assert.equal(d.trim,0);assert.equal(d.target,expected);
  for(const s of [-1,-.5,0,.5,1]){ctl.raw.steer=ctl.f.steer=s;const prev=ctl._steerCmd;ctl.apply(c,dt);assert.equal(d.base,expected);assert.ok(Math.abs(d.trim-s*12/deg)<1e-12);assert.equal(d.target,d.base+d.trim);assert.ok(Math.abs(ctl._steerCmd-prev)<=RACK_RATE*dt+1e-12);assert.ok(Math.abs(c.input.steer)<=1);checks++;}
 }
 for(const style of ['grip','sim']){ctl.settings.style=style;ctl.raw.steer=ctl.f.steer=.4;pose(c,18,0,0);ctl.apply(c,dt);const t=ctl.steeringDebug.target;pose(c,18,30,50);ctl.apply(c,dt);assert.equal(ctl.steeringDebug.target,t);assert.equal(ctl.steeringDebug.base,0);checks++;}
 ctl.settings.style='drift';for(const u of [-10,0,2]){pose(c,u,25,30);ctl.apply(c,dt);assert.equal(ctl.steeringDebug.base,0);checks++;}
 // mode switch uses same limiter, and respawn discards previous rack command.
 pose(c,18,25,-30);ctl.raw.steer=ctl.f.steer=1;for(let i=0;i<200;i++)ctl.apply(c,dt);ctl.settings.style='grip';ctl.raw.steer=ctl.f.steer=-1;let prev=ctl._steerCmd;ctl.apply(c,dt);assert.ok(Math.abs(ctl._steerCmd-prev)<=RACK_RATE*dt+1e-12);c.reset(new V3(),0);ctl.raw.steer=ctl.f.steer=0;ctl.apply(c,dt);assert.equal(ctl._steerCmd,0);checks++;
}
console.log(`PASS ${checks} control cases (4 cars, 3 devices): independent trim, mode separation, low speed/reverse, rack limit, reset`);
