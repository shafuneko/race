import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
import {updateContact} from '../src/sim/physics/contact.js';
const rad=Math.PI/180;
const plane=bank=>({query(x,z,h,o){return Object.assign(o,{y:x*Math.tan(bank),nx:-Math.sin(bank),ny:Math.cos(bank),nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}});
let n=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT'])for(const bankDeg of [-15,-6,0,6,15])for(const relativeDeg of [-3,0,3]){
  const bank=bankDeg*rad,relative=relativeDeg*rad,roll=bank+relative;
  const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),plane(bank));
  c.reset(new V3(),0);
  c.q.z=Math.sin(roll/2);c.q.w=Math.cos(roll/2);
  c._updateBasis();c.pos.y=c.spec.cgHeight-.02;
  for(const w of c.wheels){w.steer=0;w.compression=0;}
  updateContact.call(c,.001);
  for(const w of c.wheels){
    const ci=w.front?0:1, inward=-c.spec.staticCamber[ci]+(w.left?1:-1)*Math.sin(relative);
    assert.ok(Math.abs(w.camberIn-inward)<1e-12);
    assert.ok(Math.abs(w.camber-(w.left?-inward:inward))<1e-12);
    n++;
  }
}
console.log('PASS '+n+' road-relative camber cases (4 cars, 5 banks, 3 relative rolls, 4 wheels)');
