import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { recoveryAlignmentScale } from '../src/assist/drift-recovery-angle.js';
import { limitSteering } from '../src/assist/steering-limits.js';
import { buildSpec } from '../src/sim/carspec.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';
import { World, DT } from '../src/sim/world.js';

const RAD = Math.PI / 180;
const carStub = (yaw = .7) => ({
  input:{throttle:.75}, _angVelLocalY: () => yaw, wheels: [{contact: true, Fz: 2800}, {contact: true, Fz: 3100}],
});
const fade = (car, {raw=0, filtered=0, base=.15, beta=.15, rate=-.85}={}) =>
  recoveryAlignmentScale(car, raw, filtered, base, beta, rate);
const full = fade(carStub());
assert.ok(Math.abs(full - .35) < 1e-10);
assert.equal(fade(carStub(-.7), {base:-.15,beta:-.15,rate:.85}), full);
for (const o of [{rate:0}, {rate:.15}, {base:-.15}, {beta:-.15}, {beta:0}, {raw:.65}, {filtered:-.65}]) {
  assert.equal(fade(carStub(),o),1);
}
assert.equal(fade(carStub(-.7)),1);
const unsupported=carStub(); unsupported.wheels[1].contact=false;
assert.equal(fade(unsupported),1);
const pedal=carStub(); pedal.input.throttle=.2;
assert.equal(fade(pedal),1,'do not change the existing low-throttle return');
pedal.input.throttle=.35;
assert.ok(fade(pedal)>full && fade(pedal)<1);
for (const [key,values] of Object.entries({raw:[0,.27,.36,.45,.55],rate:[-.65,-.50,-.38,-.27,-.13]})) {
  let previous=0;
  for (const x of values) {
    const scale=fade(carStub(),{[key]:x});
    assert.ok(scale>=previous && scale>=.35 && scale<=1);
    previous=scale;
  }
}

const current = r5RackMode(resolveLaunchContext(''));
const old = r5RackMode(resolveLaunchContext('?physics=r5-test&rack=legacy'));
const trialB = r5RackMode(resolveLaunchContext('?physics=r5-test&rack=front-reaction'));
const flat = (mu, transition) => ({
  layout:{spawnS:1000,startS:0,sectors:[]}, length:50000, hw:[1e5],
  poseAt:s=>({x:0,y:0,z:s,yaw:0,i:0}),
  project:(x,z,_h,o)=>Object.assign(o,{i:0,d:x,s:z}),
  query:(x,z,_h,o)=>Object.assign(o,{i:0,y:0,nx:0,ny:1,nz:0,type:0,d:x,s:z,bump:0,drag:0,
    mu: transition ? mu+(1-mu)*Math.max(0,Math.min(1,(z-1023.19)/1.5)) : mu }),
});

function simulate({id='NIS_S15', v=24, beta=15, yaw=.63, mu=.58, throttle=.75, side=1, n=2100,
  transition=false, entry=false, ablate=false, fromEntry=false, traction='drift', rack=current,
  style='drift', device='gamepad', ext=null, fixed=0, model='r5'}={}) {
  const world=new World(buildSpec('F','RWD',null,'I6_NA',id),null,flat(mu,transition),{tireMode:model});
  const c=world.car, ctl=new Controls();
  world.respawn(1000); c.tireStartT=c.spec.slick?85:45;
  c.vel.copy(c.fwd).scale(v).addScaled(c.left,side*v*Math.tan(beta*RAD));
  c.prevVel.copy(c.vel); c.q.irotate(c.vel,c.vLocal); c.speed=c.vel.len(); c.angVel.set(0,side*yaw,0);
  for(const w of c.wheels){w.omega=v/w.Rl;w.prevHv.copy(c.vel);}
  c.gear=v<23?2:3;c.auto=false;c.abs=true;setTractionMode(c,traction);c.engineW=c.inputShaft()*c.gearRatio();
  world.step();
  ctl.device=device; ctl.settings={style,driftRack:rack,steerAssist:true,assistLevel:'std',steerSens:1,wheelMode:ext==='wheel'};
  if(ext==='gyro') Object.assign(ctl.controllerGyro,{status:()=> 'ready',ownsPad:()=>true,sample:()=>side*.10});
  if(ext==='gyroWait') ctl.controllerGyro.status=()=> 'returnCenter';
  const rows=[];
  let signAtReturn=side;
  for(let i=0;i<n;i++){
    const t=i*DT;
    ctl.raw.throttle=throttle;
    ctl.raw.steer=side*(entry?(t<.15?-.3:t<.67?1:t<1.07?-.24:0):fixed);
    ctl.raw.handbrake=entry&&t>=.17&&t<.67 ? 1 : 0;
    if(entry&&i===1070) signAtReturn=Math.sign(c.vLocal.x);
    const prev=ctl._steerCmd??0;
    ctl.apply(c,DT);
    const d=ctl.steeringDebug;
    const applies=d.mode==='drift'&&rack===current&&ext!=='gyroWait'&&model==='r5';
    if(applies&&(ablate||entry&&!fromEntry&&i<1070)) {
      // Exact pre-change #108 target, retaining the same current front-reaction
      // angle, driver trim, original return damping and rack rate.
      ctl._steerCmd=limitSteering(d.base+d.trim+d.returnDamp,prev,c.spec.maxSteer,DT);
      c.input.steer=ctl._steerCmd/c.spec.maxSteer;
    }
    if(d.mode!=='gyro'&&d.mode!=='wheel')assert.ok(Math.abs(ctl._steerCmd-prev)<=6*DT+1e-12);
    if(!applies)assert.equal(d.alignReturnScale,1);
    if(d.alignReturnScale<1) {
      assert.ok(d.base*d.beta>0 && d.betaRate*d.beta<0 && c._angVelLocalY()*d.beta>0);
      assert.ok(Math.abs(ctl.raw.steer)<.55&&Math.abs(ctl.f.steer)<.55);
    }
    rows.push([Math.atan2(c.vLocal.x,c.vLocal.z)/RAD*signAtReturn,c._angVelLocalY()*signAtReturn/RAD,
      ctl._steerCmd*signAtReturn/RAD,d.alignReturnScale,c._tcCut,
      d.trim*signAtReturn/RAD,d.returnDamp*signAtReturn/RAD,ctl.f.throttle,
      side*c.wheels[0].fy,side*c.wheels[1].fy,side*c.wheels[2].fy,side*c.wheels[3].fy,
      c.speed,c.wallHit?1:0,ctl.driftActive?1:0]);
    world.step();
  }
  const begin=entry?1070:0;
  const cross=rows.findIndex((r,i)=>i>begin&&r[0]<=0&&rows[i-1][0]>0);
  const end=rows.findIndex((r,i)=>i>cross+10&&r[0]>-.05&&r[0]>rows[i-1][0]&&r[0]<.1);
  const reversed=cross<0?0:-Math.min(...rows.slice(cross,end<0?rows.length:end).map(x=>x[0]));
  return {rows,cross,reversed};
}

function paired(options) {
  const before=simulate({...options,ablate:true}),after=simulate(options);
  assert.ok(after.rows.every(r=>r.every(Number.isFinite)&&r[7]===options.throttle&&r[13]===0));
  return {before,after};
}
for (const traction of ['drift','off']) {
  const o={id:'NIS_S15',throttle:.75,traction};
  const {before,after}=paired(o), mirror=simulate({...o,side:-1});
  assert.ok(before.reversed>12&&after.reversed<1);
  assert.equal(after.cross,mirror.cross);
  assert.ok(Math.abs(after.reversed-mirror.reversed)<1e-7);
  for(let i=0;i<after.rows.length;i++)for(let j=0;j<8;j++)
    assert.ok(Math.abs(after.rows[i][j]-mirror.rows[i][j])<1e-7);
  console.log('S15 86km/h 75% first reverse, traction',traction,before.reversed,after.reversed);
}
for (const id of ['TOY_86','NIS_S15']) {
  const o={id,v:32,yaw:1,throttle:1};
  const {before,after}=paired(o);
  assert.ok(after.reversed <= before.reversed && after.reversed < 18);
  assert.ok(after.rows.some((r,i)=>i>after.cross&&r[0]<-6&&r[3]===1&&Math.abs(r[2])>3),
    'do not suppress opposite-side correction while it is arresting the previous rotation');
  console.log(id,'115km/h full throttle first reverse',before.reversed,after.reversed);
}
for(const transition of [false,true]){
  const o={id:'TOY_86',v:22,beta:0,yaw:0,mu:transition?.64:.65,throttle:.35,n:1900,entry:true,transition};
  const {before,after}=paired(o);
  assert.ok(before.reversed>1&&after.reversed<.6 && after.cross>=0);
  assert.equal(Math.max(...after.rows.map(r=>r[4])),0);
  const liveAll=simulate({...o,fromEntry:true});
  assert.ok(liveAll.reversed<=before.reversed && liveAll.cross>=0);
  console.log('Driver-induced 86 35% entry, surface changes',transition,before.reversed,after.reversed);
}
// Strong held input, non-recovering powered slide, MF and direct modes keep their targets.
for(const control of [{fixed:.7},{yaw:-.65,n:160},{rack:old},{rack:trialB},{style:'grip'},{style:'sim'},
  {ext:'gyro'},{ext:'wheel'},{ext:'gyroWait'},{model:'mf'}]){
  const o={n:130,throttle:.70,...control};
  const normal=simulate(o),base=simulate({...o,ablate:true});
  assert.deepEqual(normal,base);
  assert.ok(normal.rows.every(r=>r[3]===1));
}
const grip=simulate({n:200,throttle:.2,v:13,beta:0,yaw:0,fixed:.13});
assert.ok(grip.rows.every(r=>r[3]===1&&r[14]===0));
console.log('PASS powered recovery angle, mirror, powered hold, direct input and grip');
