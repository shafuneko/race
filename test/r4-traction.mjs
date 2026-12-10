import assert from 'node:assert/strict';
import {tractionControl} from '../src/sim/control/traction.js';
const dt=.001;
const tm={kPeak:.12,aPeak:.15};
function make(layout,sport) {
 const wheels=[true,true,false,false].map(front=>({front,contact:true,kappa:.05,v:0}));
 const b=sport?20*Math.PI/180:0;
 return {spec:{relaxLat:1},wheels,tireF:tm,tireR:tm,driveAxles:[...(layout!=='RWD'?[{w:wheels.slice(0,2)}]:[]),...(layout!=='FWD'?[{w:wheels.slice(2)}]:[])],tc:true,tcSport:sport,gear:2,vLocal:{z:18,x:18*Math.tan(b)},_angVelLocalY:()=>sport?-.55:0,_bPrevTC:b,_tcI:.6,_tcCut:.6};
}
let count=0;
for (const layout of ['RWD','FWD','AWD']) for(const sport of [false,true]) {
 const c=make(layout,sport);
 const step=(t=.8)=>{const x=tractionControl.call(c,dt,t);assert.ok(Number.isFinite(x.tcScale));assert.ok(x.tcScale>=.03-1e-12&&x.tcScale<=1);return x;};
 for(const w of c.wheels) w.kappa=-.3; // valid large negative error across every layout
 for(let i=0;i<1000;i++) step();
 assert.equal(c._tcCut,0);assert.equal(c._tcI,0);count++;
 for(const w of c.wheels) w.kappa=1.2;
 for(let i=0;i<100;i++) step();
 assert.ok(c._tcCut>.5);count++;
 // all driven wheels airborne: no stale PI or stability cut
 for(const w of c.wheels) w.contact=false;
 assert.equal(step().tcScale,1);assert.equal(c._tcI,0);count++;
 for(const w of c.wheels){w.contact=true;w.kappa=1.2;}
 assert.ok(step().tcScale<1);count++;
 // coast, disengage, reverse, TCS OFF: no stale torque cut
 assert.equal(step(0).tcScale,1);assert.equal(c._bPrevTC,undefined);count++;
 c.gear=0;assert.equal(step().tcScale,1);count++;
 c.gear=-1;assert.equal(step().tcScale,1);count++;
 c.gear=2;c.tc=false;assert.equal(step().tcScale,1);count++;
}
// Exact reported reproduction, not just a large negative braking slip.
const c=make('RWD',true); c._tcI=0; c._tcCut=.6;
assert.equal(tractionControl.call(c,dt,.8).tcScale,1);assert.equal(c._tcCut,0);count++;
console.log(`PASS ${count} TCS state tests (RWD/FWD/AWD, normal/SPORT)`);
