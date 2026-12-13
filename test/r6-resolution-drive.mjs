// Independent resolution controls. A completed run establishes the
// balance checks ONLY. Use multiple runs for cross-resolution comparisons.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {patchRows} from './research/moving-history-patch.mjs';
import {uprightGeometry} from './research/moving-17-upright.mjs';
import {dot} from './research/suspension-jacobian.mjs';
import {fixture,inputs,measure} from './research/implicit-fixture.mjs';
import {auditGradient} from './research/gradient-balance.mjs';
import {actuatorInterval} from './research/actuator-interval.mjs';

// Fixed rig for the resolution study. Keep the old positional JSON
// invocation for the free-joint stress and historical comparisons.
const study=process.argv[2]==='fixed';
const cfg={speed:8,nx:8,ny:3,dt:.001,T:.8,sw:.4,fixed:false,scheme:'tread',layout:'grid',
  load:'continuous',seconds:.00025,travel:.08,angle:.1,phase:0,split:.4,probes:0,bank:0,
  massFactor:1,offset:'nominal',
  ...(study?{nx:16,ny:6,fixed:true,seconds:.000125,alignExits:true}:{}),
  ...JSON.parse(process.argv[study?3:2]??'{}')};
if(study)assert.equal(cfg.fixed,true);
const record=process.argv[study?4:3],rec=[];
const {speed,nx,ny,dt,T,sw,fixed,scheme,layout,load,seconds,travel,angle,phase,split,probes,bank}=cfg;
const law=cfg.law??(scheme==='chord'?'cascade':'none');
if(record)assert.ok(fixed&&!phase&&scheme==='tread'&&load==='continuous'&&law==='none',
  'recording requires the fixed tread replay fixture');
const {p,patches,y:initial,h:seed}=fixture(speed,nx,ny,law,'parabolic',
  {transport:'material',resolution:{scheme,layout,load,seconds,travel,angle,alignExits:cfg.alignExits},
    carcassOptions:{offset:cfg.offset},ratio:law==='none'?1:.75});
assert.ok(Number.isFinite(cfg.massFactor)&&cfg.massFactor>0);
p.mass*=cfg.massFactor;
p.inertia=p.inertia.map(x=>x*cfg.massFactor);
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
let previous=record?uprightGeometry(p,y).wheels:null;
const wheels=patches.map(()=>({min:Infinity,max:-Infinity,stopped:0,reverse:0,impulse:0,absolute:0,peakOffset:0}));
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
      if(record){
        const end=uprightGeometry(p,o.state).wheels;
        rec.push({t:elapsed,dt:o.dt,mid:o.mid,wheels:o.wheels.map((w,i)=>({
          g:{...patchRows(patches[i],w,p.road.n),N0:previous[i].contact.N,N1:end[i].contact.N},
          N:w.contact.N,u:o.tire[i].history.u}))});
        previous=end;
      }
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
        const r=wheels[i],spin=y[29+i],mz=dot(p.road.n,t.moment);
        r.min=Math.min(r.min,spin);r.max=Math.max(r.max,spin);
        if(Math.abs(spin)<1e-9)r.stopped+=o.dt;
        if(spin*Math.sign(speed)<-1e-9)r.reverse+=o.dt;
        r.impulse+=mz*o.dt;r.absolute+=Math.abs(mz)*o.dt;
        r.peakOffset=Math.max(r.peakOffset,Math.hypot(...t.history.q));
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
if(record)writeFileSync(record,JSON.stringify({opts:cfg,law,rec,plastic}));
console.log(JSON.stringify({cfg,law,requested,stats,refinement,visits,elapsed,plastic,pressureReturn,spinWork,peakReaction,capacityGap,peakGap,
  drift,velocity:y.slice(18,21),steering:y.slice(16,18),engine:y[28],wheels:y.slice(29,33),wheelHistory:wheels}));
