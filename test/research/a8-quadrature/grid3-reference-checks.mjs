import assert from 'node:assert/strict';
import {base} from './contract.mjs';
import {transmission,sharedPhysics,side} from './grid3-protocol.mjs';
import {validateAdmission,configAxis,compareError} from './grid3-reference-compare.mjs';
export function referenceGateCheck(){
  const code={sha:'a'.repeat(40),tree:'b'.repeat(40)};
  const cfg={nx:256,ny:96,parentSeconds:.000015625,tolN:.01};
  const files=Object.fromEntries(['F8','F25','F16'].map(n=>[n,{path:'anchor/'+n+'.json',sha256:'c'.repeat(64)}]));
  const a={schema:'a8-grid3-reference-admission-v1',base,code,exchange:transmission,physics:sharedPhysics,sampler:side.reference,
    Jsource:'independent quadrature of tangential road-on-wheel reaction, not derived from P/I',
    authority:{packageSha256:'c'.repeat(64),verifiedRawProjection:true},standard:{setting:'numerical fixture; not an experiment',config:cfg,files},
    sensitivity:[{id:'time',axis:'time',scope:'whole',setting:'diagnostic fixture',config:{...cfg,parentSeconds:.00003125},files}]};
  validateAdmission(a,code);
  const failures=[];
  function bad(s,fn,re){const x=structuredClone(a);fn(x);assert.throws(()=>validateAdmission(x,code),re,s);failures.push(s);}
  bad('wrong moment sign',x=>x.exchange.I='nominal wheel moment; -fwd cross lat',/direction/);
  bad('wrong force sign',x=>x.exchange.J='time integral of wheel-on-road reaction',/direction/);
  bad('wrong impulse units',x=>x.exchange.units.J='N',/direction/);
  bad('wrong frame',x=>x.exchange.units.J='N s (material axes)',/direction/);
  bad('wrong nominal support',x=>x.physics.support='shifted',/boundary/);
  bad('kept stress on the inlet',x=>x.physics.inflowState.stress='retained',/boundary/);
  bad('opposite-face fake 01 result',x=>x.sampler.transport='opposite-face label relocation',/open-boundary/);
  bad('force absent attestation',x=>x.authority.verifiedRawProjection=false,/integration owner/);
  bad('fake inference of force from moments',x=>x.Jsource='imputed from I',/Expected values/);
  bad('unapproved reference tree',x=>x.code.tree='d'.repeat(40),/SHA\/tree/);
  bad('holdout missing',x=>delete x.standard.files.F16,/complete independent/);
  bad('two changes labelled time only',x=>x.sensitivity[0].config.nx*=2,/time or capacity only/);
  bad('duplicate sensitivity ID',x=>x.sensitivity.push(x.sensitivity[0]),/distinct/);
  bad('abuse wheel-only time sensitivity',x=>{x.sensitivity[0].scope='wheel';x.sensitivity[0].name='F8';x.sensitivity[0].wheel='rear+x';},/wheel-only capacity/);
  configAxis({...cfg,nx:128,ny:48},cfg,'space');
  const m={space:[1],time:[1],capacity:[.001]};
  assert.equal(compareError({anchor:2,space:1,time:2,capacity:2},m,['space','time','capacity']).status,'undetermined');
  assert.equal(compareError({anchor:5,space:4,time:-1,capacity:5},m,['space','time','capacity']).reversal,true);
  assert.equal(compareError({anchor:5,space:4,time:6},m,['space','time','capacity','absent']).status,'undetermined');
  assert.equal(compareError({anchor:0,space:0,time:0},m,['space','time','capacity','absent']).status,'undetermined');
  assert.equal(compareError({anchor:0,space:0,time:0,capacity:0},m,['space','time','capacity']).status,'undetermined');
  assert.equal(compareError({anchor:5,space:4,time:6,capacity:4},m,['space','time','capacity']).status,'improved');
  return {failures,checks:'semantic trust, reference completeness, matched axis, two-width and reversal screens; no independent data opened'};
}
