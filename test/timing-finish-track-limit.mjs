import assert from 'node:assert/strict';
import { Timing } from '../src/sim/timing.js';
import { World } from '../src/sim/world.js';

function tryFinish({ sprint, count, strict = true, recover = false }) {
  const t = new Timing({length:180, layout:{startS:10, sectors:[50,90]}, sprint:sprint ? {finishS:150} : null});
  t.strict = strict;
  const out=[];
  const oldBest={time:100,trace:new Float32Array(182).fill(1)};
  t.best=oldBest;
  let stamp=0;
  const go=(s,off=false)=>t.update(++stamp*0.001, (10+s+180)%180, off, out);
  go(-0.03); go(0.03); go(25); go(40.02);
  if(recover){
    // Call the same World method as the recover key. Geometry/settling aren't
    // under test here; hold the position at the first crossed sector.
    const track={hw:[6],project:()=>({i:0,s:50.02,d:8}),poseAt:()=>({i:0,x:0,y:0,z:0,yaw:0})};
    const car={pos:{x:0,z:0},wheels:[{hint:{}}],input:{throttle:0.7},reset(){},step(){}};
    World.prototype.recover.call({car,track,timing:t});
    assert.equal(t.invalid,true);
    assert.equal(t.sectorTimes.length,1);
    assert.equal(car.input.throttle,0.7);
  }
  go(60);go(80.02);go(100);go(130);
  const finish=sprint ? 140 : 180;
  if(!sprint){go(155);go(172);}
  for(let i=count-1;i>0;i--) go(finish-i*0.03,true);
  go(finish+0.01,true);
  const events=out.filter(x=>x.type==='lap'||x.type==='best'||x.type==='invalid');
  const lap=events.find(x=>x.type==='lap')?.lap;
  assert.ok(lap);
  assert.equal(lap.sectors.length,3);
  assert.equal(lap.prevBest,oldBest);
  const shouldBeInvalid=(strict&&count>40)||recover;
  assert.equal(lap.invalid,shouldBeInvalid,JSON.stringify({sprint,count,strict,recover}));
  assert.equal(events.some(x=>x.type==='best'),!shouldBeInvalid);
  assert.equal(t.best===oldBest,shouldBeInvalid);
  if(strict&&count>40&&!recover) assert.equal(events[0].type,'invalid');
  if(!sprint){
    assert.equal(t.lapActive,true);
    assert.equal(t.invalid,false); // tolerance restarts for the following lap
    assert.equal(t.offTime,strict?1:0);
    assert.equal(t.sectorTimes.length,0);
  }
}
for(const sprint of [false,true]) {
  tryFinish({sprint,count:40});
  tryFinish({sprint,count:41});
  tryFinish({sprint,count:42});
  tryFinish({sprint,count:41,strict:false});
  tryFinish({sprint,count:2,recover:true});
}
// The full restart path uses Timing.reset; it must leave the prior best intact.
const t = new Timing({length:180,layout:{startS:10,sectors:[50,90]}});
t.best={time:100};
t.update(0,9,false,[]);
t.update(1,11,false,[]);
t.update(2,51,false,[]);
assert.equal(t.sectorTimes.length,1);
t.reset();
assert.equal(t.lapActive,false);
assert.equal(t.prevRel,null);
assert.equal(t.sectorTimes.length,0);
assert.equal(t.best.time,100);
console.log('Finish tick counts for track limits in circuits and sprints (10 cases)');
