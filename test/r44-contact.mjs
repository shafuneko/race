import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3, smoothstep} from '../src/sim/dmath.js';
import {lowSpeedDampingWeight, updateContact} from '../src/sim/physics/contact.js';
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
let n=0;
for(const v of [0,.25,.5,1,2,3,4,10,20]) {
  const expected=1-smoothstep(.5,4,v);
  for(const dir of [-1,1]){
    assert.equal(lowSpeedDampingWeight(dir*v,0),expected);
    assert.equal(lowSpeedDampingWeight(0,dir*v),expected);
    assert.ok(Math.abs(lowSpeedDampingWeight(dir*v*.6,v*.8)-expected)<1e-12);
    n+=3;
  }
}
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT'])for(const dir of [-1,1])for(const speed of [.25,20]){
  const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat);
  c.reset(new V3(),0);
  // Prescribe a local contact-plane velocity; no integration or driver aid in this probe.
  c.vel.set(dir*speed,0,0);
  const raw=[];
  for(const tm of [c.tireF,c.tireR]){
    const fn=tm.forces;
    tm.forces=function(...args){const out=fn.apply(this,args);raw.push({fx:out.fx,fy:out.fy});return out;};
  }
  updateContact.call(c,.001);
  for(const [i,w] of c.wheels.entries()){
    assert.ok(w.Fz>0);
    assert.ok(Math.abs(w.Vy)>speed*.99);
    if(speed>=4){
      assert.equal(w.fx,raw[i].fx);
      assert.equal(w.fy,raw[i].fy);
    }else{
      // At low translation speed, the added damping opposes lateral motion.
      assert.ok((w.fy-raw[i].fy)*w.Vy<0);
    }
    n++;
  }
}
console.log('PASS '+n+' local-speed gate and four-wheel contact checks');
