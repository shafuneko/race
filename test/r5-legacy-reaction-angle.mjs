import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { frontReactionAngle } from '../src/assist/drift-reaction-angle.js';
import { driftSteering } from '../src/assist/drift-steering.js';
import { ASSIST } from '../src/assist/steering.js';
import { LAYOUT } from '../src/sim/track-core.js';
import { World, DT } from '../src/sim/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';

const RAD = Math.PI / 180;
const DEG = 1 / RAD;
const near = (a,b,eps=1e-9) => assert.ok(Math.abs(a-b) <= eps, String([a,b,eps]));
const routes = { normal:'', A:'?physics=r5-test&rack=legacy', B:'?physics=r5-test&rack=front-reaction' };
const mode = route => r5RackMode(resolveLaunchContext(routes[route]));

const fake = (fL, fR, side = 1) => ({ spec:{caster:.12,maxSteer:.60}, wheels:[
  {front:true,contact:true,Fz:3100,Vx:20,Vy:side*20*Math.tan(.05),steer:side*.04,fy:-side*fL,Rl:.31},
  {front:true,contact:true,Fz:3100,Vx:20,Vy:side*20*Math.tan(.05),steer:side*.20,fy:-side*fR,Rl:.31},
]});
const left = frontReactionAngle(fake(2100, 550), .16);
const right = frontReactionAngle(fake(550, 2100), .16);
assert.ok(.09 < left && left < right && right < .25, 'the loaded restoring wheel weights the target more heavily');
near(left, -frontReactionAngle(fake(2100,550,-1),-.16));
assert.equal(frontReactionAngle(fake(0,0),.16),.16, 'no artificial angle with no usable reaction');
assert.equal(frontReactionAngle(fake(-1400,-1200),.16),.16, 'do not use a wrong-sign transient');
const backwards=fake(2100,550);
for(const w of backwards.wheels)w.Vx=-9;
assert.equal(frontReactionAngle(backwards,.16),.16);
const source = fake(2100,550);
source.vLocal={x:.2,z:13};
source.tireF={aPeak:8*RAD};
source._angVelLocalY=()=>.1;
source.acc={x:0,y:9.81,z:0};
source.left={x:1,y:0,z:0};
source.fwd={x:0,y:0,z:1};
source.input={throttle:.3,brake:0,handbrake:0};
Object.assign(source.spec,{wheelbase:2.57,frontWeight:.55});
const low = driftSteering(source, .1, 1, ASSIST.std, () => { throw Error('must not request reaction inside A’s grip gate'); });
assert.equal(low.base,0);
source.vLocal.x=4;source.vLocal.z=24;
const nominal = driftSteering(source, .1, 1, ASSIST.std);
const revised = driftSteering(source, .1, 1, ASSIST.std, frontReactionAngle);
assert.equal(nominal.trim,revised.trim);
assert.equal(nominal.weight,revised.weight);
assert.equal(nominal.betaRate,revised.betaRate);
assert.notEqual(nominal.align,revised.align);

function flat(mu) {
  return { layout:{ spawnS:1000,startS:0,sectors:[] },length:50000,hw:[1e5],
    poseAt:s=>({ x:0,y:0,z:s,yaw:0,i:0 }), project:(x,z,_h,o)=>Object.assign(o,{ i:0,d:x,s:z }),
    query:(x,z,_h,o)=>Object.assign(o,{ i:0,y:0,nx:0,ny:1,nz:0,mu,drag:0,type:0,d:x,s:z,bump:0 }) };
}
function live({route='normal',v=13,mu=.58,id='TOY_86',side=1,beta=0,yaw=0,power=.25,k=1250,
  input,style='drift',wheel=false,gyro=false,gyroWait=false,mf=false,device='gamepad'}={}) {
  const corner=v===13;
  const world=new World(buildSpec('F','RWD',null,'I6_NA',id),corner?LAYOUT:null,corner?null:flat(mu),{tireMode:mf?'mf':'r5'});
  const c=world.car,ctl=new Controls();
  world.respawn(corner?554:1000);
  c.tireStartT=c.spec.slick?85:45;
  c.vel.copy(c.fwd).scale(v).addScaled(c.left,side*v*Math.tan(beta*RAD));c.prevVel.copy(c.vel);
  c.q.irotate(c.vel,c.vLocal);c.speed=c.vel.len();c.angVel.set(0,side*yaw,0);
  for(const w of c.wheels){w.omega=v/w.Rl;w.prevHv.copy(c.vel);}
  c.gear=v<23?2:3;c.auto=false;c.abs=true;setTractionMode(c,'drift');c.engineW=c.inputShaft()*c.gearRatio();
  if(!corner)world.step();
  ctl.device=device;
  ctl.settings={style,wheelMode:wheel,driftRack:mode(route),steerAssist:true,assistLevel:'std',steerSens:1};
  if(gyro)Object.assign(ctl.controllerGyro,{status:()=> 'ready',ownsPad:()=>true,sample:()=>side*.07});
  if(gyroWait)ctl.controllerGyro.status=()=> 'returnCenter';
  const rows=[];
  for(let i=0;i<k;i++){
    ctl.raw.steer=side*(input?.(i)??0);ctl.raw.throttle=power;
    const pre=ctl._steerCmd??0;
    ctl.apply(c,DT);
    const d=ctl.steeringDebug;
    assert.ok(d.mode==='gyro'||d.mode==='wheel'||Math.abs(d.cmd-pre)<=6*DT+1e-12);
    rows.push({angle:d.cmd*DEG*side,beta:Math.atan2(c.vLocal.x,c.vLocal.z)*DEG*side,yaw:c._angVelLocalY()*DEG*side,
      weight:d.weight,align:d.align*side,base:d.base*side,trim:d.trim*side,damp:d.returnDamp*side,
      drift:ctl.driftActive,rack:d.rackReleased??null,tc:c.tcDrift,cut:c._tcCut});
    world.step();
  }
  return rows;
}
const gripInput=i=>i<350?-.14:0;
for(const side of [1,-1]){
  const o={side,input:gripInput};
  const a=live({...o,route:'A'}),n=live(o),b=live({...o,route:'B'});
  assert.deepEqual(n,a,'ordinary subtle tilt, manual steering, release, TC and every simulated state stay identical to A in grip');
  assert.ok(n.every(x=>x.weight===0&&!x.drift&&x.rack===null&&x.tc&&x.cut===0));
  assert.ok(b.filter(x=>x.drift).length>650,'published B reproduces the false grip assistance');
  const worst=(rows)=>Math.max(...rows.map(x=>Math.abs(x.angle)));
  console.log('Kirishima grip side',side,'max steer A/new/B',worst(a),worst(n),worst(b),'auto active (ms):',n.filter(x=>x.drift).length,b.filter(x=>x.drift).length);
}
const experiment=process.argv.includes('--trace');
const traces={};
for(const [id,mu] of [['TOY_86',.58],['NIS_S15',1]]){
  const o={id,mu,v:32,beta:15,yaw:-.32,power:.46,k:4100};
  const a=live({...o,route:'A'}),n=live(o),b=live({...o,route:'B'}),mirror=live({...o,side:-1});
  assert.ok(n.some((x,k)=>x.weight>.9&&Math.abs(x.align-a[k].align)>.002),'accepted reactions genuinely change the assisted target');
  assert.ok(n.every(x=>x.rack===null&&x.tc),'legacy angle path never acts as the free rack');
  const reverse=rows=> -Math.min(...rows.map(x=>x.beta));
  assert.ok(reverse(n)<5,'no large opposite slide from the modified legacy angle');
  assert.ok(reverse(n)<Math.max(3,2*reverse(a)),'remain near legacy recovery');
  assert.ok(reverse(n)<reverse(b),'opposite slide is smaller than the free-rack trial');
  for (let i=0;i<n.length;i++){
    near(n[i].angle,mirror[i].angle,1e-7);near(n[i].beta,mirror[i].beta,1e-7);
    near(n[i].yaw,mirror[i].yaw,1e-7);
  }
  console.log('real slide',id,'reverse beta A/new/B',reverse(a),reverse(n),reverse(b));
  if(experiment)traces[id]={a,n,b};
}
for(const id of ['TOY_86','NIS_S15']) {
  const o={id,v:24,mu:.58,beta:15,yaw:-.32,power:.28,k:1950,input:i=>i<400?-.24:0};
  const a=live({...o,route:'A'}),n=live(o);
  const jump=Math.abs(n[400].angle-n[399].angle);
  assert.ok(jump<.2,'centre input does not add a steering snap');
  assert.ok(n.every(x=>x.rack===null),'the active angle cannot change legacy hand control into a virtual grab/release');
  const diff=Math.max(...n.slice(380,900).map((x,i)=>Math.abs(x.angle-a[i+380].angle)));
  assert.ok(diff < 2,'legacy release is preserved within the small change in its angle target');
  console.log('real driver release',id,'first road angle step (deg)',jump,'max departure from legacy (deg)',diff);
  if(experiment)traces[id+'-release']={a,n};
}
for(const o of [{style:'grip'},{style:'sim'},{wheel:true},{gyro:true},{gyroWait:true},{mf:true}]) {
  const options={...o,input:gripInput,v:24,beta:15,yaw:-.32,k:150};
  assert.deepEqual(live(options),live({...options,route:'A'}));
}
if(experiment){
  const {writeFileSync}=await import('node:fs');writeFileSync('legacy-angle-traces.json',JSON.stringify(traces));
}
console.log('PASS reaction-weighted angle, exact legacy grip/release and direct modes, mirrored slide and independent B route');
