// Usage: node test/r42-regression.mjs /path/to/unmodified/R4.1/real-racing
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Car} from '../src/sim/car.js';import {Controls} from '../src/game/input.js';import {buildSpec} from '../src/sim/carspec.js';import {V3} from '../src/sim/dmath.js';import {setTractionMode} from '../src/sim/control/traction-mode.js';
const root=pathToFileURL(resolve(process.argv[2])+'/');
const {Car:OldCar}=await import(new URL('src/sim/car.js',root));const {Controls:OldControls}=await import(new URL('src/game/input.js',root));const {buildSpec:oldSpec}=await import(new URL('src/sim/carspec.js',root));const {V3:OldV3}=await import(new URL('src/sim/dmath.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, vec=o=>[o.x,o.y,o.z], state=c=>[vec(c.pos),[c.q.x,c.q.y,c.q.z,c.q.w],vec(c.vel),vec(c.angVel),vec(c.acc),c.gear,c.engineW,c.clutchT,c.throttleEff,c._tcCut,c._tcI,c._eb,c.wheels.map(w=>[w.omega,w.Fz,w.fx,w.fy,w.kappa,w.alpha,w.s,w.sv,w.therm.core,w.brakeT,w.tcB])];
let steps=0,cases=0,active=0;
for(const [id,drive] of [['TOY_86','RWD'],['NIS_S15','RWD'],['MCL_720S','RWD'],['KAZE_GT','RWD'],['KAZE_GT','AWD'],['KAZE_GT','FWD']]) for(const [style,mode] of [['grip',true],['sim','sport'],['drift',false],['drift','sport']]) for(const device of ['keyboard','gamepad','touch']){
 const a=new Car(buildSpec('F',drive,null,'I6_NA',id),flat),b=new OldCar(oldSpec('F',drive,null,'I6_NA',id),flat),ca=new Controls(),cb=new OldControls();a.reset(new V3(),0);b.reset(new OldV3(),0);setTractionMode(a,mode);b.tc=!!mode;b.tcSport=mode==='sport';
 for(const ctl of [ca,cb]){ctl.device=device;ctl.settings={style,assistLevel:'std',steerAssist:true,driftAssist:style==='drift'};}
 for(let i=0;i<2500;i++){
 const inp={steer:i<800?0:i<1400?-.65:i<1900?.65:0,throttle:i<1800?1:0,brake:i>=2100?.7:0,handbrake:0,clutch:0};Object.assign(ca.raw,inp);Object.assign(cb.raw,inp);ca.apply(a,dt);cb.apply(b,dt);assert.deepEqual(a.input,b.input);a.step(dt);b.step(dt);assert.deepEqual(state(a),state(b));steps++;if(a._tcCut>0)active++;
 }cases++;
}
console.log(`PASS ${steps} exact R4.1/R4.2 steps (${cases} cases, ${active} with positive TC cut) for legacy modes`);
