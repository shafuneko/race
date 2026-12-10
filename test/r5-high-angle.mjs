import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
import {updateContact} from '../src/sim/physics/contact.js';
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, rad=Math.PI/180;
function probe(id,deg,initialK,rolling){
  const sp=buildSpec('F','RWD',null,'I6_NA',id);
  sp.staticCamber=[0,0];
  const c=new Car(sp,flat); c.reset(new V3(),0);
  const angle=deg*rad, vx=deg===90?0:20*Math.cos(angle), vy=20*Math.sin(angle);
  c.vel.set(vy,0,vx);
  for(const w of c.wheels){w.omega=rolling?vx/w.R:0;w.u=initialK*sp.relaxLong;w.v=0;w.prevHv.copy(c.vel);}
  // Hold pose and wheel speed fixed to isolate the contact law; not a driving simulation.
  for(let i=0;i<1000;i++)updateContact.call(c,dt);
  const w=c.wheels[2];
  assert.ok(w.contact);
  assert.ok([w.fx,w.fy,w.alpha,w.kappa,w.Fz].every(Number.isFinite));
  const slipX=w.omega*w.Rl-w.Vx, slipY=-w.Vy;
  const dot=w.fx*slipX+w.fy*slipY;
  assert.ok(dot>=-1e-7);
  const err=Math.atan2(Math.abs(w.fx*slipY-w.fy*slipX),dot)/rad;
  return {id,deg,rolling,initialK,kappa:+w.kappa.toFixed(6),alphaDeg:+(w.alpha/rad).toFixed(3),fxN:+w.fx.toFixed(1),fyN:+w.fy.toFixed(1),directionErrorDeg:+err.toFixed(3),slipPowerW:+dot.toFixed(1)};
}
let n=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
  for(const deg of [15,30,45,55,70,80,89,90])for(const rolling of [false,true]){
    console.log(JSON.stringify(probe(id,deg,0,rolling)));n++;
  }
  const fresh=probe(id,90,0,false),prior=probe(id,90,-1,false);
  console.log(JSON.stringify({id,case:'sideways longitudinal state memory',fresh,prior}));n+=2;
}
console.log('PASS '+n+' fixed-contact high-angle finite-force and dissipative steady-probe cases; direction/memory are diagnostics, not calibration');
