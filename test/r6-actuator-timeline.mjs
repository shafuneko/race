import assert from 'node:assert/strict';
import {fixture,inputs} from './research/implicit-fixture.mjs';
import {gradientInterval17} from './research/moving-17-gradient.mjs';
import {actuatorInterval} from './research/actuator-interval.mjs';

const {p,y,patches,h}=fixture(8,8,3,'none','parabolic',
  {transport:'material',ratio:1,resolution:{scheme:'tread',load:'continuous',seconds:.00025,travel:.02,angle:.02}});
const a=inputs(8,.4,false),b=inputs(8,.4,true);
const t0=.4,t1=.404,sw=t0+.37*(t1-t0);
const timeline=[{at:0,...a},{at:sw,...b},{at:t1,...a}];
const call=(commands,options)=>actuatorInterval(p,y,patches,h,commands,t0,t1,options);
const start=structuredClone({p,y,patches,h,timeline});
const direct=(s,hs,c,dt,vehicle=p)=>gradientInterval17(vehicle,s,patches,hs,c.links,dt,c.torque);
const result=call(timeline);
assert.equal(result.segments.length,2);
const first=direct(y,h,a,sw-t0),last=direct(first.state,first.histories,b,t1-sw);
assert.deepEqual(result.state,last.state);
assert.deepEqual(result.histories,last.histories);
assert.deepEqual(result,call(timeline.map(c=>({...c,ABS:true,TCS:true,skill:7}))));
assert.deepEqual(call([{at:t0,...b}]).state,direct(y,h,b,t1-t0).state);
const quantized=direct(y,h,a,t1-t0);
const diff=Math.max(...result.state.slice(29,33).map((x,i)=>Math.abs(x-quantized.state[i+29])));
assert.ok(diff>1e-3);
assert.throws(()=>call(timeline,{maxIterations:1}),/converge/);
assert.throws(()=>call([timeline[1]]),/timeline/);
assert.throws(()=>call([...timeline,timeline[2]]),/timeline/);
// Tick timestamps split the exact 1 ms window at 370 microseconds.
const integer=actuatorInterval(p,y,patches,h,[{at:0,...a},{at:400370,...b}],400000,401000,{},1e6);
const left=direct(y,h,a,.000370);
const right=direct(left.state,left.histories,b,.000630);
assert.deepEqual(integer.state,right.state);
assert.deepEqual(integer.histories,right.histories);
const accuracy={force:10,moment:.5,power:100};
assert.throws(()=>call(timeline,{accuracy:{...accuracy,force:0}}),/accuracy/);
assert.throws(()=>call(timeline,{accuracy:{...accuracy,force:1e-14,maxDepth:0}}),/unresolved mechanical/);
const adaptive=call(timeline,{accuracy});
let replay={state:y,histories:h},splits=0,steps=0;
for(const segment of adaptive.segments){
  const {resolution:r,steps:accepted}=segment.result;
  assert.ok(r.accepted<=1&&r.acceptedPairs===r.splits+1);
  splits+=r.splits;
  for(const q of accepted){
    const command=segment.left<sw?a:b;
    replay=direct(replay.state,replay.histories,command,q.dt);
    assert.deepEqual(q.state,replay.state);
    assert.deepEqual(q.histories,replay.histories);
    steps++;
  }
}
assert.ok(splits>0);
assert.deepEqual(replay.state,adaptive.state);
assert.deepEqual({p,y,patches,h,timeline},start);

// Fixed joint test. A torque applied purely to these joints changes the
// required reaction impulse with the opposite sign and does zero work.
// A free rig with those reactions applied must follow the same motion.
const rig={...p,fixedSteering:true},s=y.slice();
assert.throws(()=>direct(y,h,a,.001,rig),/fixed steering/);
s[33]=s[34]=0;
const dt=.001;
const r=direct(s,h,a,dt,rig);
assert.equal(r.steps.length,1);
const impulse=r.steps[0].steeringImpulse;
const extra=[19,-7],adjust=q=>({...a,torque:a.torque.map((x,i)=>i<5?x:x+q[i-5])});
const loaded=direct(s,h,adjust(extra),dt,rig);
assert.deepEqual(r.state,loaded.state);
assert.deepEqual(r.histories,loaded.histories);
for(let j=0;j<2;j++)assert.ok(Math.abs(loaded.steps[0].steeringImpulse[j]-impulse[j]+dt*extra[j])<1e-12);
const free=direct(s,h,adjust(impulse.map(x=>x/dt)),dt);
const error=Math.max(...r.state.map((x,i)=>Math.abs(x-free.state[i])));
assert.ok(error<1e-9);
console.log(JSON.stringify({sw,pieces:result.segments.map(s=>s.right-s.left),diff,impulse,error,splits,steps}));
