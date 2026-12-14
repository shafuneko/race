// Phase 3-only runner. Existing Phase 1/2 entry points and numerical kernel
// are untouched. Receipts are written last, never on an incomplete replay.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {performance} from 'node:perf_hooks';
import {dot,cross,mul} from '../suspension-jacobian.mjs';
import {sha,base,contract} from './contract.mjs';
import {solveGrid} from './grid3-resume.mjs';
import {initial} from './rules.mjs';
import {pin,packet,names,settings,mandatory,reportProtocolHash,fixedGridInput,verifyExchange,transmission,sharedPhysics,side,hex64} from './grid3-protocol.mjs';
import {directions} from './grid3-analysis.mjs';

const b=x=>Buffer.from(JSON.stringify(x)+'\n');
// JSON canonicalizes IEEE-754 -0 to +0. Hash its exact serialization for
// validation against a parsed file; no tolerance for any nonzero sign,
// magnitude, timing, field or order is introduced.
export const exactSerialized=(actual,expected,label)=>assert.equal(sha(b(actual)),sha(b(expected)),label);

const read=p=>JSON.parse(readFileSync(p));
const near=(x,y,why,eps=2e-9)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<eps,why);
const sum=a=>a.reduce((s,v)=>s+v,0);
function paths(root,id,n){
  return {exchange:join(root,'candidate',id,n+'.json'),raw:join(root,'raw',id,n+'.json.gz'),receipt:join(root,'receipts',id,n+'.json')};
}
function staticCode(x){return {sha:x.sha,tree:x.tree};}
function directionsPath(root,n){return join(root,'direction',n+'.json.gz');}
function pointHash(tape,setting){
  const {h}=initial(tape.meta.speed,setting);
  assert.equal(h.length,4);
  const pointHashes=h.map(v=>sha(JSON.stringify([v.X,v.Y])));
  assert.equal(new Set(pointHashes).size,1,'wheel initial coordinate hashes');
  return pointHashes;
}

export function ledger(raw,tape){
  assert.deepEqual(raw.meta,tape.meta);
  const E=[0,0,0,0],I=[0,0,0,0],J=Array.from({length:4},()=>[0,0,0]);
  let P=0,W=0,workGen=0,workPIJ=0,pressureReturn=0,segments=0,exits=0;
  const max={storage:0,reconstruction:0,appliedWork:0,normalJ:0,pressureGap:0,capacityExcess:0,wrenchClosure:0};
  const frames=raw.frames.map((f,k)=>{
    const q=tape.rec[k];assert.equal(f.t,q.t);assert.equal(f.dt,q.dt);
    const rows=f.wheels.map((v,w)=>{
      const {g,N,u}=q.wheels[w], n=cross(g.fwd,g.lat);
      const velocity=mul(g.J,q.mid),omega=mul(g.angularJ,q.mid),n2=dot(n,n);
      // Road reaction on the wheel, plus the prescribed carcass tangent
      // speed. If n is unit, angular work is exactly I * (omega · n).
      const slipVelocity=velocity.map((x,i)=>x+g.fwd[i]*u[0]+g.lat[i]*u[1]);
      const fromImpulse=dot(v.J,slipVelocity)+v.I*dot(omega,n)/n2;
      const fromGen=v.wrench-v.work; // recorded W+Q·v+F·u residual minus input W
      const storage=v.E1-v.E0+v.P-v.work;
      const capGap=1.1*N*q.dt-v.capacity;
      assert.equal(v.E0,E[w],'contiguous stored energy');E[w]=v.E1;
      assert.ok(v.capacity>=0&&v.E1>=0&&v.P>=-1e-10&&v.pressureReturn>=-1e-10,'nonnegative material ledger');
      assert.ok(Number.isSafeInteger(v.segments)&&v.segments>0&&Number.isSafeInteger(v.exits)&&v.exits>=0,'event counts');
      near(capGap,v.gap,'recorded normal load capacity');assert.ok(Math.abs(capGap)<1e-9,'shared clock capacity');
      near(storage,v.balance,'material storage closure');
      near(fromImpulse,fromGen,'world J/I work matches separately saved generalized work');
      near(fromImpulse,-v.work,'work with opposite sign for wheel wrench and input to material');
      const normalJ=Math.abs(dot(v.J,n));
      assert.ok(normalJ<1e-10&&v.excess<1e-8,'only tangential J and admissible capacity');
      max.storage=Math.max(max.storage,Math.abs(storage));max.reconstruction=Math.max(max.reconstruction,Math.abs(fromImpulse-fromGen));
      max.appliedWork=Math.max(max.appliedWork,Math.abs(fromImpulse+v.work));max.normalJ=Math.max(max.normalJ,normalJ);
      max.pressureGap=Math.max(max.pressureGap,Math.abs(capGap));max.capacityExcess=Math.max(max.capacityExcess,v.excess);
      max.wrenchClosure=Math.max(max.wrenchClosure,Math.abs(v.wrench));
      P+=v.P;W+=v.work;workGen+=fromGen;workPIJ+=fromImpulse;pressureReturn+=v.pressureReturn;segments+=v.segments;exits+=v.exits;
      I[w]+=v.I;v.J.forEach((x,i)=>{J[w][i]+=x;});
      return {W_input:v.work,W_generalizedWheel:fromGen,W_impulseWheel:fromImpulse,Ndt:N*q.dt,
        oppositeRoadJ:v.J.map(x=>-x),oppositeRoadI:-v.I};
    });
    assert.equal(rows.length,4);
    return rows;
  });
  assert.deepEqual({P,I,J,segments,exits},raw.totals,'candidate totals');
  near(sum(E)+P,W,'whole tire but not vehicle storage',2e-8);
  return {frames,max,totals:{P,I,J,W,workGen,workPIJ,E,segments,exits,pressureReturn},wheelIntervals:4*frames.length};
}
export function readRun(root,tape,setting,code){
  const p=paths(root,setting.id,tape.name),r=read(p.receipt),rawFile=gunzipSync(readFileSync(p.raw)),ex=readFileSync(p.exchange);
  assert.deepEqual(r.code,code,'all Phase 3 common results use same implementation');
  assert.equal(r.input,tape.meta.inputSha256);assert.equal(r.rawSha256,sha(rawFile));assert.equal(r.exchangeSha256,sha(ex));
  assert.deepEqual(r.setting,setting);assert.equal(r.settingSha256,sha(JSON.stringify(setting)));
  assert.deepEqual(r.points,pointHash(tape,setting));assert.equal(r.protocol,reportProtocolHash());
  const log=JSON.parse(rawFile),x=JSON.parse(ex);
  verifyExchange(x,tape,{role:'candidate',setting:setting.id,...staticCode(code)});
  assert.deepEqual(log.settings,{...setting,pointsSha256:r.points[0]});assert.equal(log.settingsSha256,sha(JSON.stringify(log.settings)));
  for(const [k,row] of log.frames.entries()){
    assert.equal(row.t,x.rows[k].t);assert.equal(row.dt,x.rows[k].dt);
    for(const [j,{P,I,J}] of row.wheels.entries())assert.deepEqual(x.rows[k].wheels[j],{id:transmission.wheelOrder[j],P,I,J},'published-format values copied from raw');
  }
  const real=ledger(log,tape);
  exactSerialized(log.exchangeWork,real.frames,'independently reconstructed raw work in exact serialized values');
  exactSerialized(r.audit,{max:real.max,totals:real.totals,wheelIntervals:real.wheelIntervals},'exact serialized audit');
  return {x,receipt:r,receiptHash:sha(readFileSync(p.receipt))};
}
function execute(root,tape,setting,code){
  const p=paths(root,setting.id,tape.name);
  if(existsSync(p.receipt)){
    const {receipt}=readRun(root,tape,setting,code);return {reused:true,...receipt};
  }
  for(const w of Object.values(p))assert.ok(!existsSync(w),'incomplete prior run; recover in separate output tree, never overwrite');
  const points=pointHash(tape,setting),before=performance.now(),cpu=process.cpuUsage();
  const {log:raw,kept}=solveGrid(tape,setting,code,
    {checkpoint:join(root,'checkpoints',setting.id,tape.name),progress:true});
  assert.equal(raw.settings.pointsSha256,points[0]);
  const audited=ledger(raw,tape);
  const x={schema:transmission.schema,name:tape.name,role:'candidate',setting:setting.id,baseSha:base.sha,
    ...staticCode(code),inputSha256:tape.meta.inputSha256,wheelOrder:transmission.wheelOrder,rows:raw.frames.map(({t,dt,wheels})=>({
      t,dt,wheels:wheels.map(({P,I,J},w)=>({id:transmission.wheelOrder[w],P,I,J})),
    }))};
  verifyExchange(x,tape,{role:'candidate',setting:setting.id,...staticCode(code)});
  const rawBytes=b({...raw,exchangeWork:audited.frames}),ex=b(x);
  const receipt={code,protocol:reportProtocolHash(),history:tape.name,input:tape.meta.inputSha256,setting,
    settingSha256:sha(JSON.stringify(setting)),points,physical:sharedPhysics,method:side.candidate,
    audit:{max:audited.max,totals:audited.totals,wheelIntervals:audited.wheelIntervals},
    rawSha256:sha(rawBytes),exchangeSha256:sha(ex),checkpoints:kept,elapsedMs:performance.now()-before,cpuUs:process.cpuUsage(cpu)};
  for(const kind of ['candidate','raw','receipts'])mkdirSync(join(root,kind,setting.id),{recursive:true});
  writeFileSync(p.exchange,ex,{flag:'wx'});writeFileSync(p.raw,gzipSync(rawBytes,{level:4}),{flag:'wx'});
  writeFileSync(p.receipt,b(receipt),{flag:'wx'});
  tape.check();
  return receipt;
}
function evaluate(pack,root,n,code,holdout=null,write=true){
  const tape=fixedGridInput(pack,n,holdout),checks={},runs={},extraUsed=[];
  for(const s of Object.values(settings)){
    const p=paths(root,s.id,n);
    if(s.optional&&!existsSync(p.receipt))continue;
    const {x,receipt,receiptHash}=readRun(root,tape,s,code);
    checks[s.id]={receipt:receiptHash,exchange:receipt.exchangeSha256,raw:receipt.rawSha256,
      settings:receipt.settingSha256,points:receipt.points};
    runs[s.id]=x;if(s.optional)extraUsed.push(s.id);
  }
  const found={schema:'a8-grid3-direction-v1',protocol:reportProtocolHash(),code,input:tape.meta.inputSha256,name:n,
    checks,extraUsed,...directions(runs)};
  const bytes=b(found),result={name:n,cases:Object.keys(checks).length,sha256:sha(bytes),checks,extraUsed};
  if(write){
    mkdirSync(join(root,'direction'),{recursive:true});
    const p=directionsPath(root,n);
    if(existsSync(p))assert.ok(gunzipSync(readFileSync(p)).equals(bytes),'existing directional analysis changed');
    else writeFileSync(p,gzipSync(bytes,{level:4}),{flag:'wx'});
  }
  tape.check();
  return result;
}
function sealF16(pack,root,code){
  const first=['F8','F25'].map(n=>evaluate(pack,root,n,code));
  assert.ok(first.every(x=>x.cases>=mandatory.length),'complete main histories before holdout');
  const sealed={schema:'a8-grid3-F16-seal-v1',protocol:reportProtocolHash(),base,code,packetManifest:pin.manifest,
    first,resolvedBeforeHoldout:'mechanics, all primary tests, per-axis differencing, optional controls and tables'};
  const data=b(sealed);writeFileSync(join(root,'seal.json'),data,{flag:'wx'});
  return {...sealed,sha256:sha(data)};
}
export function verifySeal(pack,root,expected,code){
  assert.match(expected??'',hex64,'F16 requires the previously recorded valid seal SHA-256');
  const p=join(root,'seal.json'),bytes=readFileSync(p);
  assert.equal(sha(bytes),expected,'unchanged holdout seal bytes');
  const x=JSON.parse(bytes);
  assert.ok(x.schema==='a8-grid3-F16-seal-v1'&&x.protocol===reportProtocolHash(),'holdout protocol');
  assert.deepEqual(x.code,code,'holdout must use same source tree and commit');
  assert.deepEqual(x.base,base);assert.equal(x.packetManifest,pin.manifest);
  assert.deepEqual(x.first.map(v=>v.name),['F8','F25']);
  // Verify the frozen comparison output and the inputs, not the holdout.
  for(const q of x.first){
    assert.ok(mandatory.every(v=>Object.hasOwn(q.checks,v.id)),'incomplete primary matrix');
    const report=gunzipSync(readFileSync(directionsPath(root,q.name)));
    assert.equal(sha(report),q.sha256,'previous directional report frozen');
    const reported=JSON.parse(report);assert.deepEqual(reported.code,code);
    assert.deepEqual(reported.checks,q.checks);assert.equal(reported.name,q.name);
    for(const [job,v] of Object.entries(q.checks)){
      const p=paths(root,job,q.name);
      assert.equal(sha(readFileSync(p.receipt)),v.receipt,'original result receipt frozen');
    }
  }
  return {validated:true,protocol:x.protocol,sha256:expected};
}
export function grid3(action,args,code){
  if(action==='phase3-jobs'){
    assert.equal(args.length,0);
    return {mandatory,optional:Object.values(settings).filter(x=>x.optional),protocol:reportProtocolHash()};
  }
  const [dir,root,name,id,seal]=args, pack=packet(dir);
  if(action==='phase3-seal'){
    assert.equal(args.length,2);return sealF16(pack,root,code);
  }
  assert.ok(names.includes(name));
  if(action==='phase3-direction'){
    assert.ok(args.length===(name==='F16'?4:3));
    const h=name==='F16'?verifySeal(pack,root,id,code):null;
    return evaluate(pack,root,name,code,h);
  }
  assert.equal(action,'phase3-run');
  assert.ok(args.length===(name==='F16'?5:4)&&Object.hasOwn(settings,id),'valid phase 3 setting');
  const h=name==='F16'?verifySeal(pack,root,seal,code):null;
  return execute(root,fixedGridInput(pack,name,h),settings[id],code);
}
