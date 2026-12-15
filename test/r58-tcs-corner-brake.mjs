import assert from 'node:assert/strict';
import { Car } from '../src/sim/car.js';
import { World } from '../src/sim/world.js';
import { LAYOUT } from '../src/sim/track-core.js';
import { buildSpec } from '../src/sim/carspec.js';
import { updateBrakes } from '../src/sim/control/brakes.js';

function brakes({mode='r5',tcSport=false,tcDrift=false,reverse=false,grip=1,loaded=1700,kappa=.08,lat=1,driver=0}={}) {
  const tire={kPeak:.12, aPeak:.15, mu: (_n,s)=>s};
  const wheel=(f,k,Fz,surfMu,fy)=>({front:f,driven:!f,kappa:k,_kT:.055,contact:true,Fz,surfMu,fy,Vx:18,Rl:.31,omega:62,brk:{factor:()=>1,update:()=>{}},fx:500});
  const high=wheel(false,kappa,loaded,grip,-1250*lat), low=wheel(false,.01,3300,1,-2450*lat);
  const rear=reverse?[low,high]:[high,low];
  const w=[wheel(true,0,3000,1,0),wheel(true,0,3000,1,0),...rear];
  const car={spec:{brakeMaxTorque:4800,handbrakeTorque:3600,brakeBias:.65},wheels:w,tireR:tire,tireF:tire,
    previewTire:mode,tc:true,tcSport,tcDrift,gear:2,speed:18,vLocal:{x:0,z:18},_angVelLocalY:()=>0,
    driveAxles:[{w:rear,T:200}],input:{handbrake:0}};
  updateBrakes.call(car,.001,.30,driver,()=>0);
  return {high:high.tcB,low:low.tcB,manual:high.brakeT+low.brakeT};
}
const base=brakes({mode:'mf'}), candidate=brakes();
assert.ok(candidate.high>0 && candidate.high<base.high*.60, 'fades only moderate wheel-brake authority in this loaded R5 corner');
assert.equal(candidate.low,0);
assert.deepEqual(brakes({reverse:true}),candidate);
for (const cfg of [{lat:0},{grip:.45},{loaded:600},{kappa:.18},{tcSport:true},{tcDrift:true},{kappa:.015},{driver:.55}]) {
  assert.deepEqual(brakes(cfg),brakes({...cfg,mode:'mf'}),JSON.stringify(cfg));
}
for(const lat of [-1,.1,.6,1,2])assert.deepEqual(brakes({lat}),brakes({lat:-lat}));
function gripExit(id, tc, {speed=13, peak=.70, splitGrip=1}={}) {
  const w=new World(buildSpec('F','RWD',null,'I6_NA',id),LAYOUT,null,{tireMode:'r5'});
  w.respawn(554);
  const c=w.car;c.auto=false;c.abs=false;c.tc=false;c.gear=2;
  c.vel.set(c.fwd.x*speed,c.fwd.y*speed,c.fwd.z*speed);c.prevVel.copy(c.vel);
  for(const x of c.wheels){x.omega=speed/x.Rl;x.prevHv.copy(c.vel);}
  c.engineW=c.inputShaft()*c.gearRatio();w.step();
  const query=w.track.query.bind(w.track), inner=c.wheels[3];
  let time=-1;
  w.track.query=(x,z,h,o)=>{const ans=query(x,z,h,o);if(h===inner.hint&&time>=1.35&&time<2.25)ans.mu*=splitGrip;return ans;};
  return { w, c, update(t,ctl){ time=t;c.tc=tc&&t>=.78;Object.assign(c.input,ctl);w.step(); }};
}
function paired(id, cfg) {
  const A=gripExit(id,false,cfg),B=gripExit(id,true,cfg);
  const a=A.c,b=B.c,rad=180/Math.PI, ang=x=>Math.atan2(Math.sin(x),Math.cos(x));
  const m={maxBetaOff:0,maxBetaOn:0,betaDifference:0,peakBrake:0,onSlip:0,offSlip:0,brakeSteps:0,cutSteps:0,endSpeed:0};
  for(let i=0;i<(cfg.duration??2.7)*1000;i++){
    const s=A.w.s,p=A.w.track.poseAt(s+4+a.speed*.1), target=Math.atan2(p.x-a.pos.x,p.z-a.pos.z),yaw=Math.atan2(a.fwd.x,a.fwd.z);
    const steer=Math.max(-.55,Math.min(.55,1.8*ang(target-yaw)/a.spec.maxSteer));
    const throttle=.1+((cfg.peak??.7)-.1)*Math.max(0,Math.min(1,(s-554-13)/11));
    const dt=i*.001;A.update(dt,{steer,throttle});B.update(dt,{steer,throttle});
    assert.ok([a,b].every(c=>!c.wallHit&&c.wheels.every(w=>[0,1,4,5].includes(w.surf))), `${id} i=${i} on/off surfaces ${b.wheels.map(w=>w.surf)} / ${a.wheels.map(w=>w.surf)}`);
    const beta=c=>Math.abs(Math.atan2(c.vLocal.x,c.vLocal.z))*rad;
    const rearSpin=c=>Math.max(...c.wheels.slice(2).map(w=>(w.omega*w.Rl-w.Vx)/Math.max(1,Math.abs(w.Vx))));
    m.maxBetaOff=Math.max(m.maxBetaOff,beta(a));m.maxBetaOn=Math.max(m.maxBetaOn,beta(b));m.betaDifference=Math.max(m.betaDifference,beta(b)-beta(a));
    m.peakBrake=Math.max(m.peakBrake,...b.wheels.map(w=>w.tcB));m.onSlip=Math.max(m.onSlip,rearSpin(b));m.offSlip=Math.max(m.offSlip,rearSpin(a));
    if(b.wheels.some(w=>w.tcB>0))m.brakeSteps++;
    if(b._tcCut>0)m.cutSteps++;
    m.endSpeed=b.speed;
  }
  return m;
}
const mild=paired('NIS_S15',{peak:.35});
assert.equal(mild.brakeSteps,0);assert.equal(mild.cutSteps,0);assert.equal(mild.betaDifference,0);
const dry=paired('NIS_S15',{});
assert.ok(dry.brakeSteps>500 && dry.cutSteps===0 && dry.betaDifference<1.03 && dry.peakBrake<600 && dry.onSlip<.097 && dry.offSlip>.109, JSON.stringify(dry));
const split=paired('NIS_S15',{splitGrip:.45});
assert.ok(split.peakBrake>780 && split.onSlip<.10 && split.maxBetaOn<3 && split.maxBetaOff>10,JSON.stringify(split));
const spin=paired('MCL_720S',{speed:15,peak:.9,splitGrip:.45,duration:2.45});
assert.ok(spin.peakBrake>2200 && spin.maxBetaOn<15 && spin.maxBetaOff>40 && spin.onSlip<.17,JSON.stringify(spin));
console.log(JSON.stringify({mild,dry,split,spin}));
console.log('R5 TC corner brake: mirrored/unchanged branches and dry/split/heavy real-course pairs pass');
