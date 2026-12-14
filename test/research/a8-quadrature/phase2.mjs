// Formal adapter and replay-free comparison. Candidate code and the
// independent reference solver are never invoked to advance their histories.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {sha} from './contract.mjs';
import {jobs,initial} from './rules.mjs';
import {decodeCandidate,ledger} from './audit.mjs';
import {id,grid,near,checksums,loadHandoff,anchor,auxiliary,rearWitness,targeted} from './phase2-reference.mjs';
import {score,wheelComparison,scalars,wheelScalars,rankings,standard} from './phase2-analysis.mjs';

const origin={
  initial:['84bb6055004e2b9373558d5970b4f4432e391e3a','39f6588a6b0d2e430ec64f154a98422ac67acbae','40cfd7cf4f3ef96900ce380ead3c1558362c3ab6'],
  phase:['d472f1a855fffa65da53169da9ed023b4e0e7414','1c1675a12415acde3ded8325318ef8bbbc3b3ffa','ac1e6eafe743d4508a846e4ce32a6f4df1ae52ba'],
  axes:['e83b28297dac38d570331c538f7e75fef5bc7b4c','e3a2dc0a31dcb2a14314a4fe3b1b7c0e2c68445a','b7cabfe9e8b76ad2914d1380957aeb4a424fc8a6'],
};
const add=x=>x.reduce((s,v)=>s+v,0);
export function validateCandidate(stage1,h,settings){
  const path='replays/'+h.n+'-'+settings.id;
  const {receipt,log}=decodeCandidate(stage1.read(path+'.receipt.json'),stage1.read(path+'.json.gz'));
  assert.equal(receipt.name,h.n+'-'+settings.id);
  assert.deepEqual(log.meta,h.tape.meta,'candidate contract, speed or SHA');
  const {pointsSha256,...stored}=log.settings;
  assert.deepEqual(stored,settings,'candidate settings');
  const seeds=initial(log.meta.speed,settings).h;
  assert.equal(seeds.length,4);
  for(const {X,Y} of seeds)assert.equal(sha(JSON.stringify([X,Y])),pointsSha256,'candidate original points');
  const [sha1,tree,published]=origin[settings.id==='stretch-16x6-phase'?'phase':
    ['grid-32x6','grid-12x16'].includes(settings.id)?'axes':'initial'];
  assert.deepEqual(receipt.code,{sha:sha1,tree,node:'v24.24.0',platform:'linux',arch:'x64'},'candidate execution SHA/tree');
  return {receipt,log,published,ledger:ledger(log,h.tape.rec),
    pressureReturn:add(log.frames.map(f=>add(f.wheels.map(w=>w.pressureReturn))))};
}
function transferWitness(v,c,a){
  assert.equal(c.rawSha256,a.rawSha256);
  assert.equal(c.settingsSha256,a.settingsSha256);
  assert.equal(c.totals.P,a.controlP);
  assert.deepEqual(c.totals.I,a.controlI);
  for(const [k,t] of [['plastic','plasticFraction'],['yaw','yawFraction'],['trace','traceFraction']])near(v[k].relative,a[t],'transfer aggregate');
  v.perWheel.forEach((w,i)=>{
    const e=a.perWheel[i];assert.equal(e.wheel,i);
    near(w.I.delta,e.dI,'transfer I');
    near(w.trace.absolute,e.trace,'transfer trace');
    near(w.trace.denominator,e.denominator,'transfer denominator');
    near(w.trace.peakAverageMoment.absolute,e.peakDeltaM,'transfer peak moment');
  });
  assert.equal(v.J,a.tangentialImpulseDifference);
}
function write(p,v,gzip=false){
  const b=JSON.stringify(v,null,gzip?0:2)+'\n';
  writeFileSync(p,gzip?gzipSync(b):b,{flag:'wx'});
}
export function phase2(args,code){
  assert.ok(args.length===4||args.length===6,'phase2 <handoff> <frozen-02> <aux-01> <new-out> [cap-wheels-dir RUN-sha256]');
  const [input,candidate,aux,out,...extra]=args;
  const H=loadHandoff(input),alt=auxiliary(aux,H),archive=checksums(candidate,id.frozenSums);
  const map=archive.json('provenance/source-map.json');
  for(const [local,tree,official] of Object.values(origin)){
    const m=map.commits.filter(x=>x.local===local);
    assert.deepEqual(m.map(x=>[x.tree,x.official]),[[tree,official]],'incorrect frozen execution alias');
  }
  const work=jobs(),all=Object.values(work).flat();
  assert.equal(all.length,41);assert.deepEqual(H.a.json('checks/jobs.json'),work,'pinned experimental matrix');
  const selected=extra.length?targeted(...extra,H):[];
  const wit=rearWitness(H),data={};
  const header={code,runs:0,wheelIntervals:0,scope:'formal fixed-input P/I; no all-wheel anchor capacity claim',
    receipts:{handoff:H.a.digest,stage1:archive.digest,auxiliary:id.auxSums},J:null,sourceCode:id,
    targeted:selected.map(({name,wheel,provenance})=>({name,wheel,provenance}))};
  mkdirSync(out);mkdirSync(join(out,'intervals'));
  for(const n of ['F8','F25']){
    const h=H.h[n],a=anchor(H,n),refs={anchor:a,space:alt(h,grid.space),time:alt(h,grid.time)};
    if(n==='F25'){
      assert.equal(wit.sha256,refs.time.wheels[2].sha256);
      const k=wheelComparison(wit.rows,a.frames.map(f=>f.wheels[2]),a.frames,2);
      const x=H.m.history.F25.rearXTimeControl;
      for(const [actual,want] of [[k.I.delta,x.dI],[k.plastic.delta,x.dP],[k.trace.absolute,x.absTrace],
        [k.I.relative,x.relativeNet],[k.trace.relative,x.relativeTrace]])near(actual,want,'mandatory F25 rear+x time witness');
      header.rearTime={...k,scope:'F25 rear+x only'};
    }
    const shift={space:score(refs.space,a),time:score(refs.time,a)};
    const tightLow=alt(h,grid.tightLowCap),low=alt(h,grid.lowCap);
    const picked=selected.filter(x=>x.name===n);
    const targetChanges=picked.map(({wheel,x,provenance})=>({wheel,provenance,capacity:x.capacity,
      metric:wheelComparison(x.rows,a.frames.map(f=>f.wheels[wheel]),a.frames,wheel)}));
    const d={pair:h.pair,nominalReference:Object.fromEntries(Object.entries(refs).map(([k,{frames,...r}])=>[k,r])),
      shift,shiftNorms:{space:scalars(shift.space),time:scalars(shift.time)},
      coarseCapDiagnostic:{comparison:score(tightLow,low),lo:low.source,hi:tightLow.source,
        scope:'64x24 only, not anchor error or an uncertainty bound'},
      targeted:targetChanges,targetedShiftNorms:Object.assign({},...targetChanges.map(z=>wheelScalars(z.metric))),
      frames:h.tape.rec.length,candidates:{},diagnostics:{}};
    data[n]=d;
    const logs=new Map();
    for(const setting of all){
      const {receipt,log,published,ledger,pressureReturn}=validateCandidate(archive,h,setting);
      logs.set(setting.id,log);
      const metrics=Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,score(log,v)]));
      const v={receipt,published,ledger,pressureReturn,standard:standard(setting),metrics,
        norms:Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,scalars(v)])),targetedNorms:{}};
      if(setting.id==='grid-16x6')transferWitness(metrics.anchor,receipt,H.m.history[n].grid16x6Check);
      v.targetedNorms=Object.assign({},...picked.map(({wheel,x})=>wheelScalars(
        wheelComparison(log.frames.map(f=>f.wheels[wheel]),x.rows,log.frames,wheel))));
      d.candidates[setting.id]=v;
      header.runs++;header.wheelIntervals+=4*log.frames.length;
      write(join(out,'intervals',n+'-'+setting.id+'.json.gz'),
        {settings:receipt.settings,receipt,anchor:a.source,comparison:score(log,a,true)},true);
    }
    for(const setting of all.filter(s=>!standard(s))){
      const b=setting.id.replace(/-(phase|half|local|union)$/,'');
      d.diagnostics[setting.id]={control:b,comparison:score(logs.get(setting.id),logs.get(b))};
    }
    for(const w of ['16x6','16x12']){
      const l='transverse-'+w,r='grid-'+w;
      const a=logs.get(l+'-union'),b=logs.get(r+'-union');
      a.frames.forEach((f,k)=>assert.deepEqual(f.wheels.map(x=>x.segments),b.frames[k].wheels.map(x=>x.segments),'shared union clock'));
      d.diagnostics['union-clock-'+w]={own:score(logs.get(l),logs.get(r)),common:score(a,b)};
    }
    h.tape.check();
    write(join(out,n+'-anchor-typed.json.gz'),a,true);
  }
  assert.equal(header.runs,82);assert.equal(header.wheelIntervals,264040);
  const ranking=rankings(data,all);
  write(join(out,'ranking.json'),ranking);
  write(join(out,'summary.json'),{header,bySpeed:data});
  return {...header,awaitingFullValidation:ranking.awaitingFullValidation,observedReversals:ranking.reversals.length};
}
