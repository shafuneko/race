// Checks for three calculation-method fixes (wheel/tyre impulse, roll-centre link load, slide direction).
import assert from 'node:assert/strict';
import {Car} from '../src/sim/car.js';
import {buildSpec} from '../src/sim/carspec.js';
import {V3} from '../src/sim/dmath.js';
const G=9.81;
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0});}};
function mk(id,mode,dt=1e-3){const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat);c.previewTire=mode==='prod'?undefined:mode;
  c.auto=true;c.abs=false;c.tc=c.tcSport=c.tcDrift=false;c.tireStartT=75;c.reset(new V3(0,0,0),0);for(let t=0;t<1.5;t+=dt)c.step(dt);return c;}
function roll(c,V,dir=0){const r=dir/57.2958;c.vel.set((c.fwd.x*Math.cos(r)+c.left.x*Math.sin(r))*V,0,(c.fwd.z*Math.cos(r)+c.left.z*Math.sin(r))*V);
  c.prevVel.copy(c.vel);c.angVel.set(0,0,0);for(const w of c.wheels){w.omega=dir?0:V/w.Rl;w.u=w.v=0;w.prevHv.copy(c.vel);w._previewBrush=undefined;}}
for(const mode of ['prod','r5']){
  // 1) low-speed braking cannot exceed what the brake torque allows, and does not depend on the step size
  const dec=[];
  for(const dt of [1e-3,2.5e-4]){const c=mk('TOY_86',mode,dt);roll(c,10);c.gear=0;let v0=null,t0=0,t=0,ve=0,bt=0,n=0;
    while(c.vel.len()>1.5&&t<20){c.input.throttle=0;c.input.brake=.3;c.step(dt);t+=dt;const v=c.vel.len();
      if(v<8&&v>3){if(v0===null){v0=v;t0=t;}ve=v;bt+=c.wheels.reduce((a,w)=>a+w.brakeT/w.Rl+.012*w.Fz,0);n++;var te=t;}}
    const d=(v0-ve)/(te-t0),lim=bt/n/c.mTot;assert.ok(d<=lim*1.02,`${mode} dt=${dt}: decel ${d/G}g > brake limit ${lim/G}g`);dec.push(d);}
  assert.ok(Math.abs(dec[0]-dec[1])/dec[1]<.02,`${mode}: braking depends on dt`);
  // 2) steady cornering: tyre forces at the contact patches leave no unbalanced roll moment about the CG
  {const c=mk('NIS_S15',mode);roll(c,20);c.gear=3;c.engineW=Math.max(c.inputShaft()*c.gearRatio(),c.spec.idleRpm*Math.PI/30);
    let I=0,M=0,F=0,n=0;
    for(let i=0;i<9000;i++){const e=20-c.vLocal.z;I+=e*1e-3;c.input.throttle=Math.max(0,Math.min(1,.2+e*.8+I*.5));c.input.steer=Math.min(.18,i*1e-3*.5);c.step(1e-3);
      if(i>7000){for(const w of c.wheels){const r=w.cp.clone().sub(c.pos),f=w.n.clone().scale(w.Fz).addScaled(w.fwd,w.fx).addScaled(w.lat,w.fy);
        M+=(r.y*f.z-r.z*f.y)*c.fwd.x+(r.z*f.x-r.x*f.z)*c.fwd.y+(r.x*f.y-r.y*f.x)*c.fwd.z;F+=(f.x*c.left.x+f.y*c.left.y+f.z*c.left.z)*c.spec.cgHeight;}n++;}}
    assert.ok(Math.abs(M/F)<.03,`${mode}: unbalanced roll moment ${(100*M/F).toFixed(1)}% of Fy*h`);}
  // 3) all wheels locked, sliding at 20 and 45 degrees: the path stays straight
  for(const th of [20,45]){const c=mk('TOY_86',mode);roll(c,20,th);c.gear=0;const h0=Math.atan2(c.vel.x,c.vel.z);let dev=0;
    for(let i=0;i<8000&&c.vel.len()>3;i++){c.input.brake=1;c.input.handbrake=1;c.input.throttle=0;c.step(1e-3);
      dev=Math.max(dev,Math.abs(((Math.atan2(c.vel.x,c.vel.z)-h0+Math.PI)%(2*Math.PI))-Math.PI));}
    assert.ok(dev*57.3<3,`${mode}: locked slide at ${th} deg bent ${(dev*57.3).toFixed(1)} deg`);}
  console.log('PASS method fixes',mode,'braking limit, roll moment balance, locked slide direction');
}
