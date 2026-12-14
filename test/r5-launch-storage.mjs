import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLaunchContext, stageR5LaunchStorage } from '../src/game/launch-data.js';
import { writeReplayStore } from '../src/game/enginesound/replay-source.js';

const V1 = resolveLaunchContext(''), MF = resolveLaunchContext('?physics=mf'), preview = resolveLaunchContext('?physics=r5-test');
assert.deepEqual([V1.store, MF.store, preview.store], ['kirishima_v2:r5-v1', 'kirishima_v2', 'kirishima_v2:r5-test']);
assert.deepEqual([V1.lastSession, MF.lastSession, preview.lastSession], ['rr:last-session:r5-v1', 'rr:last-session', 'rr:last-session:r5-test']);
assert.equal(resolveLaunchContext('?physics=unknown'), MF);

const old = JSON.stringify({settings:{quality:'mid',volume:.45,tc:false},bests:{SUGO:{ghost:'old'}}});
const seed = {[MF.store]:old,[preview.store]:'{"test":"kept"}',[MF.lastSession]:'"old-last"',[preview.lastSession]:'"test-last"'};
const quota = () => Object.assign(new Error('test capacity'), {name:'QuotaExceededError'});
const source = readFileSync(new URL('../src/game/main.js',import.meta.url),'utf8');
const a = source.indexOf('function saveStore('), b = source.indexOf('\nconst store = loadStore();',a);
assert(a >= 0 && b > a, 'production saveStore extraction anchors');
const exactSave = new Function('persistence','writeReplayStore','r5','sessionStorage','localStorage','storeKey','console',
  source.slice(a,b)+'\nreturn saveStore;');

function fixture(reject=()=>false, context=V1) {
  const data={...seed}, attempts=[], warnings=[], log=[];
  const backing={
    getItem:k=>data[k]??null,
    setItem(k,value){
      attempts.push(k);
      if(reject(value)) throw quota();
      data[k]=value;
    }
  };
  const tx=stageR5LaunchStorage(context,()=>backing);
  tx.persistence?.onVolatile(()=>warnings.push('volatile'));
  const save=exactSave(tx.persistence,writeReplayStore,true,tx.storage,backing,context.store,{warn:e=>log.push(e.name)});
  const unchanged=()=>{for(const [key,value] of Object.entries(seed))assert.equal(data[key],value);};
  return {data,attempts,warnings,log,tx,save,unchanged};
}

const abort=fixture();
assert.deepEqual(JSON.parse(abort.tx.storage.getItem(V1.store)),{settings:{quality:'mid',volume:.45}});
abort.tx.storage.setItem(V1.store,'{"staged":true}');
abort.tx.discard();
assert.deepEqual(abort.attempts,[]);
abort.unchanged();

const blocked=fixture(()=>true);
blocked.tx.storage.setItem(V1.store,'{}');
blocked.tx.commit();
assert.equal(blocked.tx.persistence.isVolatile(),true);
assert.equal(blocked.tx.storage.getItem(V1.store),'{}');
assert.equal(blocked.data[V1.store],undefined);
assert.deepEqual(blocked.attempts,[V1.store]);
assert.deepEqual(blocked.warnings,['volatile']);
blocked.unchanged();

const cyclic={}; cyclic.self=cyclic;
const durable=fixture(v=>v.includes('"xs1"'));
durable.tx.storage.setItem(V1.store,'{}');
durable.tx.commit();
assert.doesNotThrow(()=>durable.save(cyclic));
assert.deepEqual(durable.log,['TypeError']);
assert.deepEqual(durable.attempts,[V1.store]);
assert.equal(durable.tx.persistence.isVolatile(),false);
durable.save({bests:{SUGO:{ghost:'new',xs1:{data:'optional'}}}});
assert.deepEqual(durable.attempts,[V1.store,V1.store,V1.store]);
assert.deepEqual(JSON.parse(durable.data[V1.store]),{bests:{SUGO:{ghost:'new'}}});
assert.equal(durable.tx.persistence.isVolatile(),false);
durable.unchanged();

const terminal=fixture(v=>v!=='{}');
terminal.tx.storage.setItem(V1.store,'{}');
terminal.tx.commit();
const full={bests:{SUGO:{ghost:'new',xs1:{data:'optional'},xb1:{data:'optional-boost',savedAt:1}}}};
terminal.save(full);
assert(terminal.attempts.length>2,'native quota fallbacks must precede volatile');
assert(terminal.attempts.every(k=>k===V1.store));
assert.equal(terminal.data[V1.store],'{}');
assert.deepEqual(JSON.parse(terminal.tx.storage.getItem(V1.store)),full);
const before=terminal.attempts.length;
assert.doesNotThrow(()=>terminal.save(cyclic));
assert.equal(terminal.attempts.length,before);
assert.deepEqual(terminal.warnings,['volatile']);
assert.deepEqual(terminal.log,['QuotaExceededError','TypeError']);
terminal.unchanged();

console.log('R5 launch storage: namespaces, abort, native quota retries and volatile fallback OK');
