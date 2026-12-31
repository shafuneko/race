import assert from 'node:assert/strict';
import {setTractionMode} from '../src/sim/control/traction-mode.js';
import {tractionControl} from '../src/sim/control/traction.js';
import {tcIndicator} from '../src/game/hud.js';
const dt=.001, tm={kPeak:.12,aPeak:.15};
let count=0;
function make(mode,layout,deg,k,sign=1) {
 const wheels=[true,true,false,false].map(front=>({front,contact:true,kappa:k,v:.1}));
 const b=deg*Math.PI/180;
 const c={spec:{relaxLat:1,maxSteer:.6},wheels,tireF:tm,tireR:tm,driveAxles:[...(layout!=='RWD'?[{w:wheels.slice(0,2)}]:[]),...(layout!=='FWD'?[{w:wheels.slice(2)}]:[])],vLocal:{z:18,x:sign*18*Math.tan(b)},gear:2,acc:{x:0,y:9.81,z:0},left:{x:1,y:0,z:0},fwd:{x:0,y:0,z:1},_angVelLocalY:()=>-sign*.55};
 setTractionMode(c,mode);c._bPrevTC=b;return c;
}
for(const mode of [true,'sport','drift',false]){
 const c=make(mode,'RWD',20,.1);
 assert.equal(c.tc,mode!==false); assert.equal(c.tcSport,mode==='sport'||mode==='drift');assert.equal(c.tcDrift,mode==='drift');count++;
 c._tcI=.5;c._tcCut=.6;c._tcSlide=.7;c._ebI=.4;c._eb=.3;c._bPrevTC=.2;
 for(const w of c.wheels){w.tcI=.3;w.tcB=100;w._kT=.2;}
 setTractionMode(c,mode);assert.equal(c._tcI,.5);assert.equal(c._tcSlide,.7);count++;
 setTractionMode(c,mode==='drift'?'sport':'drift');
 assert.equal(c._tcI,0);assert.equal(c._tcCut,0);assert.equal(c._tcSlide,0);assert.equal(c._ebI,0);assert.equal(c._eb,0);assert.equal(c._bPrevTC,undefined);for(const w of c.wheels){assert.equal(w.tcI,0);assert.equal(w.tcB,0);assert.equal(w._kT,undefined);}count++;
}
for(const sign of [-1,1]) for(const deg of [15,25,35,45,55]) for(const layout of ['RWD','FWD','AWD']){
 const c=make('drift',layout,deg,.05,sign),a=make('drift',layout,15,.05,sign);
 // Changes in angle and yaw alone must not cut torque.
 c._bPrevTC=0;c._angVelLocalY=()=>-sign*1.5;
 assert.equal(tractionControl.call(c,dt,1).tcScale,tractionControl.call(a,dt,1).tcScale);assert.equal(c._tcCut,0);count++;
 // Spinning rear wheels are part of a drift, up to the angle where it is turning into a spin. Front wheels may not spin.
 const high=make('drift',layout,deg,1.2,sign),scale=tractionControl.call(high,dt,1).tcScale;
 if(layout==='RWD'&&deg<=45)assert.equal(scale,1);else assert.ok(scale<1);count++;
 // Off the tarmac the rear keeps its limit at any angle; with one wheel left on it, only the brake on the other works.
 const loose=make('drift',layout,deg,1.2,sign);loose.wheels[2].surf=loose.wheels[3].surf=sign>0?2:3;assert.ok(tractionControl.call(loose,dt,1).tcScale<1);count++;
 if(layout==='RWD'&&deg<=35){const edge=make('drift',layout,deg,1.2,sign);edge.wheels[2].surf=2;assert.equal(tractionControl.call(edge,dt,1).tcScale,1);assert.ok(edge.wheels[2]._kT<1.2&&edge.wheels[3]._kT>1.5);count++;}
 high.wheels.forEach(w=>w.contact=false);assert.equal(tractionControl.call(high,dt,1).tcScale,1);count++;
}
for(const sign of [-1,1]){
 // A 4WD may pull at the front tyres' peak while it drifts; gripping, the usual reserve for cornering stays.
 assert.equal(tractionControl.call(make('drift','AWD',25,.11,sign),dt,1).tcScale,1);assert.ok(tractionControl.call(make('drift','AWD',1,.11,sign),dt,1).tcScale<1);count++;
 // A deep drift held on a tight line yaws as fast as its velocity turns; the same yaw rate without that is a spin.
 const deep=make('drift','RWD',45,1.2,sign),r=-sign*1.5;deep._angVelLocalY=()=>r;deep.acc={x:r*deep.vLocal.z,y:9.81,z:-r*deep.vLocal.x};assert.equal(tractionControl.call(deep,dt,1).tcScale,1);
 deep.acc={x:0,y:9.81,z:0};assert.ok(tractionControl.call(deep,dt,1).tcScale<1);count++;
 const c=make('sport','RWD',45,.05,sign),d=make('drift','RWD',45,.05,sign);
 assert.ok(tractionControl.call(c,dt,1).tcScale<.5);assert.equal(tractionControl.call(d,dt,1).tcScale,1);count++;
}
assert.deepEqual(tcIndicator({tc:true,tcSport:true,tcDrift:true,_tcCut:.6,wheels:[{tcB:100}]}),{label:'TC D 60% B',active:true});count++;
console.log(`PASS ${count} DRIFT TCS mode/state/angle/slip/HUD checks`);
