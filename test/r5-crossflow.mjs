// Research only: evaluate alternative contact laws without changing production code.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
import {updateContact} from '../src/sim/physics/contact.js';
const file=new URL('../src/sim/physics/contact.js',import.meta.url);
const source=await readFile(file,'utf8');
const absImports=s=>s.replace(/from '(\.\.?\/[^']+)'/g,(_,p)=>"from '"+new URL(p,file).href+"'");
const oldX='(1 + dt * aVx / sx)', oldY='(1 + dt * aVx / sy)';
assert.ok(source.includes(oldX)&&source.includes(oldY));
const newX='(1 + dt * max(aVx, abs(Vy)) / sx)',newY='(1 + dt * max(aVx, abs(Vy)) / sy)';
async function variant(x,y){
  const code=absImports(source.replace(oldX,x).replace(oldY,y));
  return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).updateContact;
}
const models={legacy:updateContact,longOnly:await variant(newX,oldY),both:await variant(newX,newY)};
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const rad=Math.PI/180,dt=.001;
function probe(fn,id,angle,speed,spin,prior=0){
  const sp=buildSpec('F','RWD',null,'I6_NA',id);sp.staticCamber=[0,0];
  const c=new Car(sp,flat);c.reset(new V3(),0);
  const vx=angle===90?0:speed*Math.cos(angle*rad),vy=speed*Math.sin(angle*rad);
  c.vel.set(vy,0,vx);c.speed=speed;
  for(const w of c.wheels){
    w.omega=spin*vx/w.R;w.u=prior*sp.relaxLong;w.v=0;w.prevHv.copy(c.vel);
    // Fixed thermal conditions isolate constitutive/transient effects.
    w.therm.update=()=>{};
  }
  const history=[];
  for(let i=0;i<1000;i++){
    c.force.set(0,0,0);c.torque.set(0,0,0);fn.call(c,dt);
    if([9,49,99,249,999].includes(i)){
      const w=c.wheels[2],sx=w.omega*w.Rl-w.Vx,sy=-w.Vy,dot=w.fx*sx+w.fy*sy;
      const err=Math.atan2(Math.abs(w.fx*sy-w.fy*sx),dot)/rad;
      assert.ok([w.fx,w.fy,w.kappa,w.alpha,dot,err].every(Number.isFinite));
      assert.ok(w.contact);
      history.push({t:(i+1)*dt,k:w.kappa,alpha:w.alpha/rad,fx:w.fx,fy:w.fy,err,dot});
    }
  }
  return history;
}
const fmt=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,+v.toFixed(6)]));
let n=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
  for(const speed of [5,20,35])for(const angle of [0,15,30,45,55,70,80,89,90])for(const spin of [0,1,2]){
    const all=Object.fromEntries(Object.entries(models).map(([k,fn])=>[k,probe(fn,id,angle,speed,spin)]));
    // Exact baseline parity in the unchanged domain, with tolerance at 45 deg.
    if(angle<=30){assert.deepEqual(all.longOnly,all.legacy);assert.deepEqual(all.both,all.legacy);}
    for(const a of Object.values(all))assert.ok(a.at(-1).dot>=-1e-7);
    if(id==='NIS_S15'&&speed===20&&spin===0&&angle>=45)
      console.log(JSON.stringify({id,speed,angle,spin,...Object.fromEntries(Object.entries(all).map(([k,a])=>[k,fmt(a.at(-1))]))}));
    n++;
  }
  for(const speed of [5,20,35]){
    const all=Object.fromEntries(Object.entries(models).map(([k,fn])=>[k,probe(fn,id,90,speed,0,-1)]));
    assert.ok(Math.abs(all.legacy.at(-1).k+1)<1e-10);
    for(const k of ['longOnly','both'])assert.ok(Math.abs(all[k].at(-1).k)<1e-5);
    if(id==='NIS_S15')console.log(JSON.stringify({id,speed,memory:Object.fromEntries(Object.entries(all).map(([k,a])=>[k,a.map(fmt)]))}));
    n++;
  }
}
console.log('PASS '+n+' three-model fixed-contact comparisons; no production tire changes');
