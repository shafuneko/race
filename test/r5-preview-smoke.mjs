import assert from 'node:assert/strict';
import {World,DT} from '../src/sim/world.js';
import {buildSpec} from '../src/sim/carspec.js';
import {LAYOUTS} from '../src/sim/track.js';
import {applySteering} from '../src/assist/steering.js';
for(const id of ['NIS_S15','TOY_86'])for(const mode of ['r5','legacy']){
 const w=new World(buildSpec('F','RWD',null,'I6_NA',id),LAYOUTS.kirishima);
 const c=w.car;c.previewTire=mode;c.abs=false;c.tc=false;c.auto=true;
 w.respawn(w.track.layout.spawnS);
 const ctrl={settings:{style:'drift',steerAssist:true,assistLevel:'std',driftAssist:true},f:{steer:0}};
 for(let i=0;i<2400;i++){
  ctrl.f.steer=i<600?0:i<1400?.35:-.25;
  c.input.throttle=i<1600?.7:0;c.input.brake=i<1800?0:.6;c.input.handbrake=i>=1100&&i<1300?.8:0;
  applySteering.call(ctrl,c,DT);w.step();
  assert.ok([c.pos.x,c.pos.y,c.pos.z,c.vel.x,c.vel.y,c.vel.z,c.rpm,...c.wheels.flatMap(x=>[x.omega,x.fx,x.fy])].every(Number.isFinite));
 }
 if(mode==='r5')assert.ok(c.wheels.every(x=>x._previewBrush));
 w.quickStart();for(let i=0;i<300;i++)w.step();
 if(mode==='r5')assert.ok(c.wheels.every(x=>x._previewBrush));
 console.log('PASS preview',id,mode,'respawn, acceleration, steering, handbrake, braking, quick restart');
}
