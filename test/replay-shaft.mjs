import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';
import { writeReplayStore } from '../src/game/enginesound/replay-source.js';
import {
  startReplayShaft, captureReplayShaftEdge, sampleReplayShaft,
  recordedReplayShaft, readReplayShaft, writeReplayShaft, checkReplayShaft, replayShaftAt,
} from '../src/game/enginesound/replay-shaft.js';

const hz = 30, max = 7, key = 'wangan:FR-V10';
const pose = new Float32Array(7 * 8), tele = new Float32Array(7 * 4);
const car = {
  gear: 2, controlEpoch: 10, wheelspeed: 50, rpm: 7000,
  inputShaft() { return this.wheelspeed; },
  gearRatio() { return [0, 10, 8, 6][this.gear] ?? -9; },
};
const rec = startReplayShaft(car);
const snap = () => sampleReplayShaft(rec, car);
const edge = (ms, gear, epoch = car.controlEpoch) => {
  car.gear = gear; car.controlEpoch = epoch;
  captureReplayShaftEdge(rec, ms / 1000, car);
};
snap();
car.wheelspeed = 52; snap();
edge(45, 3);
edge(45, 3, 11); // same-tick reset precedes every subsequent pose sample
edge(50, 2);
car.wheelspeed = 52.5; snap();
car.wheelspeed = 90; edge(79, 2, 12); // same-gear reset cannot pre-ramp
car.wheelspeed = 91; snap();
edge(117, 0); snap();
edge(152, -1); snap();
edge(200, 1); snap(); // this sample is from a segment outside the loop

const data = recordedReplayShaft(rec, key, pose, tele, hz, max);
const stored = { key, data: writeReplayShaft(data) }, read = c => readReplayShaft(c, key, pose, tele, hz, max);
assert.deepEqual(read(stored), data);
assert.deepEqual(data.edges.map(e=>[e.tick,e.first,e.gear,e.reset]), [
  [45,2,3,true], [50,2,2,false], [79,3,2,true], [117,4,0,false], [152,5,-1,false],
]);
assert.equal(data.limit, 6);
assert.equal(checkReplayShaft(data, key, pose, tele), data);
assert.equal(checkReplayShaft(data, 'unrelated', pose, tele), null);
assert.equal(checkReplayShaft({key}, key, pose, tele), null);
assert.equal(read({ ...stored, key: 'wrong-car' }), null);
assert.equal(readReplayShaft(stored, key, pose, tele.subarray(0,24), hz, max), null);
assert.equal(read(undefined), null);
assert.equal(read({ key, data: 'invalid' + stored.data }), null);
assert.equal(read({ key, data: stored.data.slice(0,-4) }), null);
function mutate(fn) {
  const raw=Buffer.from(stored.data,'base64');
  fn(raw);
  return { key, data: raw.toString('base64') };
}
assert.equal(read(mutate(b=>b.writeFloatLE(Infinity,1))),null);
assert.equal(read(mutate(b=>b.writeUInt32LE(8,5))),null);
assert.equal(read(mutate(b=>b.writeUInt8(255,0))),null);
assert.equal(read(mutate(b=>b.writeUInt32LE(45,9+7*4+13))),null,'duplicate edge');
assert.equal(read(mutate(b=>b.writeUInt32LE(1,9+7*4+13+4))),null,'backwards sample association');
assert.equal(read(mutate(b=>b.writeUInt32LE(200,9+7*4+4*13))),null,'excluded loop end');
const frame={};
const at=(t, direct=true)=>{ const p=replayShaftAt(data,t,hz,direct,frame); return p ? [p.gear,p.shaft] : null; };
assert.deepEqual(at(0),[2,400]);
assert.deepEqual(at(.0449999),[2,416]);
assert.deepEqual(at(.045),[3,312]);
assert.deepEqual(at(.0499999),[3,312]);
assert.deepEqual(at(.050),[2,416]);
assert.deepEqual(at(.0789999),[2,420]);
assert.deepEqual(at(.079),[2,720]);
assert.deepEqual(at(.117),[0,0]);
assert.deepEqual(at(.152),[-1,819]);
assert.deepEqual(at(.199999),[-1,819]);
assert.deepEqual(at(.045),[3,312],'seek back does not reuse endpoint position');
assert.deepEqual(at(0),[2,400],'loop starts at actual source zero');
assert.equal(at(.2),null);
assert.equal(at(-1),null);
assert.equal(at(NaN),null);
assert.equal(at(.10,false),null,'TV receiver has no shaft feed');

function controls(car, ext=1) {
  const calls = {};
  const param = key => ({setTargetAtTime(...args) { calls[key] = args; }});
  const noop = { setTargetAtTime() {} };
  const silent = Object.fromEntries(['frequency', 'gain','delayTime','pan'].map(k=>[k,noop]));
  const a = new Proxy({
    ctx:{currentTime:9,state:'running'}, _driveAudio:true, _setDrive(){}, ext,
    whOsc:{frequency:param('mesh')}, whBP:{frequency:param('band')},
    whGain:{gain:param('level')}, eOsc:{frequency:param('engine')},
  }, { get:(o,k)=>k==='sim' ? undefined : (k in o ? o[k] : silent) });
  CarAudio.prototype.update.call(a,car,false);
  return calls;
}
const proxy = {rpm:7000, engineT:190, throttleEff:.8, speed:18, spec:{wheelRadius:.34},wheels:[]};
const legacy=controls(proxy), tv=controls({...proxy,replayShaft:replayShaftAt(data,.050,hz,false,frame)});
assert.deepEqual(tv,legacy);
assert.equal(legacy.level[0],0);
const mk=(t,ext)=>controls({...proxy,replayShaft:replayShaftAt(data,t,hz,true,frame)},ext);
const direct=mk(.050,1), onboard=mk(.050,.25);
assert.deepEqual(direct.mesh,[416/Math.PI/2*19,9,.03]);
assert.deepEqual(direct.band,direct.mesh);
assert.deepEqual(direct.engine,legacy.engine);
assert.ok(direct.level[0]>.006 && onboard.level[0]===direct.level[0]*1.6);
assert.equal(mk(.117,1).level[0],0,'neutral stays quiet');
assert.equal(mk(.152,1).level[0],0,'reverse stays quiet');
assert.equal(controls({...proxy,speed:3,replayShaft:{gear:1,shaft:416}}).level[0],0);
assert.deepEqual(controls(proxy),legacy,'reused replay object cannot alter legacy route');

const older={time:40,ghost:'old g',xr:'old x',xb1:{data:'boost'},xs1:stored};
const latest={time:39,ghost:'new g',xr:'new x',xc1:{data:'cuts'},xl1:{data:'load'},xs1:stored};
const store={bests:{older,latest},settings:{volume:.8}};
let saved, attempts=0;
const fake={setItem(k,s) { attempts++; if (attempts===1) throw new DOMException('full','QuotaExceededError'); saved=s; }};
writeReplayStore(fake,'race',store,latest);
assert.equal(attempts,2);
assert.deepEqual(JSON.parse(saved),store);
assert.equal(older.xs1,undefined);
assert.equal(latest.xs1,undefined);
assert.equal(older.xb1.data,'boost');
assert.equal(latest.xc1.data,'cuts');
assert.equal(latest.xl1.data,'load');
latest.xs1=stored;
let failures=0;
assert.throws(()=>writeReplayStore({setItem(){failures++;throw new DOMException('full','QuotaExceededError');}},'race',store,latest),{name:'QuotaExceededError'});
assert.ok(failures<=4);
assert.deepEqual(latest.xs1,stored,'mandatory overflow cannot delete in-memory data');
assert.ok(JSON.parse(saved).bests.latest.xc1);
assert.throws(()=>writeReplayStore({setItem(){throw new DOMException('blocked','SecurityError');}},'race',store,latest),{name:'SecurityError'});
console.log('PASS exact fixed gear/reset boundaries, aligned measured shaft, seek/loop and legacy/TV silence, stock gain and rollback-safe optional storage');
