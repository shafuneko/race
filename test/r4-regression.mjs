// Usage: node test/r4-regression.mjs /path/to/unmodified/R3/real-racing
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Car} from '../src/sim/car.js';import {Controls} from '../src/game/input.js';import {buildSpec} from '../src/sim/carspec.js';import {V3} from '../src/sim/dmath.js';
const root=pathToFileURL(resolve(process.argv[2])+'/');
const {Car:OldCar}=await import(new URL('src/sim/car.js',root));const {Controls:OldControls}=await import(new URL('src/game/input.js',root));const {buildSpec:oldSpec}=await import(new URL('src/sim/carspec.js',root));const {V3:OldV3}=await import(new URL('src/sim/dmath.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, vec=o=>[o.x,o.y,o.z], state=c=>[vec(c.pos),[c.q.x,c.q.y,c.q.z,c.q.w],vec(c.vel),vec(c.angVel),vec(c.acc),c.gear,c.engineW,c.clutchT,c.throttleEff,c.wheels.map(w=>[w.omega,w.Fz,w.fx,w.fy,w.kappa,w.alpha,w.s,w.sv,w.therm.core,w.brakeT])];
const config=[['TOY_86','RWD'],['NIS_S15','RWD'],['MCL_720S','RWD'],['KAZE_GT','RWD'],['KAZE_GT','AWD'],['KAZE_GT','FWD']];let parity=0,finite=0;
for(const [id,drive] of config) for(const style of ['grip','sim']) for(const device of ['keyboard','gamepad','touch']){
 const a=new Car(buildSpec('F',drive,null,'I6_NA',id),flat),b=new OldCar(oldSpec('F',drive,null,'I6_NA',id),flat),ca=new Controls(),cb=new OldControls();a.reset(new V3(),0);b.reset(new OldV3(),0);a.tc=b.tc=false;for(const ctl of [ca,cb]){ctl.device=device;ctl.settings={style,assistLevel:'std',steerAssist:true};}
 for(let i=0;i<6000;i++){
  const inp={steer:i<2500?0:i<3300?-.4:i<4100?.4:0,throttle:i<2800?1:i<4200?.45:0,brake:i>=4800?.7:0,handbrake:0,clutch:0};Object.assign(ca.raw,inp);Object.assign(cb.raw,inp);ca.apply(a,dt);cb.apply(b,dt);assert.deepEqual(a.input,b.input);a.step(dt);b.step(dt);assert.deepEqual(state(a),state(b));parity++;
 }
 // TCS on: same maneuver is a numerical smoke test, not exact R3 parity.
 a.reset(new V3(),0);a.tc=true;a.tcSport=style==='sim';const cc=new Controls();cc.device=device;cc.settings=ca.settings;
 for(let i=0;i<4000;i++) {Object.assign(cc.raw,{steer:i<2000?0:i<3000?.6:-.6,throttle:1,brake:0});cc.apply(a,dt);a.step(dt);assert.ok(Number.isFinite(a.speed+a.pos.x+a.rpm+a._tcCut));assert.ok(a._tcCut>=0&&a._tcCut<=.97);finite++;}
}
console.log(`PASS ${parity} exact R3/R4 GRIP+SIM steps with TCS OFF; ${finite} finite TCS ON steps (6 configurations, 3 devices)`);
