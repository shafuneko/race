// Exact wire bridge for archived, read-only A8 Phase 2 experiments.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,posix} from 'node:path';
import {base,contract,recording,sha} from './contract.mjs';

const hex=/^[a-f0-9]{64}$/;
export const id={
  ref:{sha:'00e232c39c224c620a86c0f2b3e895bcc4f41215',tree:'520405fb15657a9fbb19e63ba0645ccc1d0d8020'},
  stage1:{sha:'5fdba7bbcd059d2c20fd97b20a5ff0496dc77210',tree:'2b55cd33b93259541c59f5ab321c531029e371ea'},
  archivedRef:{sha:'fa4f61ed040ead45e5160f480e5b9d4efb29d296',tree:'139d2ccba6eb7f2940fe2ee690b82d5af6d72233'},
  input:{F8:'50d7f32c2f53c4b320aeeacda01857b9a015f9eaa7457243db53289d3859d6a9',
    F25:'8e252b0567bc9c8b343681cb248cc45e9f8c29425b11649ed6708e635a3c717a'},
  manifest:'b1dc0fd01ad118441e6b6cfea6a7e2035f9a7d75e897ee94a3b7d0a45530895b',
  handoffSums:'563337fbc9584469fed2050e2fda64ba3b91f6aced12a36bdf07f1d7f5c72259',
  frozenSums:'78512f6745551abdbbc9bbf94163323cd1ec8e716707090bb466e8c63eb507ef',
  auxSums:'a346fbd569ba75347a829a7c639eb68f77303d14088c608e9171141333f65f22',
  auxRun:'102bf992bfc2235677d2af6d7dbeea7377db9789ebc783cfe4093a6541cc0c9f',
};
export const grid={anchor:[256,15.625,.01],space:[128,15.625,.01],time:[256,31.25,.01],
  cap:[256,15.625,.0025],lowCap:[64,31.25,.01],tightLowCap:[64,31.25,.0025]};
const control={
  driver:'test/research/a8-independent/capacity-replay.mjs',nx:256,ny:96,us:15.625,tol:.01,
  boundary:'zero-stress incoming material, orientation reset to support',inflowMethod:'open-boundary area flux',
  pressureMethod:'continuous parabolic pressure, no discrete rescaling',
  lever:'nominal support, wheel, +fwd cross lat, includes tip couple',
  coordinates:['front+x','front-x','rear+x','rear-x'],
  quantities:{t:'start s',dt:'s',Ndt:'N s',P:'interval J',I:'interval N m s',W:'interval J',E:'endpoint J'},
  tangentialImpulseAvailable:false
};
const physical={
  boundary:{stress:'zero on entry',orientation:'reset to support on entry'},
  support:'rectangular, rigid, nominal',weakening:'none',ratio:1,length:.15,width:.19,mu:1.1,kx:1200000,ky:1000000,
  pressureShape:'parabolic',load:'continuous prescribed',carcass:'prescribed u',steering:'fixed',
  I:'wheel about nominal support; +fwd cross lat; includes tip couple',
};
const samplers={
  candidate:{inflow:'opposite-face label relocation',pressure:'discrete knot normalization to load'},
  reference:{inflow:'open-boundary area flux',pressure:'analytic normalization only, no discrete rescaling'},
};
export const referenceControl=()=>structuredClone(control);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const sum=a=>a.reduce((s,x)=>s+x,0);
export function near(x,y,why,tol=1e-8){
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=tol,why);
}
function hash(b,d,why){assert.match(d,hex);assert.equal(sha(b),d,why+' SHA-256');}
export function checksums(dir,pin){
  const bytes=readFileSync(join(dir,'SHA256SUMS'));
  hash(bytes,pin,'checksum index');
  const entries=new Map();
  for(const line of bytes.toString('utf8').trimEnd().split(/\r?\n/)){
    const m=/^([0-9a-f]{64}) [ *]([A-Za-z0-9._/-]+)$/.exec(line);assert.ok(m,'checksum entry');
    const p=m[2].replace(/^\.\//,'');
    assert.ok(!p.startsWith('/')&&p===posix.normalize(p)&&!p.split('/').includes('..')&&!entries.has(p),'ambiguous checksum path');
    entries.set(p,m[1]);
  }
  const read=p=>{assert.ok(entries.has(p),'missing '+p);const b=readFileSync(join(dir,p));hash(b,entries.get(p),p);return b;};
  return {read,json:p=>JSON.parse(read(p)),entries,digest:sha(bytes)};
}
export const file=(n,g,w)=>[n,...g,w].join('_')+'.json';
export function validateManifest(m){
  assert.deepEqual(m.base,base,'wrong base');
  assert.deepEqual(m.reference,id.ref,'wrong official reference code');
  assert.deepEqual(m.candidate,id.stage1,'wrong frozen candidate code');
  assert.deepEqual(m.control,control,'reference physical boundary, sampler, pressure, lever, units or wheel ordering');
  assert.deepEqual(Object.keys(m.history).sort(),['F25','F8']);
  for(const [n,h] of Object.entries(m.history)){
    assert.equal(h.inputSha256,id.input[n],'wrong input digest');
    assert.equal(h.frames,n==='F8'?809:801);
    assert.equal(h.sourceFiles.length,4,'missing reference wheels');
    assert.equal(new Set(h.sourceFiles.map(x=>x.path)).size,4,'duplicate reference wheel');
    h.sourceFiles.forEach((f,w)=>{assert.equal(f.path,'reference/'+file(n,grid.anchor,w),'wrong reference wheel path');assert.match(f.sha256,hex);});
  }
  const w=m.history.F25.rearXTimeControl;
  assert.deepEqual([w.path,w.wheel,w.us],['sensitivity/'+file('F25',grid.time,2),2,31.25],'wrong rear time witness');
  assert.match(w.sha256,hex);
  return m;
}
export function physicalPair(candidate,reference,{rec}){
  assert.deepEqual(candidate,contract,'legacy candidate contract');
  assert.deepEqual(reference,control,'only pinned independent sampler and physical inlet are admitted');
  let minUpstream=Infinity,maxTurn=0,orthogonality=0;
  // Across opposite faces of (U-kY,kX), the same speed component has
  // opposite outward normal. Reset both stress and axes; the finite
  // quadrature is not asserted equivalent or pressure-rescaled.
  for(const {mid,dt,wheels} of rec)for(const {g:{fwd,lat,axle,angularJ,R}} of wheels){
    const n=cross(fwd,lat),a=dot(axle,lat),b=dot(axle,n);
    const e=Math.max(Math.abs(dot(fwd,fwd)-1),Math.abs(dot(lat,lat)-1),Math.abs(dot(n,n)-1),Math.abs(dot(fwd,lat)));
    assert.ok(e<1e-10&&R>0&&a>1e-8&&Math.abs(a*a+b*b-1)<1e-10,'orthonormal support/roll axes');
    const rho=dot(angularJ.map(r=>dot(r,mid)),lat)/a,U=-R*rho,k=rho*b;
    const q=-U-Math.abs(k)*.095,h=Math.abs(k)*dt;
    assert.ok(q>0&&h<.1,'monotone transport and bounded arc');
    minUpstream=Math.min(minUpstream,q);maxTurn=Math.max(maxTurn,h);orthogonality=Math.max(orthogonality,e);
  }
  return {physical:structuredClone(physical),samplers:structuredClone(samplers),minUpstream,maxTurn,orthogonality,J:null};
}
export function loadHandoff(dir){
  const a=checksums(dir,id.handoffSums), raw=a.read('manifest.json');hash(raw,id.manifest,'pinned handoff');
  const m=validateManifest(JSON.parse(raw)),h={};
  for(const n of ['F8','F25']){
    a.read('inputs/'+n+'.json');
    const tape=recording(dir,Number(n.slice(1)));
    assert.equal(tape.meta.inputSha256,id.input[n]);
    h[n]={n,tape,pair:physicalPair(tape.meta.contract,m.control,tape)};
  }
  return {a,m,h};
}
export function decodeWheel(bytes,digest,{n,tape},[nx,us,tol],wheel){
  hash(bytes,digest,'reference file');
  const {name,sha256,nx:x,ny,us:u,tol:c,wheel:w,stats,capacity,rows,...extra}=JSON.parse(bytes);
  assert.deepEqual(extra,{},'unexpected reference field including J');
  assert.deepEqual([name,sha256,x,ny,u,c,w],[n,tape.meta.inputSha256,nx,nx*3/8,us,tol,wheel],'reference speed, clock setting, wheel, grid or input SHA');
  assert.equal(rows.length,tape.rec.length,'missing or extra intervals');
  assert.equal(stats.accepted,rows.length);
  assert.ok(stats.exitE===0&&stats.maxLoadIntegralError<1e-10&&stats.maxStep<=us/1e6+1e-15,'load, step or exit');
  assert.ok(capacity.tolerance===tol&&capacity.leaves===stats.updates&&capacity.boundN>=0&&capacity.boundN<=tol&&
    capacity.maxUnderRatio>=0&&capacity.maxUnderRatio<=1&&stats.excessN>=0&&stats.excessN<1e-7,'reference capacity check');
  let last=0;
  rows.forEach(({t,dt,Ndt,P,I,W,E,M,n,absResidual,shapeDt,normal,areaDt,updates,residual,...unknown},k)=>{
    const f=tape.rec[k];
    assert.deepEqual(unknown,{},'unsupported raw fields including J');
    assert.equal(t,f.t,'start t');assert.equal(dt,f.dt,'recorded dt');
    assert.equal(Ndt,dt*f.wheels[wheel].N,'prescribed Ndt');
    assert.ok([P,I,W,E,M,absResidual,shapeDt,normal,areaDt,residual].every(Number.isFinite)&&
      Math.min(P,E,absResidual,shapeDt,normal,areaDt)>=0&&[n,updates].every(v=>Number.isSafeInteger(v)&&v>0),'P/I/W/E interval validity');
    assert.equal(M,I/dt,'interval average moment');
    assert.equal(residual,W-P-(E-last),'local W/P/E ledger');last=E;
  });
  for(const k of ['P','I','W','normal','absResidual','updates'])near(sum(rows.map(r=>r[k])),stats[k],k+' aggregate');
  near(sum(rows.map(r=>r.Ndt)),stats.targetNormal,'Ndt aggregate');
  assert.equal(last,stats.E,'final storage');
  return {wheel,sha256:digest,stats,capacity,rows};
}
export function bundle(raw,h,config,source){
  assert.deepEqual(raw.map(w=>w.wheel),[0,1,2,3],'missing, duplicate or out-of-order wheel');
  const frames=h.tape.rec.map((_,k)=>{
    const {t,dt}=raw[0].rows[k];
    return {t,dt,wheels:raw.map(({rows,wheel})=>{
      assert.equal(rows.length,h.tape.rec.length);
      const r=rows[k];assert.equal(r.t,t);assert.equal(r.dt,dt);
      assert.equal(r.Ndt,dt*h.tape.rec[k].wheels[wheel].N);
      const {P,I,W,E,Ndt,normal}=r;return {P,I,W,E,Ndt,normal}; // no J
    })};
  });
  return {meta:{inputSha256:h.tape.meta.inputSha256,speed:h.tape.meta.speed,physical:h.pair.physical,
      procedure:h.pair.samplers.reference,JAvailable:false},
    frames,totals:{P:sum(raw.map(w=>w.stats.P)),I:raw.map(w=>w.stats.I)},config,source,
    wheels:raw.map(({wheel,sha256,stats,capacity})=>({wheel,sha256,stats,capacity}))};
}
export function anchor(H,n){
  const files=H.m.history[n].sourceFiles;
  const r=files.map((f,w)=>{
    const x=decodeWheel(H.a.read(f.path),f.sha256,H.h[n],grid.anchor,w);
    assert.deepEqual(x.stats,f.stats);assert.deepEqual(x.capacity,f.capacity);return x;
  });
  const b=bundle(r,H.h[n],grid.anchor,{code:id.ref,origin:'integration-owned pinned handoff',files:files.map(({path,sha256})=>({path,sha256}))});
  assert.deepEqual(b.totals,{P:H.m.history[n].totals.P,I:H.m.history[n].totals.I});
  return b;
}
export function auxiliary(dir,H){
  const a=checksums(dir,id.auxSums), raw=a.read('verification/EXECUTION_RECEIPTS.json');hash(raw,id.auxRun,'original auxiliary execution');
  const run=JSON.parse(raw);
  assert.deepEqual([run.tested_code_sha,run.tested_code_tree,run.proposed_tree],[id.archivedRef.sha,id.archivedRef.tree,id.ref.tree]);
  assert.deepEqual(run.input_sha256,id.input);
  const prefix='verification/matrix/results/';
  for(const p of [...Object.values(H.m.history).flatMap(h=>h.sourceFiles.map(f=>f.path)),H.m.history.F25.rearXTimeControl.path])
    assert.ok(a.read(prefix+posix.basename(p)).equals(H.a.read(p)),'auxiliary bytes disagree with 9 official overlapping outputs');
  return (h,config)=>{
    const files=[0,1,2,3].map(w=>prefix+file(h.n,config,w));
    const raw=files.map((p,w)=>decodeWheel(a.read(p),a.entries.get(p),h,config,w));
    return bundle(raw,h,config,{code:id.archivedRef,officialEquivalent:id.ref,origin:'archived assistant run; nine exact pinned overlaps',
      files:files.map(p=>({path:p,sha256:a.entries.get(p)}))});
  };
}
export function rearWitness(H){
  const v=H.m.history.F25.rearXTimeControl;
  const raw=decodeWheel(H.a.read(v.path),v.sha256,H.h.F25,grid.time,2);
  assert.deepEqual(raw.stats,v.stats);assert.deepEqual(raw.capacity,v.capacity);
  return raw;
}
export function targeted(dir,manifestHash,H){
  // A separate receipt pins exact #20 code and targeted, exact-grid work.
  // Slots not listed here remain absent; never make a four-wheel cap variant.
  const doc=readFileSync(join(dir,'RUN.json'));hash(doc,manifestHash,'targeted-run receipt');
  const m=JSON.parse(doc);
  assert.deepEqual(m.code,id.ref);assert.deepEqual(m.input,id.input);assert.deepEqual(m.config,grid.cap);
  const allowed=new Set(['F8/2','F8/0','F25/0']),seen=new Set();
  return m.files.map(({name,wheel,exit,sha256,path})=>{
    const slot=name+'/'+wheel;
    assert.ok(allowed.has(slot)&&!seen.has(slot),'unexpected or duplicate targeted slot');seen.add(slot);
    assert.equal(exit,0);
    assert.equal(path,file(name,grid.cap,wheel));
    const x=decodeWheel(readFileSync(join(dir,path)),sha256,H.h[name],grid.cap,wheel);
    return {name,wheel,x,provenance:{code:id.ref,path,sha256,runSha256:manifestHash}};
  });
}
