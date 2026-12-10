import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
import {TireThermal} from '../src/sim/thermal.js';
import {TireModel} from '../src/sim/tire.js';
import {Controls} from '../src/game/input.js';
import {updateBrakes} from '../src/sim/control/brakes.js';
const dt=.001;
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const mk=(id,drive='RWD')=>{const c=new Car(buildSpec('F',drive,null,'I6_NA',id),flat);c.reset(new V3(),0);c.tc=true;c.tcSport=true;for(let i=0;i<700;i++)c.step(dt);return c;};
const t=new TireThermal(200,24);assert.equal(t.pressure,200);t.core=85;assert.ok(Math.abs(t.pressure-261.8563)<0.001);console.log('PASS gauge pressure at 24/85 C',t.pressure.toFixed(3));
const m=new TireModel({});let a=m.forces(0,0,3000,1,.03,{}),b=m.forces(0,1e-10,3000,1,.03,{});assert.ok(a.fy>0);assert.ok(Math.abs(a.fy-b.fy)<1e-4);console.log('PASS camber thrust at zero slip',a.fy);
assert.equal(buildSpec('F','RWD',null,'I6_NA','TOY_86').brakeBias,.70);assert.equal(buildSpec('F','RWD',{brakeBias:50},'I6_NA','TOY_86').brakeBias,.50);console.log('PASS 86 default bias and custom setup preservation');
const c=mk('TOY_86');const ctl=new Controls();ctl.device='gamepad';ctl.settings={steerAssist:false,assistLevel:'off',driftAssist:true,steerSens:1};c.vLocal.set(5,0,25);c.angVel.set(0,-1,0);for(const s of [-1,-.25,0,.25,1]){ctl.raw.steer=ctl.f.steer=s;ctl.apply(c,dt);assert.equal(c.input.steer,s);assert.equal(ctl.driftActive,false);}console.log('PASS OFF no automatic steering at speed/slip');
// ABS remains active for service brakes even while rear handbrake acts independently.
const brakes=mk('TOY_86');brakes.tc=false;brakes.speed=20;brakes.vLocal.set(0,0,20);brakes.input.handbrake=1;for(const w of brakes.wheels){w.Vx=20;w.kappa=-.4;w.omega=40;w.v=0;}updateBrakes.call(brakes,dt,0,1,()=>0);for(const w of brakes.wheels){assert.ok(w.absP<1);const service=brakes.spec.brakeMaxTorque*(w.front?brakes.spec.brakeBias:1-brakes.spec.brakeBias)*.5*w.absP;const h=w.front?0:brakes.spec.handbrakeTorque*.5;const expected=(service+h)*w.brk.factor();assert.ok(Math.abs(w.brakeT-expected)<10);}console.log('PASS ABS service brake modulation with handbrake');
// A/B: old flags cannot affect physical evolution when actuator commands and electronic control settings match.
function state(c){return [c.pos,c.q,c.vel,c.angVel,c.acc,c.force,c.torque,c.engineW,c.gear,c.clutchT,c.throttleEff,c._tcCut,c._overB,c.wheels.map(w=>[w.Fz,w.fx,w.fy,w.omega,w.s,w.sv,w.kappa,w.alpha,w.brakeT,w.therm.core,w.therm.zone])];}
let n=0;for(const [id,drive] of [['TOY_86','RWD'],['NIS_S15','RWD'],['MCL_720S','RWD'],['KAZE_GT','RWD'],['KAZE_GT','AWD'],['KAZE_GT','FWD']]){
 const a=mk(id,drive),b=mk(id,drive);b.driftAssist=true;b.drifting=true;b._rg=1.8;b._rgInit=.5;b.spec.inertiaDrift=true;
 for(let i=0;i<6000;i++){const inp={steer:i<1500?0:i<2500?-.25:i<4000?.25:0,throttle:i<1500?1:i<2500?0:.4,brake:i>=1500&&i<2500?.3:0,handbrake:i>=3000&&i<3150?1:0,clutch:0};Object.assign(a.input,inp);Object.assign(b.input,inp);a.step(dt);b.step(dt);assert.deepEqual(state(a),state(b));assert.ok(Number.isFinite(a.pos.x+a.pos.y+a.pos.z+a.speed+a.rpm));n++;}
 console.log('PASS flag invariance '+id+'/'+drive+' 6000 steps');
}
console.log('PASS total '+n+' physics steps');
