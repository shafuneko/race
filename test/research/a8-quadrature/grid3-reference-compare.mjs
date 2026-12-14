// Reference admission and post-seal comparisons. The integration owner
// pins the admission bytes only after independently validating the 01
// package. No source code or missing J are imported from #20.
import assert from 'node:assert/strict';
import {readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {relative,join,posix,sep} from 'node:path';
import {gzipSync} from 'node:zlib';
import {base,sha} from './contract.mjs';
import {packet,pin,names,mandatory,primary,matrix,transmission,sharedPhysics,side,fixedGridInput,hex64,hex40,verifyExchange} from './grid3-protocol.mjs';
import {readRun,verifySeal} from './grid3-run.mjs';
import {difference,normScalars} from './grid3-analysis.mjs';

const labels=['front+x','front-x','rear+x','rear-x'],speedMain=['F8','F25'];
const cfgKeys=['nx','ny','parentSeconds','tolN'];
function validConfig(x){
  assert.deepEqual(Object.keys(x).sort(),[...cfgKeys].sort(),'exact sensitivity parameters');
  assert.ok(Number.isSafeInteger(x.nx)&&x.nx>0&&Number.isSafeInteger(x.ny)&&x.ny>0&&Number.isFinite(x.parentSeconds)&&
    x.parentSeconds>0&&Number.isFinite(x.tolN)&&x.tolN>0,'finite independent configuration');
}
export function configAxis(active,origin,axis){
  validConfig(active);validConfig(origin);
  assert.ok(['space','time','capacity'].includes(axis),'one-axis sensitivity only');
  const keys=cfgKeys.filter(k=>active[k]!==origin[k]);
  if(axis==='space')assert.ok(keys.length>0&&keys.every(k=>k==='nx'||k==='ny'),'space only');
  else assert.deepEqual(keys,[axis==='time'?'parentSeconds':'tolN'],'time or capacity only');
}
export function validateAdmission(a,expected){
  assert.equal(a.schema,'a8-grid3-reference-admission-v1','integration admission schema');
  assert.deepEqual(a.base,base,'same common research base');
  assert.deepEqual(a.code,expected,'external expected reference SHA/tree');
  assert.match(a.code.sha,hex40);assert.match(a.code.tree,hex40);
  assert.deepEqual(a.exchange,transmission,'direction, axis, nominal lever, sign, units and interval semantics');
  assert.deepEqual(a.physics,sharedPhysics,'common physical (not numerical) boundary conditions');
  assert.deepEqual(a.sampler,side.reference,'independent open-boundary and analytic pressure path');
  assert.equal(a.Jsource,'independent quadrature of tangential road-on-wheel reaction, not derived from P/I');
  assert.match(a.authority.packageSha256,hex64);
  assert.equal(a.authority.verifiedRawProjection,true,'integration owner verified independent raw J mapping and sign');
  assert.ok(typeof a.standard.setting==='string'&&a.standard.setting.trim().length>0,'standard setting');
  validConfig(a.standard.config);
  assert.deepEqual(Object.keys(a.standard.files).sort(),[...names].sort(),'complete independent F8/F25/F16 reference standard');
  const keys=new Set();
  for(const v of a.sensitivity){
    assert.ok(typeof v.id==='string'&&v.id.length>0&&v.id!=='anchor'&&!keys.has(v.id),'distinct sensitivity key');keys.add(v.id);
    configAxis(v.config,a.standard.config,v.axis);
    assert.ok(v.scope==='whole'||v.scope==='wheel'&&names.includes(v.name)&&labels.includes(v.wheel),'known coverage only');
    if(v.scope==='whole'){
      assert.ok(typeof v.setting==='string'&&v.setting.trim().length>0);
      assert.ok(Object.keys(v.files).length>0&&Object.keys(v.files).every(n=>names.includes(n)),'full-wheel history keys');
    }
    if(v.scope==='wheel'){
      assert.ok(typeof v.setting==='string'&&v.setting.trim().length>0,'wheel-only declared setting');
      assert.equal(v.axis,'capacity','only explicitly matched wheel-only capacity runs');
    }
  }
  return a;
}
function checkedPath(root,entry){
  assert.match(entry.sha256,hex64,'declared file SHA');
  const p=entry.path;
  assert.ok(typeof p==='string'&&p.endsWith('.json')&&p===posix.normalize(p)&&!p.startsWith('/')&&!p.split('/').includes('..'),'reference file path stays inside package');
  const real=realpathSync(join(root,p)),r=relative(realpathSync(root),real);
  assert.ok(r&&!r.startsWith('..'+sep)&&r!=='..','reference real path stays inside package');
  const bytes=readFileSync(real);
  assert.equal(sha(bytes),entry.sha256,'reference raw output digest');
  return JSON.parse(bytes);
}
export function verifyPartial(z,v,tape,code){
  assert.equal(z.schema,'r5-a8-pij-one-wheel-v1','wheel-only capacity schema');
  assert.deepEqual([z.role,z.name,z.setting,z.wheel,z.sha,z.tree,z.baseSha,z.inputSha256],
    ['reference',v.name,v.setting,v.wheel,code.sha,code.tree,base.sha,tape.meta.inputSha256],'wheel-only identity and code');
  assert.equal(z.rows.length,tape.rec.length,'wheel-only frame count');
  const j=labels.indexOf(v.wheel), whole={
    schema:transmission.schema,role:'reference',name:tape.name,setting:v.setting,sha:code.sha,tree:code.tree,baseSha:base.sha,
    inputSha256:tape.meta.inputSha256,wheelOrder:labels,
  };
  // Validate this one wheel directly. Do not invent rows for three other wheels.
  let nz=false;
  for(const [k,x] of z.rows.entries()){
    const r=tape.rec[k],g=r.wheels[j].g;
    assert.deepEqual(Object.keys(x).sort(),['I','J','P','dt','t']);
    assert.equal(x.t,r.t);assert.equal(x.dt,r.dt);
    assert.ok(Number.isFinite(x.P)&&x.P>=0&&Number.isFinite(x.I)&&Array.isArray(x.J)&&
      x.J.length===3&&x.J.every(Number.isFinite),'actual wheel P/I/J');
    const [a,b,c]=g.fwd,[u,v,w]=g.lat;
    const [X,Y,Z]=x.J, magnitude=Math.hypot(X,Y,Z);
    assert.ok(Math.abs(X*(b*w-c*v)+Y*(c*u-a*w)+Z*(a*v-b*u))<=1e-11*Math.max(1,magnitude),'wheel-only J tangent');
    nz||=magnitude>1e-10;
  }
  assert.ok(nz,'wheel-only J is not a fabricated zero series');
  return {...whole,scope:'one wheel',wheel:z.wheel,rows:z.rows};
}
const guards=['Itrace','J','Jtrace',...labels.flatMap(w=>['I:'+w,'Itrace:'+w,'Ipeak:'+w,'J:'+w,'Jtrace:'+w,'Jpeak:'+w]),
  ...labels.slice(0,2).flatMap(w=>['Ipre:'+w,'Ibraking:'+w,'Jpre:'+w,'Jbraking:'+w])];
function comparableNorms(d){
  return {...normScalars(d),...Object.assign({},...d.wheels.map(w=>({
    ['Ipre:'+w.id]:w.preBrake.I.L1,['Ibraking:'+w.id]:w.braking.I.L1,
    ['Jpre:'+w.id]:w.preBrake.Jtrace,['Jbraking:'+w.id]:w.braking.Jtrace,
  })))};
}
export function compareError(change,changes,axesRequired){
  const x=change.anchor,v=Object.values(change),widths=Object.values(changes);
  const complete=axesRequired.every(k=>Object.hasOwn(changes,k));
  const width=widths.length?Math.max(...widths.flatMap(z=>z)):null;
  const reversal=Math.min(...v)<-1e-12&&Math.max(...v)>1e-12;
  let status;
  if(!complete||reversal||width===null||Math.abs(x)<=matrix.uncertaintyFactor*width)status='undetermined';
  else status=x>0?'improved':'worsened';
  return {status,change,width,perAxis:changes,complete,reversal,observedEqual:v.every(k=>Math.abs(k)<=1e-12),observedCounterexample:x<0&&Math.max(...v)<0};
}
function wheelNorms(m,w){
  const n=comparableNorms(m);
  return Object.fromEntries(Object.entries(n).filter(([k])=>k.endsWith(':'+w)));
}
function applyWheel(anchor,p){
  // For arithmetic only, a transient overlay on a full vector context;
  // its sole exported metric is the measured wheel. Other rows are NOT
  // marked as an all-wheel capacity run or admitted for aggregate ranking.
  return {...anchor,setting:p.setting,rows:anchor.rows.map((q,i)=>({t:q.t,dt:q.dt,wheels:q.wheels.map(w=>{
    if(w.id!==p.wheel)return w;
    const {P,I,J}=p.rows[i];return {id:w.id,P,I,J};
  })}))};
}
export function grid3Compare(args,publicationCode){
  const [packDir,candidateDir,sealHash,admissionPath,admissionHash,refSha,refTree,destination]=args;
  assert.equal(args.length,8,'phase3-compare <pack> <candidate> <seal SHA> <admission.json> <admission SHA> <01 code SHA> <01 tree> <new output>');
  const pack=packet(packDir),seal=JSON.parse(readFileSync(join(candidateDir,'seal.json'))),code=seal.code;
  const permit=verifySeal(pack,candidateDir,sealHash,code);
  const tapes=Object.fromEntries(names.map(n=>[n,fixedGridInput(pack,n,permit)]));
  const candidates=Object.fromEntries(names.map(n=>[n,Object.fromEntries(mandatory.map(s=>[s.id,readRun(candidateDir,tapes[n],s,code).x]))]));
  // Open any independent results only after the whole pre-registered
  // candidate matrix (including the holdout) and exact gate were verified.
  const ap=realpathSync(admissionPath),root=join(ap,'..'),bytes=readFileSync(ap);
  assert.match(admissionHash,hex64);assert.equal(sha(bytes),admissionHash,'exact admission approved by integration owner');
  const admission=validateAdmission(JSON.parse(bytes),{sha:refSha,tree:refTree});
  const result={scope:'fixed one-way P/I/J; no candidate adoption or vehicle work',code:publicationCode,executionCode:code,
    admissionSha256:admissionHash,sourceSha:admission.authority.packageSha256,perSpeed:{},cases:[],candidates:[]};
  const controlPairs=[];
  for(const x of primary)for(const y of primary)if(x.id!==y.id&&x.points===y.points&&y.layout==='grid')
    controlPairs.push({mode:'same-points',trial:x.id,control:y.id});
  for(const [trial,control] of [['grid-24x16','grid-12x8'],['grid-48x32','grid-24x16'],['grid-12x16','grid-12x8'],
    ['grid-24x16','grid-12x16'],['grid-12x32','grid-12x16'],['grid-24x32','grid-24x16'],['grid-24x32','grid-12x32'],
    ['grid-12x16','grid-16x6'],['grid-16x12','grid-16x6'],['grid-24x8','grid-12x8'],['grid-24x16','grid-24x8']])controlPairs.push({mode:'increased-points',trial,control});
  for(const name of names){
    const expected={role:'reference',setting:admission.standard.setting,...admission.code};
    const anchor=verifyExchange(checkedPath(root,admission.standard.files[name]),tapes[name],expected);
    const variants={}, own={};
    for(const v of admission.sensitivity){
      if(v.scope==='whole'&&v.files[name])variants[v.id]={v,x:verifyExchange(checkedPath(root,v.files[name]),tapes[name],
        {...expected,setting:v.setting})};
      if(v.scope==='wheel'&&v.name===name)own[v.id]={v,x:applyWheel(anchor,verifyPartial(checkedPath(root,v.file),v,tapes[name],admission.code))};
    }
    const refNorms={};
    for(const [id,{v,x}] of [...Object.entries(variants),...Object.entries(own)]){
      const measured=difference(x,anchor),p=own[id]?wheelNorms(measured,v.wheel):comparableNorms(measured);
      refNorms[id]={axis:v.axis,coverage:v.scope==='whole'?'all wheels':v.wheel,norms:p};
    }
    const evaluated={};
    for(const [id,x] of Object.entries(candidates[name])){
      const y=difference(x,anchor,true);evaluated[id]={anchor:y,anchorNorms:comparableNorms(y),shifts:{}};
      for(const [s,{v,x:r}] of [...Object.entries(variants),...Object.entries(own)]){
        const q=difference(x,r);
        evaluated[id].shifts[s]=own[s]?wheelNorms(q,v.wheel):comparableNorms(q);
      }
    }
    result.perSpeed[name]={standardConfig:admission.standard.config,referenceSetting:anchor.setting,references:refNorms,evaluated};
  }
  for(const {mode,trial,control} of controlPairs){
    const bySpeed={};
    for(const n of names){
      const p=result.perSpeed[n], a=p.evaluated[trial], b=p.evaluated[control];
      const norms={};
      for(const k of Object.keys(a.anchorNorms)){
        const shifts={anchor:b.anchorNorms[k]-a.anchorNorms[k]},radii={};
        for(const [id,m] of Object.entries(p.references))if(Object.hasOwn(m.norms,k)){
          radii[m.axis]??=[];radii[m.axis].push(m.norms[k]);
          shifts[id]=b.shifts[id][k]-a.shifts[id][k];
        }
        norms[k]=compareError(shifts,radii,['space','time','capacity']);
      }
      bySpeed[n]=norms;
    }
    const principal=speedMain.every(n=>['absP','I'].every(k=>bySpeed[n][k].status==='improved'));
    const harms=names.flatMap(n=>guards.filter(k=>bySpeed[n][k].status==='worsened'||bySpeed[n][k].observedCounterexample)
      .map(k=>({history:n,norm:k,status:bySpeed[n][k].status})));
    const requiresMore=names.some(n=>guards.some(k=>bySpeed[n][k].status==='undetermined'));
    result.cases.push({mode,trial,control,bySpeed,principal,harms,requiresMore,
      scopeRecommendation:principal&&harms.length===0&&!requiresMore?'candidate for integration review, not authorized integration':'do not recommend'});
  }
  result.candidates=primary.map(({id})=>{
    const rows=result.cases.filter(x=>x.trial===id);
    const same=rows.filter(x=>x.mode==='same-points');
    const parents=rows.filter(x=>x.mode==='increased-points');
    return {id,samePoint:!!same.length&&same.every(x=>x.scopeRecommendation.startsWith('candidate')),
      refinement:!!parents.length&&parents.every(x=>x.scopeRecommendation.startsWith('candidate'))};
  });
  writeFileSync(destination,gzipSync(JSON.stringify(result)+'\n',{level:4}),{flag:'wx'});
  for(const t of Object.values(tapes))t.check();
  return {destination,code:publicationCode,candidateCode:code,admissionHash,settings:mandatory.length,referenceCode:admission.code,
    compared:names,caseCount:result.cases.length,candidates:result.candidates.filter(x=>x.samePoint||x.refinement)};
}
