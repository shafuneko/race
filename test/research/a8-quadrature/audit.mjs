// Verify preserved bytes and independently reduce saved intervals. A relative
// difference here is a sensitivity diagnostic, NOT a comparison to truth.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {contract,recording,sha} from './contract.mjs';
import {compare,validate} from './compare.mjs';

export function load(stem){
  return decodeCandidate(readFileSync(stem+'.receipt.json'),readFileSync(stem+'.json.gz'));
}

export function decodeCandidate(receiptBytes,compressed){
  const receipt=JSON.parse(receiptBytes);
  const bytes=gunzipSync(compressed);
  assert.equal(sha(bytes),receipt.rawSha256,'candidate SHA-256');
  const log=JSON.parse(bytes);
  assert.match(receipt.code.sha,/^[a-f0-9]{40}$/);
  assert.match(receipt.code.tree,/^[a-f0-9]{40}$/);
  assert.equal(receipt.inputSha256,log.meta.inputSha256);
  assert.equal(receipt.frames,log.frames.length);
  assert.deepEqual(receipt.totals,log.totals);
  assert.deepEqual(receipt.settings,log.settings);
  assert.equal(sha(JSON.stringify(log.settings)),log.settingsSha256,'settings digest');
  assert.equal(receipt.settingsSha256,log.settingsSha256);
  validate(log);
  return {log,receipt};
}

export function baseline(log,data,control){
  const b=data.results.find(r=>r.original);
  assert.equal(data.hash,log.meta.inputSha256);
  assert.equal(data.mode,'aligned');
  assert.equal(data.speed,log.meta.speed);
  assert.equal(data.steps,log.frames.length);
  assert.equal(b.plastic,log.totals.P);
  assert.equal(b.visits,log.totals.segments);
  assert.deepEqual(b.impulse,log.totals.I);
  for(let i=0;i<4;i++)assert.deepEqual(b.series[i],log.frames.map(f=>f.wheels[i].I));
  // Last entry is a known 12x8 diagnostic control, not a solution.
  const c=data.results.at(-1);
  assert.ok(c.layout==='grid'&&c.nx===12&&c.ny===8&&c.offset==='nominal');
  assert.equal(c.plastic,control.totals.P);
  assert.deepEqual(c.impulse,control.totals.I);
  const {trace,force}=compare(log,control,false);
  const checks={yawL1:trace.absolute-b.momentError,forceL1:force.absolute-b.forceError,
    forceScale:force.denominator-b.forceScale};
  assert.ok(Object.values(checks).every(d=>Math.abs(d)<1e-9),'base impulse cross-check');
  return {P:b.plastic,I:b.impulse,segments:b.visits,matchedYawIntervals:4*data.steps,checks};
}

export function ledger({frames,totals,settings},rec){
  const E=[0,0,0,0],out={segments:0,exits:0,work:0,P:0,capacity:0,gap:0,
    maxGap:0,maxExcess:0,maxBalance:0,maxWrench:0,minPlastic:Infinity};
  for(const [k,f] of frames.entries()){
    const r=rec[k];
    assert.equal(f.t,r.t);assert.equal(f.dt,r.dt);
    for(const [i,w] of f.wheels.entries()){
      assert.ok(Object.values(w).every(x=>Number.isFinite(x)||x===w.J),'non-finite ledger');
      assert.equal(w.E0,E[i],'storage discontinuity');
      E[i]=w.E1;
      assert.ok(Number.isSafeInteger(w.segments)&&w.segments>0&&Number.isSafeInteger(w.exits)&&w.exits>=0);
      assert.ok(Math.abs(w.E1-w.E0+w.P-w.work)<1e-9);
      assert.ok(Math.abs(w.capacity+w.gap-contract.material.mu*r.wheels[i].N*r.dt)<1e-9);
      assert.ok(w.gap>=-1e-9&&(!settings.alignExits||w.gap<1e-9)&&w.excess<1e-8);
      assert.ok(Math.abs(w.balance)<1e-9&&Math.abs(w.wrench)<1e-9);
      for(const key of ['segments','exits','work','P','capacity','gap'])out[key]+=w[key];
      out.maxGap=Math.max(out.maxGap,Math.abs(w.gap));
      out.maxExcess=Math.max(out.maxExcess,w.excess);
      out.maxBalance=Math.max(out.maxBalance,Math.abs(w.balance));
      out.maxWrench=Math.max(out.maxWrench,Math.abs(w.wrench));
      out.minPlastic=Math.min(out.minPlastic,w.P);
    }
  }
  for(const k of ['P','segments','exits'])assert.equal(out[k],totals[k]);
  out.E=E.reduce((a,b)=>a+b);
  out.closure=out.E+out.P-out.work;
  assert.ok(Math.abs(out.closure)<1e-8,'global brush ledger');
  return out;
}

export function audit(directory,target,baselineFile,speed,jobs){
  const source=recording(directory,speed),runs={},differences=[];
  const read=id=>load(join(target,'F'+speed+'-'+id));
  for(const v of Object.values(jobs).flat()){
    const {log,receipt}=read(v.id);
    assert.deepEqual(log.meta,source.meta);
    const {pointsSha256,...settings}=log.settings;
    assert.match(pointsSha256,/^[a-f0-9]{64}$/);
    assert.deepEqual(settings,v);
    runs[v.id]={code:receipt.code,rawSha256:receipt.rawSha256,
      settingsSha256:log.settingsSha256,settings:log.settings,totals:log.totals,ledger:ledger(log,source.rec)};
  }
  const original=baseline(read('grid-16x6').log,JSON.parse(readFileSync(baselineFile)),read('grid-12x8').log);
  function pair(axis,left,right){
    const a=read(left).log,b=read(right).log;
    if(axis==='common clock')for(const [k,f] of a.frames.entries()){
      assert.deepEqual(f.wheels.map(w=>w.segments),b.frames[k].wheels.map(w=>w.segments));
    }
    differences.push({axis,left,right,...compare(a,b,false)});
  }
  for(const id of Object.keys(runs)){
    const m=id.match(/^(.*)-(phase|local|half|union)$/);
    if(m)pair(m[2],id,m[1]);
  }
  // Compare both shape controls at the same total budget, not just the
  // one that happened to come last. None is an independent reference.
  const primary=Object.values(runs).map(r=>r.settings).filter(v=>
    !v.phase&&v.alignExits&&!v.peer&&v.seconds===.000125);
  for(const l of primary)for(const r of primary){
    if(l.points!==r.points||r.layout!=='grid')continue;
    if(l.layout==='grid'&&l.nx>=r.nx)continue;
    pair('same points',l.id,r.id);
  }
  for(const n of ['16x6','16x12']){
    pair('common clock','transverse-'+n+'-union','grid-'+n+'-union');
    pair('own clocks','transverse-'+n,'grid-'+n);
  }
  for(const rule of ['grid','transverse','stretch']){
    pair('width',rule+'-16x6',rule+'-16x12');
    pair('length',rule+'-12x8',rule+'-24x8');
    pair('length',rule+'-16x12',rule+'-32x12');
  }
  pair('length','grid-16x6','grid-32x6');
  pair('width','grid-12x8','grid-12x16');
  source.check();
  return {status:'provisional differences only; no independent reference',meta:source.meta,original,runs,differences};
}
