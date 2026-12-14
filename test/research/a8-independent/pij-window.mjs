// Optional one-axis probe localized to an exactly flushed range.
// The full-history exchange file is not modified or synthesized by this tool.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { decode } from './history.mjs';
import { B,A } from './path.mjs';
import { solveWheel } from './solve.mjs';
import { baseSha,cross,dot,magnitude,readPijHistory,wheelOrder } from './pij-input.mjs';
import { newJson,verifyRow } from './pij.mjs';

const git=(...a)=>execFileSync('git',a,
  {cwd:fileURLToPath(new URL('../../../',import.meta.url)),encoding:'utf8'}).trim();
const [dir,out,name,w,n,q,ct,from0,measure0,end0,anchorFile,...extra]=process.argv.slice(2);
assert.ok(dir&&out&&anchorFile&&!extra.length);
assert.equal(git('status','--porcelain','--untracked-files=all'),'','Use the pinned window tooling');
const wheel=+w,nx=+n,ny=3*nx/8,us=+q,tol=+ct,from=+from0,measure=+measure0,end=+end0;
assert.ok(wheelOrder[wheel]&&Number.isInteger(nx/16)&&nx>=16&&us>0&&tol>0&&from<measure&&measure<end);
const [toolSha,toolTree]=git('rev-parse','HEAD','HEAD^{tree}').split('\n');
const act=readPijHistory(dir,name);
const first=act.rec.findIndex(r=>r.t>=from-1e-12);
const m0=act.rec.findIndex(r=>r.t>=measure-1e-12);
const stop=act.rec.findIndex(r=>r.t>=end-1e-12);
assert.ok(first>=0&&m0>first&&stop>m0);
const frames=act.rec.slice(first,stop).map(r=>decode(r,wheel));
let bound=0;
for (let j=first;j<m0-1;j++) {
  const f=frames[j-first];
  assert.ok(f.U+Math.abs(f.k)*B<0);
  bound+=(-f.U-Math.abs(f.k)*B)*f.dt;
}
// By the preceding interval start even the slowest interior path has
// crossed from +A to -A. Earlier stresses cannot reach measured rays.
assert.ok(bound>2*A,'The requested crop does not flush all prior material');
const cpu=process.cpuUsage(), started=performance.now();
const result=solveWheel(frames,nx,ny,us/1e6,tol,true);
const used=process.cpuUsage(cpu), elapsedMs=performance.now()-started;
const anchor=JSON.parse(readFileSync(anchorFile,'utf8'));
assert.deepEqual([anchor.name,anchor.inputSha256,anchor.wheel,anchor.id],[name,act.sha256,wheel,wheelOrder[wheel]]);
assert.equal(anchor.rows.length,act.rec.length);
const same=[nx,ny,us,tol].every((v,i)=>v===[anchor.nx,anchor.ny,anchor.us,anchor.tol][i]);
const obs={witnessCount:0,maxForceDifference:null,maxAngle:null,traceJ:0,traceArea:0};
const rows=result.rows.slice(m0-first).map((r,i)=>{
  const k=m0+i, prior=anchor.rows[k];
  const {J}=verifyRow(r,frames[k-first],act.rec[k].wheels[wheel].g,tol);
  assert.equal(r.t,prior.t);assert.equal(r.dt,prior.dt);
  const d=J.map((v,j)=>v-prior.J[j]), j=magnitude(d), s0=magnitude(prior.J), s1=magnitude(J);
  const vals={i:k,t:r.t,dt:r.dt,referenceForce:s0/r.dt,probeForce:s1/r.dt,forceDifference:j/r.dt,deltaJ:d};
  if(same) {
    for(const key of ['P','I','W','E','updates','Ndt','areaDt','normal','absResidual','residual'])
      assert.equal(r[key],prior[key]);
    assert.deepEqual(J.map(x=>x===0?0:x),prior.J);
  }
  if(!obs.maxForceDifference||vals.forceDifference>obs.maxForceDifference.forceDifference)
    obs.maxForceDifference=vals;
  if(Math.min(s0,s1)/r.dt>=10){
    const angle=Math.atan2(magnitude(cross(J,prior.J)),dot(J,prior.J))*180/Math.PI;
    obs.witnessCount++;
    if(!obs.maxAngle||angle>obs.maxAngle.degrees)obs.maxAngle={...vals,degrees:angle};
  }
  obs.traceJ+=j;obs.traceArea+=s0;
  return {i:k,...r,J};
});
const part={scope:'flushed-window-only',name,id:wheelOrder[wheel],wheel,baseSha,
  implementation:{sha:anchor.sha,tree:anchor.tree}, tooling:{sha:toolSha,tree:toolTree},
  inputSha256:act.sha256,nx,ny,us,tol,from:frames[0].t,firstMeasured:act.rec[m0].t,
  end:act.rec[stop].t,maxAcrossPatch:2*A,minimumTransitBeforeMeasurement:bound,
  sameGridComparedBitExactly:same,rows,observed:obs,
  runtime:{node:process.version,cpuMs:(used.system+used.user)/1e3,elapsedMs}};
const path=join(out,'window',name+'-w'+wheel+'-'+nx+'-'+us+'us-'+tol+'N.json');
const sha256=newJson(path,part);
const {rows:_,...receipt}=part;
console.log(JSON.stringify({...receipt,rows:rows.length,sha256}));
