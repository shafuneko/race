import assert from 'node:assert/strict';
import {setTractionMode} from '../src/sim/control/traction-mode.js';
import {tractionControl} from '../src/sim/control/traction.js';
import {tcIndicator} from '../src/game/hud.js';
const dt=.001, tm={kPeak:.12,aPeak:.15};
let count=0;
function make(mode,layout,deg,k,sign=1) {
 const wheels=[true,true,false,false].map(front=>({front,contact:true,kappa:k,v:.1}));
 const b=deg*Math.PI/180;
 const c={spec:{relaxLat:1},wheels,tireF:tm,tireR:tm,driveAxles:[...(layout!=='RWD'?[{w:wheels.slice(0,2)}]:[]),...(layout!=='FWD'?[{w:wheels.slice(2)}]:[])],vLocal:{z:18,x:sign*18*Math.tan(b)},gear:2,_angVelLocalY:()=>-sign*.55};
 setTractionMode(c,mode);c._bPrevTC=b;return c;
}
for(const mode of [true,'sport','drift',false]){
 const c=make(mode,'RWD',20,.1);
 assert.equal(c.tc,mode!==false); assert.equal(c.tcSport,mode==='sport'||mode==='drift');assert.equal(c.tcDrift,mode==='drift');count++;
 c._tcI=.5;c._tcCut=.6;c._ebI=.4;c._eb=.3;c._bPrevTC=.2;
 for(const w of c.wheels){w.tcI=.3;w.tcB=100;w._kT=.2;}
 setTractionMode(c,mode);assert.equal(c._tcI,.5);count++;
 setTractionMode(c,mode==='drift'?'sport':'drift');
 assert.equal(c._tcI,0);assert.equal(c._tcCut,0);assert.equal(c._ebI,0);assert.equal(c._eb,0);assert.equal(c._bPrevTC,undefined);for(const w of c.wheels){assert.equal(w.tcI,0);assert.equal(w.tcB,0);assert.equal(w._kT,undefined);}count++;
}
for(const sign of [-1,1]) for(const deg of [15,25,35,45,55]) for(const layout of ['RWD','FWD','AWD']){
 const c=make('drift',layout,deg,.05,sign),a=make('drift',layout,15,.05,sign);
 // At >=15 deg, both have the same SPORT high rear slip target. Changes in angle and yaw alone must not cut torque.
 c._bPrevTC=0;c._angVelLocalY=()=>-sign*1.5;
 assert.equal(tractionControl.call(c,dt,1).tcScale,tractionControl.call(a,dt,1).tcScale);assert.equal(c._tcCut,0);count++;
 const high=make('drift',layout,deg,1.2,sign);assert.ok(tractionControl.call(high,dt,1).tcScale<1);count++;
 high.wheels.forEach(w=>w.contact=false);assert.equal(tractionControl.call(high,dt,1).tcScale,1);count++;
}
for(const sign of [-1,1]){
 const c=make('sport','RWD',45,.05,sign),d=make('drift','RWD',45,.05,sign);
 assert.ok(tractionControl.call(c,dt,1).tcScale<.5);assert.equal(tractionControl.call(d,dt,1).tcScale,1);count++;
}
assert.deepEqual(tcIndicator({tc:true,tcSport:true,tcDrift:true,_tcCut:.6,wheels:[{tcB:100}]}),{label:'TC D 60% B',active:true});count++;
console.log(`PASS ${count} DRIFT TCS mode/state/angle/slip/HUD checks`);
