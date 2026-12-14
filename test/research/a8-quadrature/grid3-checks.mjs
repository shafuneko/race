import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {solveGrid} from './grid3-resume.mjs';
import {sha} from './contract.mjs';
import {replay} from './replay.mjs';
import {packet,fixedGridInput,verifyExchange,reportProtocolHash,settings,transmission} from './grid3-protocol.mjs';
import {difference,linear,metrics} from './grid3-analysis.mjs';
import {exactSerialized,ledger} from './grid3-run.mjs';

export function grid3Check(dir){
  const pack=packet(dir), negatives=[], checks=[];
  const reject=(label,fn,why)=>{assert.throws(fn,why,label);negatives.push(label);};
  const a=fixedGridInput(pack,'F8'), c=fixedGridInput(pack,'F25');
  let readHoldout=false;
  reject('F16 is never opened before a validated seal',()=>fixedGridInput({...pack,read:p=>{
    if(p.endsWith('/F16.json'))readHoldout=true;
    return pack.read(p);
  }},'F16'),/sealed/);
  assert.equal(readHoldout,false);
  const round={I:-0,J:[-0,.125,-.5],t:.0003,dt:.0001};
  const encoded=JSON.parse(JSON.stringify(round));
  exactSerialized(encoded,round,'legitimate serialized signed zero');
  reject('serialized work does not accept nonzero reaction sign reversal',()=>{
    exactSerialized({...encoded,J:[0,-.125,-.5]},round,'changed serialized impulse');
  },/changed serialized impulse/);
  checks.push('JSON rounds signed zero only; exact nonzero work and reaction signs');
  const checked=ledger(replay({...a,rec:a.rec.slice(0,8)},[settings['grid-16x6']])[0],{...a,rec:a.rec.slice(0,8)});
  assert.equal(checked.wheelIntervals,32);checks.push('exact source prefix, three independent work reductions');
  const zero=()=>Array(17).fill(0);
  function signTrial(u,O){
    const g={fwd:[1,0,0],lat:[0,0,1],axle:[0,0,1],R:.3,d0:.1,d1:.1,N0:3000,N1:3000,
      J:[zero(),zero(),zero()],angularJ:[zero(),zero(),zero()]};
    g.angularJ[1][0]=-1;
    const mid=zero();mid[0]=O;
    const rec=[{t:0,dt:.001,mid,wheels:Array.from({length:4},()=>({N:3000,g,u}))}];
    const raw=replay({...a,rec},[settings['grid-16x6']])[0];ledger(raw,{...a,rec});
    return raw.frames[0].wheels[0];
  }
  for(const axis of [0,1]){
    const q=[0,0];q[axis]=.03;
    const plus=signTrial(q,0),minus=signTrial(q.map(x=>-x),0),j=axis===0?0:2;
    assert.ok(plus.J[j]<0&&minus.J[j]>0,'road reaction opposes known imposed positive/negative slip');
    assert.ok(Math.abs(plus.J[j]+minus.J[j])<1e-12&&plus.work>0&&minus.work>0);
    assert.ok(Math.abs(plus.I)<1e-12&&Math.abs(minus.I)<1e-12&&Math.abs(plus.J[1])<1e-12);
  }
  const yaw=signTrial([0,0],10);
  assert.ok(yaw.I<0&&yaw.work>0&&Math.hypot(...yaw.J)<1e-12,'wheel yaw opposes known positive rotation');
  checks.push('independent signed +/- longitudinal and lateral force fixture','signed pure yaw couple fixture');

  // Build a small elapsed/clock fixture, not the withheld tape and not
  // reference output. It just exercises the structural failure branches.
  const raw=replay({...a,rec:a.rec.slice(0,45)},[settings['grid-16x6']])[0], tape={...a,rec:a.rec.slice(0,45)};
  const expected={role:'candidate',setting:'grid-16x6',sha:'a'.repeat(40),tree:'b'.repeat(40)};
  const x={schema:transmission.schema,name:'F8',...expected,baseSha:tape.meta.contract.base.sha,
    inputSha256:tape.meta.inputSha256,wheelOrder:transmission.wheelOrder,
    rows:raw.frames.map(({t,dt,wheels})=>({t,dt,wheels:wheels.map(({P,I,J},w)=>({P,I,J,id:transmission.wheelOrder[w]}))}))};
  const modify=(title,fn,re)=>{const q=structuredClone(x);fn(q);reject(title,()=>verifyExchange(q,tape,expected),re);};
  verifyExchange(x,tape,expected);
  modify('input SHA mismatch',q=>q.inputSha256='0'.repeat(64),/Expected values/);
  modify('old r5 data cannot pass new exchange',q=>q.schema='r5-a8-fixed-1',/format/);
  modify('wrong execution commit',q=>q.sha='0'.repeat(40),/identity/);
  modify('wrong application role',q=>q.role='reference',/identity/);
  modify('wrong wheel order metadata',q=>q.wheelOrder.reverse(),/wheel ordering/);
  modify('duplicate wheel labels',q=>q.rows[1].wheels[1].id=q.rows[1].wheels[0].id,/wheel identity/);
  modify('missing or extra interval',q=>q.rows.pop(),/interval/);
  modify('missing wheel',q=>q.rows[0].wheels.pop(),/wheel/);
  modify('t shifted',q=>q.rows[1].t+=1e-6,/stored t/);
  modify('dt altered',q=>q.rows[1].dt*=.5,/stored dt/);
  modify('reference-like missing J',q=>delete q.rows[1].wheels[0].J,/unrecognized/);
  modify('zero-filled J fixture',q=>{for(const row of q.rows)row.wheels[1].J=[0,0,0];},/zero-filled/);
  modify('normal force misreported as tangent J',q=>q.rows[1].wheels[0].J=[0,1,0],/tangential/);
  modify('force mistakenly reported as impulse',q=>{
    const v=q.rows.findIndex(f=>Math.hypot(...f.wheels[1].J)>1e-5);assert.ok(v>=0);
    q.rows[v].wheels[1].J=q.rows[v].wheels[1].J.map(x=>x/q.rows[v].dt);
  },/impulse, not force/);
  const same=difference(x,x);
  assert.ok(Object.values(same.aggregate).every(q=>q===0));
  const mult=linear([[1,x],[-1,x],[-1,x],[1,x]]);
  assert.ok(Object.values(metrics(mult).aggregate).every(q=>q===0));
  const checkpoint=mkdtempSync(join(tmpdir(),'a8-grid3-test-')),setting=settings['grid-16x6'];
  const code={sha:'a'.repeat(40),tree:'b'.repeat(40),node:process.version};
  solveGrid(tape,setting,code,{checkpoint,every:8,stop:19});
  const restarted=solveGrid(tape,setting,code,{checkpoint,every:8});
  assert.equal(restarted.kept[0].at,19);assert.equal(restarted.kept[0].resumed,true);
  assert.deepEqual(restarted.log,raw,'independent start, serialized resume, and existing solver outputs identical');
  reject('checkpoint from different tree',()=>solveGrid(tape,setting,{...code,tree:'c'.repeat(40)},{checkpoint}),/exact input/);
  checks.push('strict common exchange, no production J estimate','same-history and mixed-difference zero',
    'checkpoint resume bit-exact with existing replay and starting positions');
  return {inputs:{F8:a.audit,F25:c.audit},protocol:reportProtocolHash(),examples:checks,negatives,
    F16:'sealed; no read or parsing of F16'};
}
