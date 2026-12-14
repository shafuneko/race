import assert from 'node:assert/strict';
import {contract,sha} from './contract.mjs';
import {loadHandoff,referenceControl,validateManifest,decodeWheel,physicalPair,grid,anchor,bundle,rearWitness} from './phase2-reference.mjs';
import {decision,score,scalars} from './phase2-analysis.mjs';
import {validate as legacyValidate} from './compare.mjs';

export function phase2Checks(dir){
  const H=loadHandoff(dir),head=H.m.history.F8.sourceFiles[0],bytes=H.a.read(head.path),a=anchor(H,'F8'),b=anchor(H,'F25');
  const negatives=[],positives=[];
  const reject=(s,fn,match)=>{assert.throws(fn,match,s);negatives.push(s);};
  reject('typed open-boundary ref cannot forge legacy contract',()=>legacyValidate(a),/coordinates|contract|object/);
  const edit=(s,f,match)=>reject(s,()=>{
    const v=JSON.parse(bytes);f(v);const t=Buffer.from(JSON.stringify(v));decodeWheel(t,sha(t),H.h.F8,grid.anchor,0);
  },match);
  const meta=(s,f,match)=>reject(s,()=>{
    const m=structuredClone(H.m);f(m);validateManifest(m);
  },match);
  reject('bad SHA',()=>decodeWheel(bytes,'0'.repeat(64),H.h.F8,grid.anchor,0),/SHA/);
  for(const [k,v] of Object.entries({name:'F25',sha256:'0'.repeat(64),nx:128,ny:48,us:31.25,tol:.1,wheel:2})){
    edit('wrong raw '+k,x=>x[k]=v,/reference speed/);
  }
  edit('old mode absent tolerance',x=>delete x.tol,/reference speed/);
  edit('missing interval',x=>x.rows.pop(),/intervals/);
  edit('duplicate interval',x=>x.rows[1]=x.rows[0],/start t/);
  edit('one ulp time skew',x=>x.rows[1].t+=2**-62,/start t/);
  edit('different dt',x=>x.rows[1].dt*=.5,/recorded dt/);
  edit('wrong normal load',x=>x.rows[1].Ndt+=1e-4,/prescribed Ndt/);
  edit('false tangential force',x=>x.rows[1].J=[0,0,0],/unsupported/);
  edit('negative plastic work',x=>x.rows[1].P=-1,/interval validity/);
  edit('moment passed as impulse',x=>x.rows[1].M+=.1,/interval average/);
  edit('altered aggregate',x=>x.stats.I+=.1,/I aggregate/);
  edit('altered reported capacity',x=>x.capacity.boundN+=.1,/capacity check/);
  for(const [k,v] of Object.entries({
    boundary:'nonzero incoming stress',
    inflowMethod:'opposite-face label relocation',
    pressureMethod:'candidate discrete renormalization',
    lever:'A3',
    coordinates:['front-x','front+x','rear+x','rear-x'],
    quantities:{P:'W',I:'N m'},
    tangentialImpulseAvailable:true,
  }))meta('wrong control '+k,m=>m.control[k]=v,/physical boundary/);
  meta('carry material axes',m=>m.control.boundary='zero-stress incoming material, keep old orientation',/physical boundary/);
  meta('missing reference wheel',m=>m.history.F8.sourceFiles.pop(),/missing/);
  meta('duplicate reference wheel',m=>m.history.F8.sourceFiles[1]=m.history.F8.sourceFiles[0],/duplicate/);
  meta('wrong official code',m=>m.reference.sha='f'.repeat(40),/reference code/);
  meta('wrong frozen tree',m=>m.candidate.tree='f'.repeat(40),/frozen candidate/);
  meta('wrong base',m=>m.base.tree='f'.repeat(40),/base/);
  meta('wrong special witness',m=>m.history.F25.rearXTimeControl.wheel=0,/rear time/);
  for(const n of [[0,1,2],[0,2,1,3],[0,1,2,2]]){
    reject('bundle '+n.join('/'),()=>bundle(n.map(wheel=>({wheel})),H.h.F8,grid.anchor,{}),/wheel/);
  }
  const stale=structuredClone(contract);stale.material.inflow='open boundary';
  reject('legacy sampler must not change',()=>physicalPair(stale,referenceControl(),H.h.F8.tape),/legacy candidate contract/);
  const o=structuredClone(H.h.F8.tape.rec.slice(0,1));
  o[0].mid.fill(0);
  reject('invalid zero velocity for equivalence',()=>physicalPair(contract,referenceControl(),{rec:o}),/monotone/);
  const p=structuredClone(H.h.F8.tape.rec.slice(0,1));
  p[0].wheels[0].g.fwd[0]+=.01;
  reject('invalid support axes',()=>physicalPair(contract,referenceControl(),{rec:p}),/orthonormal/);
  reject('cross input comparison',()=>score(a,b),/input/);
  assert.equal(rearWitness(H).wheel,2);
  assert.equal(a.totals.J,undefined);
  assert.equal(a.frames[0].wheels[0].J,undefined);
  assert.ok(Object.values(scalars(score(a,a))).every(v=>v===0));
  positives.push('all official wheels','official rear-only control','self zero','J absent');
  const toy=(x,y)=>({meta:{speed:8,inputSha256:'test'},totals:{P:0},
    frames:[{t:0,dt:.1,wheels:[x,0,0,0].map(I=>({P:0,I}))},{t:.1,dt:.5,wheels:[y,0,0,0].map(I=>({P:0,I}))}]});
  const t=score(toy(1.125,-1.125),toy(1,-1),true).perWheel[0];
  assert.equal(t.I.delta,0);assert.equal(t.I.relative,null);assert.equal(t.trace.absolute,.25);
  assert.equal(t.trace.peakImpulse.absolute,.125);assert.equal(t.trace.peakAverageMoment.absolute,1.25);
  assert.equal(t.intervals[0].dJ,null);
  positives.push('opposite signs cancel only in total','zero denominator','do not weight already integrated I');
  assert.equal(decision({anchor:2,space:1,time:3},{space:1,time:.5}).label,'undetermined');
  assert.equal(decision({anchor:3,space:-1,time:3},{space:1,time:.5}).reversal,true);
  assert.equal(decision({anchor:3,space:1,time:3},{space:1,time:.5}).label,'improved');
  assert.equal(decision({anchor:-3,space:-1,time:-3},{space:1,time:.5}).label,'worsened');
  assert.equal(decision({anchor:0,space:0,time:0},{space:1,time:.5}).label,'equal');
  positives.push('2x matched-unit uncertainty','rank reversal','all four classification states');
  return {negatives,positives,wheelIntervals:4*(a.frames.length+b.frames.length),J:null};
}
