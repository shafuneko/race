import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { courseKeys } from '../src/game/course-keys.js';

const src = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
function fragment(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i + 1);
  assert.ok(i >= 0 && j > i, from);
  return src.slice(i, j);
}
// Mount the actual garage, PB loader and replay entry, using an in-memory save.
const exercise = new Function('courseKeys', `
  const noop=()=>{}, settings={car:'TOY_86', engine:'F', drive:'RWD', motor:'I6_NA'}, CARS={TOY_86:{},NIS_S15:{}};
  const {curCode,setupCode}=courseKeys({id:'sugo'}, settings);
  const world={timing:{lastLap:null,sectorS:[1,2]}}, car={spec:{carId:'TOY_86',gears:[]},setSpec(v){this.spec=v}};
  let raceMode=null, bestGhost=null, medalSet=null, paused=false;
  const history=[], CITY=true, track={};
  const store={bests:{},setups:{}};
  const buildSpec=(a,b,c,d,e)=>({carId:e,gears:[]});
  const setTractionMode=noop, tyreStart=noop, buildViews=noop, buildLineMesh=noop, respawnHome=noop, resetRun=noop;
  const hud={message:noop}, ui={close:noop,refresh:noop}, ghostView={root:{}}, skids={clear:noop}, audio={resetCoastSource:noop}, effects={reset:noop};
  const document={body:{classList:{add:noop,remove:noop}}};
  const checkReplayCuts=noop,checkReplayLoad=noop,checkReplayShaft=noop,readReplayCuts=noop,readReplayLoad=noop,readReplayShaft=noop;
  ${fragment('const b64 =','function loadStore()')}
  ${fragment('function bestSplits()', 'store.setups = store.setups || {};')}
  ${fragment('function applyLayout()','// ---------- ghost recording')}
  ${fragment('const GHOST_HZ =','function recordReplaySample()')}
  ${fragment('function startReplay(kind)','function stopReplay()')}
  const g=new Float32Array(16), x=new Float32Array(8), pb={time:42,sectors:[14,28,42],trace:b64.enc(new Float32Array(4)),ghost:b64.enc(g),xr:b64.enc(x)};
  store.bests[curCode()]=pb;
  const lap={time:44.6, sectors:[15,30,44.6]}, tape={g,x,time:44.6};
  const out={};
  applyLayout();world.timing.lastLap=lap;lastReplay=tape;
  applyLayout();startReplay('last');out.same=replay?.time;replay=null;
  settings.car='NIS_S15';applyLayout();startReplay('last');
  out.changed={car:car.spec.carId,replay:replay?.time??null,lap:world.timing.lastLap?.time??null,best:world.timing.best?.time??null};
  replay=null;
  settings.car='TOY_86';applyLayout();startReplay('best');
  out.back={sameRecord:store.bests[curCode()]===pb,best:world.timing.best?.time,replay:replay?.time,kind:replay?.kind};
  return out;
`);
const result=exercise(courseKeys);
assert.equal(result.same,44.6,'ordinary reset of the same garage identity preserves its last replay');
assert.deepEqual(result.changed,{car:'NIS_S15',replay:null,lap:null,best:null});
assert.deepEqual(result.back,{sameRecord:true,best:42,replay:42,kind:'best'});
console.log('Garage change clears only the old car’s in-memory lap/replay; valid saved PB and replay survive');
