import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
import {tractionControl} from '../src/sim/control/traction.js';
import {updateBrakes} from '../src/sim/control/brakes.js';
import {autoGearbox} from '../src/sim/control/transmission.js';
import {setTractionMode} from '../src/sim/control/traction-mode.js';
const dt=.001, flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const mk=()=>{const c=new Car(buildSpec('F','RWD',null,'I6_NA','NIS_S15'),flat);c.reset(new V3(),0);return c;};
let count=0;
function tc(b,k=.30,speed=18){const c=mk();setTractionMode(c,'drift');c.gear=2;c.vLocal.set(speed*Math.sin(b),0,speed*Math.cos(b));for(const w of c.wheels){w.contact=true;w.kappa=k;w.v=.5*c.spec.relaxLat*c.tireR.aPeak;}tractionControl.call(c,dt,1);return {target:c.wheels[2]._kT,cut:c._tcCut,peak:c.tireR.kPeak};}
for(const direction of [-1,1]){
 for(const k of [.05,.15,.3,.45,.6]){const a=tc(direction*.1001,k),b=tc(direction*.0999,k);assert.ok(Math.abs(a.target-b.target)<.002);assert.ok(Math.abs(a.cut-b.cut)<.04);count++;}
 for(const deg of [2,5,8,11.5,15,48,58,70]){const b=direction*deg*Math.PI/180,x=tc(b+1e-5),y=tc(b-1e-5);assert.ok(Math.abs(x.target-y.target)<.001);count++;}
 // Held slide: out of kappa's reach (1.5). Full spin: back to the limit of a rear that is stepping out.
 for(const deg of [15,25,35]){const held=tc(direction*deg*Math.PI/180,1.5);assert.ok(held.target>1.5);assert.equal(held.cut,0);count++;}
 const deep=tc(direction*Math.PI/2);assert.ok(Math.abs(deep.target-deep.peak*5)<1e-9);assert.ok(tc(direction*Math.PI/2,1.5).cut>0);count++;
 const low=tc(direction*Math.PI/2,.3,.5);assert.ok(low.target<low.peak);count++;
}
function bc(dir){const c=mk();c.auto=false;c.tc=false;c.abs=true;c.speed=15;c.input.handbrake=0;for(const w of c.wheels){w.contact=true;w.Vx=dir*15;w.kappa=-dir*.03;w.omega=dir*40;w.v=0;}return c;}
for(const dir of [-1,1]){
 const a=bc(dir),b=bc(dir);for(const w of b.wheels){w._kPrev=.3;w._absDir=dir;}for(const c of [a,b]){updateBrakes.call(c,dt,0,0,()=>0);updateBrakes.call(c,dt,0,.5,()=>0);}assert.equal(a.wheels[0].absP,b.wheels[0].absP);assert.equal(b.wheels[0].absP,1);count++;
 const c=bc(dir);for(const w of c.wheels)w.kappa=-dir*.4;updateBrakes.call(c,dt,0,.5,()=>0);assert.equal(c.wheels[0].absP,.1);count++;
 for(const w of c.wheels)w.contact=false;updateBrakes.call(c,dt,0,.5,()=>0);assert.equal(c.wheels[0].absP,1);assert.equal(c.wheels[0]._kPrev,undefined);count++;
}
for(const gear of [-1,1])for(const x of [0,15,-15]){const c=mk();c.auto=true;c.gear=gear;c.speed=Math.abs(x);c.vLocal.set(x,0,0);c.input.brake=gear===1?1:0;c.input.throttle=gear===-1?1:0;for(let i=0;i<500;i++)autoGearbox.call(c,dt);assert.equal(c.gear,x===0?-gear:gear);count++;}
{const c=mk();c._clutchLocked=true;c.reset(new V3(),0);assert.equal(c._clutchLocked,false);count++;}
console.log(`PASS ${count} R4.3 control continuity, ABS history/reverse/contact, AT reversal, clutch reset cases`);
