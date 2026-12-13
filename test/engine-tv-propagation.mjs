import assert from 'node:assert/strict';
import {connectTvPropagation,makeTvReplayClockGuard,recordedSourceDelay,tvRetardedTransfer} from '../src/game/enginesound/tv-propagation.js';
function makePath(fn, hz=30) {
  const g=new Float32Array(8*hz*7);
  for(let i=0;i<g.length/8;i++)g.set(fn(i/hz),i*8);
  return g;
}
const origin={x:0,y:0,z:0}, pos=(z)=>[0,0,z];
const fixed=makePath(()=>pos(60));
const fixedD=recordedSourceDelay(fixed,30,2,origin);
assert.ok(Math.abs(fixedD - 60/343)<1e-12);
for(const v of [-80,-45,45,80,140]) {
  const start=300, g=makePath(t=>pos(start-v*t));
  const t=.92, range=start-v*t, d=recordedSourceDelay(g,30,t,origin);
  assert.ok(Math.abs(d-range/(343-v)) < .0005);
  const next=recordedSourceDelay(g,30,t+.025,origin);
  const physical = 1 - (next-d)/.025;
  assert.ok(Math.abs(physical - 343/(343-v)) < .003);
}
const circle=makePath(t=>[70+35*Math.cos(1.4*t),3,35*Math.sin(1.4*t)]);
let peak=0;
for(let t=1;t<5;t+=.031) {
  const d=recordedSourceDelay(circle,30,t,origin);
  const residual=Math.abs(343*d - Math.hypot(70+35*Math.cos(1.4*(t-d)),3,35*Math.sin(1.4*(t-d))));
  peak=Math.max(peak,residual);
}
assert.ok(peak<.03,peak);
assert.equal(recordedSourceDelay(fixed,30,2,{x:NaN,y:0,z:0}),null);
assert.equal(recordedSourceDelay(new Float32Array(8),30,2,origin),null);
assert.equal(recordedSourceDelay(makePath(()=>pos(400)),30,2,origin),1);
console.log('PASS recorded retarded time: exact static, straight-line Doppler, turn interpolation error (m)',peak);

const clock = makeTvReplayClockGuard();
assert.equal(clock(0,0),false);
assert.equal(clock(.017,.018),false);
assert.equal(clock(.067,.067),false);
assert.equal(clock(.167,.867),true,'main thread stalls while media keeps running');
assert.equal(clock(.267,1.277),false,'do not repeatedly gate consistently slow updates');
assert.equal(clock(.367,1.677),false);
assert.equal(clock(.467,1.684),false);
assert.equal(clock(.567,2.384),true,'later isolated gap still re-primes');
assert.equal(clock(.567,2.384),false,'both clocks freeze on audio-context suspend fixture');
assert.equal(clock(.583,2.401),false,'resuming a shared freeze retains valid history');
assert.equal(clock(.683,2.401),false);
assert.equal(clock(.783,2.401),false);
assert.equal(clock(.801,2.418),true,'picture changed during actual audio suspension');
assert.equal(clock(0,2.44),true,'rewind');
console.log('PASS replay/media discontinuity guard, slow frames and shared suspension');

// The native companion fixture really suspends during a two-tap fade;
// this cheap regression protects the scheduling order without Chromium.
class Param {
  writes = [];
  setValueAtTime(value,t) { this.writes.push({value,t}); }
  setTargetAtTime(value,t) { this.setValueAtTime(value,t); }
  linearRampToValueAtTime() {}
  cancelAndHoldAtTime() {}
  cancelScheduledValues() {}
}
const delays = [];
const node = () => ({connect: dst => dst, disconnect() {}});
const ctx = {
  currentTime:0,
  createDelay() {
    const delayTime = new Param();
    delays.push(delayTime);
    return {...node(), delayTime};
  },
  createGain() {return {...node(), gain: new Param()};}
};
const route = connectTvPropagation(ctx,node(),node());
for(let j=0;j<60;j++) route.apply({delay:.11},j/60);
route.apply({delay:.41,cut:true},1);
const writes = delays.map(d=>d.writes.length);
route.apply({delay:.23,reset:true},1.02);
route.apply({delay:.24},1.054);
assert.deepEqual(delays.map(d=>d.writes.length),writes,'do not retarget audible tails');
route.apply({delay:.25},1.057);
assert.deepEqual(delays[0].writes.at(-1),{value:.25,t:1.057},'retarget muted tap to latest camera');
route.apply({delay:.28},1.35);
assert.deepEqual(delays[0].writes.at(-1),{value:.28,t:1.35},'refill uses current camera');
assert.equal(route.isPriming(),false);
console.log('PASS reset pauses camera retarget until both gains are silent');

for(const r of [0,5,20,65,120,270,300]){
  const transfer=tvRetardedTransfer(r/343);
  assert.ok(Math.abs(transfer.gain - 1/(1+r/14)) < 1e-12);
  assert.ok(Math.abs(transfer.cut - Math.max(1800,18000/(1+r/45))) < 1e-8);
}
assert.equal(tvRetardedTransfer(1).gain,0);
assert.ok(tvRetardedTransfer(.95).gain < tvRetardedTransfer(.9).gain);
assert.ok(tvRetardedTransfer(65/263).gain < tvRetardedTransfer(65/343).gain);
assert.ok(tvRetardedTransfer(65/423).gain > tvRetardedTransfer(65/343).gain);

const frequencies=[];
const optionalGains=[];
const isolatedCtx={...ctx,
  createBiquadFilter(){const frequency=new Param();frequencies.push(frequency);return {...node(),frequency,Q:{}};},
  createGain(){const gain=new Param();optionalGains.push(gain);return {...node(),gain};},
};
const cutRoute=connectTvPropagation(isolatedCtx,node(),node(),{output:node(),watch:node()});
for(let j=0;j<60;j++)cutRoute.apply({delay:.125},j/60);
const near=tvRetardedTransfer(.125),far=tvRetardedTransfer(.60);
assert.equal(frequencies[0].writes.at(-1).value,near.cut);
assert.equal(optionalGains[2].writes.at(-1).value,near.gain);
const n=freq=>freq.writes.length;
const oldCounts=[n(frequencies[0]),n(optionalGains[2])];
cutRoute.apply({delay:.6,cut:true},1);
assert.deepEqual([n(frequencies[0]),n(optionalGains[2])],oldCounts,'outgoing camera keeps its own distance');
assert.equal(frequencies[1].writes.at(-1).value,far.cut);
assert.equal(optionalGains[4].writes.at(-1).value,far.gain);
cutRoute.apply({delay:1},1.1);
assert.equal(cutRoute.isExpectedQuiet(),true,'cap may intentionally mute the engine');
console.log('PASS retarded range stationary identity, bounded cap and independent camera gains/LP');
