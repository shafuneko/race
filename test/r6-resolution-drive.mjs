// Independent resolution controls. A completed run establishes the
// balance checks ONLY. Use multiple runs for cross-resolution comparisons.
import assert from 'node:assert/strict';
import {fixture,inputs,measure} from './research/implicit-fixture.mjs';
import {auditGradient} from './research/gradient-balance.mjs';
import {actuatorInterval} from './research/actuator-interval.mjs';

const cfg={speed:8,nx:8,ny:3,dt:.001,T:.8,sw:.4,fixed:false,scheme:'tread',layout:'grid',
  load:'continuous',seconds:.00025,travel:.08,angle:.1,phase:0,split:.4,probes:0,bank:0,
  ...JSON.parse(process.argv[2]??'{}')};
const {speed,nx,ny,dt,T,sw,fixed,scheme,layout,load,seconds,travel,angle,phase,split,probes,bank}=cfg;
const law=cfg.law??(scheme==='chord'?'cascade':'none');
const {p,patches,y:initial,h:seed}=fixture(speed,nx,ny,law,'parabolic',
  {transport:'material',resolution:{scheme,layout,load,seconds,travel,angle,alignExits:cfg.alignExits},ratio:law==='none'?1:.75});
if(bank)p.road.n=[Math.sin(bank),Math.cos(bank),0];
assert.ok(phase>=0&&phase<1);
assert.equal(typeof fixed,'boolean');
if(fixed){
  p.fixedSteering=true;
  // Initial conditions for the stationary steering rig.
  initial[33]=initial[34]=0;
}
if(phase)for(const [j,b] of patches.entries()){
  const d=b.length*phase/nx;
  seed[j].X=seed[j].X.map(x=>x-d<-.5*b.length?x-d+b.length:x-d);
}
// Use integral event times to avoid losing a material subdivision
// boundary to cancellation in (j+1)*dt-j*dt. Retain the floating
// clock as an explicit sensitivity test. Reject nonrepresentable times.
const ticks=cfg.floatClock?1:1e9;
function clock(t){
  if(ticks===1)return t;
  const k=Math.round(t*ticks);
  if(!Number.isSafeInteger(k)||k/ticks!==t)throw Error('benchmark needs integral nanoseconds');
  return k;
}
const frame=clock(dt);
const commands=[{at:0,...inputs(speed,split,false)},{at:clock(sw),...inputs(speed,split,true)}];
const stats={steps:0,rejected:0,segments:0,iterations:0,minWork:0};
let capacityGap=0,peakGap=0;
const refinement={pairs:0,calls:0,subdivided:0,accepted:0,worst:0,smallest:dt};
const requested=Math.round(T/dt);
assert.ok(requested>0&&Math.abs(requested*dt-T)<1e-14);
let y=initial,h=seed,elapsed=0,plastic=0,pressureReturn=0,spinWork=0,peakReaction=0,visits=0,drift=0;
const start=measure(p,y,patches,h);
let prev=start;
for(let j=0;j<requested;j++){
  const a=actuatorInterval(p,y,patches,h,commands,j*frame,(j+1)*frame,
    {shaftProbes:probes,accuracy:cfg.accuracy},ticks);
  stats.segments+=a.segments.length;
  for(const {torque,result} of a.segments){
    if(result.resolution){
      const q=result.resolution;
      refinement.pairs+=q.acceptedPairs;
      refinement.calls+=q.calls;
      refinement.subdivided+=q.splits;
      refinement.accepted=Math.max(refinement.accepted,q.accepted);
      refinement.worst=Math.max(refinement.worst,q.worst);
      refinement.smallest=Math.min(refinement.smallest,q.smallest);
    }
    stats.rejected+=result.rejected;
    for(const o of result.steps){
      prev=auditGradient(stats,p,patches,y,prev,o,torque);
      elapsed+=o.dt;
      y=o.state;h=o.histories;
      if(fixed){
        assert.deepEqual(y.slice(16,18),initial.slice(16,18));
        assert.deepEqual(y.slice(33,35),[0,0]);
        peakReaction=Math.max(peakReaction,...o.steeringImpulse.map(x=>Math.abs(x/o.dt)));
      }
      drift=Math.max(drift,Math.abs(prev.E-start.E+prev.loss-start.loss-prev.work+start.work));
      plastic+=o.terms.plastic;
      for(const [i,t] of o.tire.entries()){
        const gap=patches[i].mu*o.wheels[i].contact.N*o.dt-t.capacityImpulse;
        capacityGap+=gap;
        peakGap=Math.max(peakGap,Math.abs(gap));
        assert.ok(gap>=-1e-9&&(!cfg.alignExits||gap<1e-9));
        pressureReturn+=t.pressureReturn;
        spinWork+=t.spinWork;
        visits+=t.count;
        assert.ok(t.pressureReturn>=-1e-10);
      }
    }
  }
}
assert.ok(Math.abs(elapsed-T)<1e-12&&drift<1e-6);
assert.equal((cfg.accuracy?2*refinement.pairs:stats.segments)+stats.rejected,stats.steps);
console.log(JSON.stringify({cfg,law,requested,stats,refinement,visits,elapsed,plastic,pressureReturn,spinWork,peakReaction,capacityGap,peakGap,
  drift,velocity:y.slice(18,21),steering:y.slice(16,18),engine:y[28],wheels:y.slice(29,33)}));
