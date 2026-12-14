// Offline A8 Phase 3. Role 'reference' only; the legacy CLI is not modified.
// run <inputs> <output> <setting-id> <F8|F25|F16> <wheel 0..3>
// assemble <inputs> <output> <setting-id> <F8|F25|F16>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync,mkdirSync,readFileSync,realpathSync,unlinkSync,writeFileSync } from 'node:fs';
import { dirname,join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { decode } from './history.mjs';
import { mu } from './material.mjs';
import { solveWheel } from './solve.mjs';
import { baseSha,cross,dot,magnitude,readPijHistory,schema,sha256,supportToWorld,wheelOrder } from './pij-input.mjs';

export const settings=Object.freeze({
  anchor: {nx:256,ny:96,us:15.625,tol:.01},
  space:  {nx:128,ny:48,us:15.625,tol:.01},
  time:   {nx:256,ny:96,us:31.25,tol:.01},
  cap:    {nx:256,ny:96,us:15.625,tol:.0025},
  spaceFine:{nx:512,ny:192,us:15.625,tol:.01},
  timeFine:{nx:256,ny:96,us:7.8125,tol:.01},
  capFine:{nx:256,ny:96,us:15.625,tol:.000625},
});
export const label=({nx,ny,us,tol})=>'reference-open-flux-'+nx+'x'+ny+'-'+us+'us-'+tol+'N';
const git=(...args)=>execFileSync('git',args,{cwd:fileURLToPath(new URL('../../../',import.meta.url)),encoding:'utf8'}).trim();
function source() {
  assert.equal(git('status','--porcelain','--untracked-files=all'),'','Record a clean computation commit before replay');
  const [sha,tree]=git('rev-parse','HEAD','HEAD^{tree}').split('\n');
  for (const h of [sha,tree]) assert.match(h,/^[0-9a-f]{40}$/);
  return {sha,tree};
}
export const shardPath=(out,key,name,wheel)=>join(out,'shards',key,name+'-w'+wheel+'.json');
export function newJson(p,data) {
  mkdirSync(dirname(p),{recursive:true});
  const tmp=p+'.tmp-'+process.pid;
  const body=JSON.stringify(data)+'\n';
  writeFileSync(tmp,body,{flag:'wx'});
  try { linkSync(tmp,p); } finally { unlinkSync(tmp); }
  return sha256(Buffer.from(body,'utf8'));
}

export function verifyRow(q,frame,{fwd,lat},tol) {
  assert.ok(Object.values(q).every(Number.isFinite)&&q.P>=0&&q.E>=0);
  const J=supportToWorld(q.Jx,q.Jy,fwd,lat);
  assert.ok(J.every(Number.isFinite));
  const n=cross(fwd,lat), Jn=dot(n,J), fx=dot(fwd,J), fy=dot(lat,J), Jnrm=magnitude(J);
  const work=frame.sx*fx+frame.sy*fy-frame.O*q.I;
  const scale=Math.abs(frame.sx*fx)+Math.abs(frame.sy*fy)+Math.abs(frame.O*q.I)+Math.abs(q.W);
  const workError=Math.abs(q.W-work);
  assert.ok(Math.abs(Jn)<=Math.max(1e-8,1e-12*Jnrm),'non-tangent reconstructed impulse');
  assert.ok(workError<=5e-8+1e-10*scale,'local work identity changed');
  if (frame.N===0) assert.ok(Jnrm===0&&q.W===0&&q.I===0&&q.P===0&&q.E===0,'nonzero traction at zero load');
  const continuous=mu*q.Ndt, discrete=mu*q.normal, capacityAllowance=tol*q.areaDt;
  return {J,Jn,Jnrm,workError,continuous,discrete,capacityAllowance,
    continuousGap:Jnrm-continuous,discreteGap:Jnrm-discrete};
}
function run(dir,out,key,name,wheelNo) {
  const g=settings[key], src=source(), input=readPijHistory(dir,name);
  assert.ok(Number.isInteger(wheelNo)&&wheelOrder[wheelNo]!==undefined);
  const f=input.rec.map(r=>decode(r,wheelNo));
  const cpu=process.cpuUsage(), start=performance.now();
  const data=solveWheel(f,g.nx,g.ny,g.us/1e6,g.tol,true);
  const used=process.cpuUsage(cpu), elapsedMs=performance.now()-start;
  const peak={}, totals={J:[0,0,0],continuous:0,discrete:0,sumMagnitudes:0,continuousViolation:0,discreteViolation:0};
  const rows=data.rows.map((q,i)=>{
    const v=verifyRow(q,f[i],input.rec[i].wheels[wheelNo].g,g.tol);
    for (const [label,val] of [
      ['normalAbs',Math.abs(v.Jn)],['workIdentity',v.workError],['continuousGap',v.continuousGap],
      ['discreteGap',v.discreteGap],['discreteGapMinusCapacityAllowance',v.discreteGap-v.capacityAllowance],
      ['meanForce',v.Jnrm/q.dt],
    ]) {
      if (peak[label]===undefined||val>peak[label].value) peak[label]={value:val,i,t:q.t,dt:q.dt};
    }
    totals.J.forEach((_,j)=>totals.J[j]+=v.J[j]);
    totals.sumMagnitudes+=v.Jnrm;
    totals.continuous+=v.continuous;
    totals.discrete+=v.discrete;
    if(v.continuousGap>0) totals.continuousViolation++;
    if(v.discreteGap>0) totals.discreteViolation++;
    const {Jx,Jy,...legacy}=q;
    return {...legacy,J:v.J,Jx,Jy};
  });
  const metadata={
    schema,role:'reference',name,setting:label(g),axis:key,baseSha,...src,inputSha256:input.sha256,
    wheel:wheelNo,id:wheelOrder[wheelNo],...g,
  };
  const runtime={node:process.version,platform:process.platform,arch:process.arch,
    cpuMs:(used.user+used.system)/1e3,elapsedMs,maxRssKiB:process.resourceUsage().maxRSS};
  const file=shardPath(out,key,name,wheelNo);
  const outputSha256=newJson(file,{...metadata,runtime,...data,rows,peak,totals});
  console.log(JSON.stringify({...metadata,outputSha256,runtime,stats:data.stats,capacity:data.capacity,peak,totals}));
}
export function readShards(out,key,input) {
  const g=settings[key];
  let code;
  return wheelOrder.map((id,wheel)=>{
    const s=JSON.parse(readFileSync(shardPath(out,key,input.name,wheel),'utf8'));
    assert.ok(s.schema===schema&&s.role==='reference'&&s.setting===label(g)&&s.axis===key&&s.name===input.name&&s.baseSha===baseSha);
    assert.equal(s.inputSha256,input.sha256);
    assert.equal(s.wheel,wheel); assert.equal(s.id,id);
    assert.deepEqual([s.nx,s.ny,s.us,s.tol],[g.nx,g.ny,g.us,g.tol]);
    for (const rev of [s.sha,s.tree]) assert.match(rev,/^[0-9a-f]{40}$/);
    code??=[s.sha,s.tree]; assert.deepEqual([s.sha,s.tree],code);
    assert.equal(s.rows.length,input.rec.length);
    for (const [i,q] of s.rows.entries()) {
      assert.equal(q.t,input.rec[i].t); assert.equal(q.dt,input.rec[i].dt);
      assert.ok(Number.isFinite(q.P)&&q.P>=0&&Number.isFinite(q.I)&&q.J.length===3&&q.J.every(Number.isFinite));
    }
    return s;
  });
}
function assemble(dir,out,key,name) {
  const input=readPijHistory(dir,name), shards=readShards(out,key,input);
  const {sha,tree,setting}=shards[0];
  const rows=input.rec.map(({t,dt},i)=>({t,dt,wheels:shards.map(({id,rows})=>{
    const {P,I,J}=rows[i];
    return {id,P,I,J};
  })}));
  const file=join(out,'reference',key,name+'.json');
  const outputSha256=newJson(file,{schema,name,role:'reference',setting,baseSha,sha,tree,
    inputSha256:input.sha256,wheelOrder,rows});
  console.log(JSON.stringify({name,setting,baseSha,sha,tree,outputSha256,rows:rows.length}));
}
if (process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [action,dir,out,key,name,wheel,...extra]=process.argv.slice(2);
  assert.ok(dir&&out&&name&&Object.hasOwn(settings,key)&&!extra.length);
  if (action==='run') {
    assert.match(wheel,/^[0-3]$/);
    run(dir,out,key,name,Number(wheel));
  } else {
    assert.equal(action,'assemble');
    assert.equal(wheel,undefined);
    assemble(dir,out,key,name);
  }
}
