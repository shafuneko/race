import assert from 'node:assert/strict';
import { makeLiveCutOutput, remainingShiftCut, engineShiftCut } from '../src/game/enginesound/live-cut.js';
import { engineAudioCut, makeReplayCutOutput } from '../src/game/enginesound/replay-cut.js';
const dt=.001;
const P=()=>({
  log: [], vis: [],
  setValueAtTime(v,t){this.log.push([t,v]);this.vis.push([t,v]);},
  cancelScheduledValues(t){this.log=this.log.filter(row=>row[0]<t);},
  at(t){return [...this.log].sort((a,b)=>a[0]-b[0]).reduce((v,p)=>p[0]<=t?p[1]:v,0);}
});
const C=(whole=.08)=>({spec:{shiftTime:whole},controlEpoch:1, gear:2,shiftTarget:2,shiftTimer:0,limiterCut:false});
const advance=(timer,steps)=>{for(let k=0;k<steps;k++)timer-=dt;return timer;};
for (const [t,n] of [[.05,28],[.08,44],[.16,88],[.18,99]]) {
 assert.ok(Math.abs(remainingShiftCut(t,t,dt)-n*dt)<1e-12,[t,n,remainingShiftCut(t,t,dt)]);
 for(let e=0;e<=n;e++){
  const r=advance(t,e),a=remainingShiftCut(r,t,dt);
  assert.ok(Math.abs(a-Math.max(0,n-e)*dt)<1e-12,[t,n,e,a]);
 }
}
for(const v of [0,1,Infinity,NaN,-1])assert.equal(remainingShiftCut(v,.08,dt),0);
const O=makeLiveCutOutput(), c=C(), p=P();
const observe=(at,on=true,par=p,car=c)=>O.apply(par,car,at,on,dt);
observe(0);
c.shiftTarget=3;c.shiftTimer=advance(c.spec.shiftTime,13);
observe(.015);assert.equal(p.at(.015),1);
assert.equal(p.at(.045999),1);
assert.equal(p.at(.04601),0,'only remaining fixed physical interval, not initial or a held frame');
for(const t of [.02,.04,.1])observe(t);assert.equal(p.at(.14),0,'stall does not retrigger');
c.gear=3;observe(.15);assert.equal(p.at(.15),0);
c.shiftTarget=4;c.shiftTimer=.08;observe(.2);
c.gear=4;observe(.208);assert.equal(p.at(.20799),1);assert.equal(p.at(.208),0,'observed earlier physics engagement trims pending audio');
c.shiftTarget=5;c.shiftTimer=.08;observe(.25);
c.limiterCut=true;observe(.259);assert.equal(p.at(.33),1,'native OFF does not clear active limiter');
c.limiterCut=false;observe(.27);assert.equal(p.at(.285),1);assert.equal(p.at(.30),0,'native OFF restored when limiter clears during eligible pulse');
c.gear=5;observe(.32);
c.shiftTarget=6;c.shiftTimer=.08;observe(.35);
O.stop(.355);assert.equal(p.at(.355),0);
observe(.51);observe(.53);assert.equal(p.at(.51),0,'no pause/resume ghost, despite same pre-ratio condition');
c.gear=6;observe(.58);
c.shiftTarget=7;c.shiftTimer=.08;observe(.6);
const q=P();observe(.605,true,q);assert.equal(p.at(.606),0,'owner change retires old pending automation');
observe(.62,true,q);assert.equal(q.at(.64),0,'new owner must not start old shift');
c.gear=7;observe(.65,true,q);
c.gear=2;c.shiftTarget=3;c.shiftTimer=.08;c.controlEpoch++;observe(.70,true,q);
observe(.72,true,q);assert.equal(q.at(.72),0,'old or new phase first observed across reset is disarmed');
c.gear=3;observe(.75,true,q);
c.shiftTarget=4;c.shiftTimer=.08;observe(.80,false,q);
observe(.82,true,q);assert.equal(q.at(.83),0,'suspended observations are never replayed on resume');
c.gear=4;c.shiftTarget=4;c.shiftTimer=0;observe(.85,true,q);
assert.equal(q.at(.85),0,'complete missed physical episode is not replayed');
c.shiftTarget=5;c.shiftTimer=.08;observe(.9,true,q);
c.gear=5;c.shiftTarget=6;c.shiftTimer=.08;observe(.905,true,q);
assert.equal(q.at(.906),0,'overlap has no catch-up queue or high extension');
O.stop(1);
const rep=makeReplayCutOutput(), tape=new Float32Array([.01,.055]);
assert(rep.apply(q,{time:0,events:tape,loop:0},1));
assert.equal(q.at(1.02),1);assert.equal(q.at(1.06),0);
rep.stop(1.07);assert.equal(q.at(1.08),0);
for(const v of [0,.01,.08]) for(const [a,b]of [[2,2],[3,2],[2,3]]){
 c.shiftTimer=v;c.shiftTarget=b;c.gear=a;c.limiterCut=false;
 assert.equal(+engineShiftCut(c),engineAudioCut(c));
}
console.log('PASS same fixed shift thresholds, fresh-gated bounded live automation, limiter OR, stale/no-audio/Pause, engagement trim, owner/reset, overlap, legacy replay.');
