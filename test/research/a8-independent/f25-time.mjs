// Fixed single-wheel offline continuation. Does not modify the previous CLI.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { deserialize,serialize } from 'node:v8';
import { fileURLToPath } from 'node:url';
import { decode } from './history.mjs';
import { solveWheel } from './solve.mjs';
import { newJson,verifyRow } from './pij.mjs';
import { readPijHistory,sha256 } from './pij-input.mjs';

export const settings=Object.freeze({
  t3p90625:[256,96,3.90625,.01],t1p953125:[256,96,1.953125,.01],
  s512t7p8125:[512,192,7.8125,.01],cap2p5t7p8125:[256,96,7.8125,.0025],
  replayAnchor:[256,96,15.625,.01],
  s512t3p90625:[512,192,3.90625,.01],s1024t7p8125:[1024,384,7.8125,.01],
  cap2p5t3p90625:[256,96,3.90625,.0025],
});
const git=(...args)=>execFileSync('git',args,{cwd:fileURLToPath(new URL('../../../',import.meta.url)),encoding:'utf8'}).trim();
function run(dir,out,setting){
  const mode=settings[setting]; assert.ok(mode);
  assert.equal(git('status','--porcelain','--untracked-files=all'),'','Pin a clean F25 computation revision');
  const [sha,tree]=git('rev-parse','HEAD','HEAD^{tree}').split('\n');
  const [nx,ny,us,tol]=mode;
  const series=readPijHistory(dir,'F25');
  const wheel=2,id='rear+x', inputSha256=series.sha256, name=series.name;
  const schema='r5-a8-f25-time-v1', file=join(out,setting+'.json'), checkpoint=join(out,setting+'.checkpoint.bin');
  mkdirSync(out,{recursive:true});
  assert.ok(!existsSync(file),'Do not overwrite sealed data');
  const meta={schema,name,wheel,id,axis:setting,nx,ny,us,tol,inputSha256,sha,tree};
  const f=series.rec.map(r=>decode(r,wheel));
  let resume,priorAttempt=null;
  if(existsSync(checkpoint)){
    const z=deserialize(readFileSync(checkpoint));
    assert.deepEqual(z.meta,meta);
    resume=z.state;priorAttempt=z.attempt;
    assert.ok(resume.frame<801&&resume.frame%50===0);
  }
  const began=new Date().toISOString(), timingStart=performance.now(), startCpu=process.cpuUsage();
  const checkpointedFrames=[], attempt=process.pid+'@'+began;
  function save(state){
    const p=checkpoint+'.pending-'+process.pid;
    const used=process.cpuUsage(startCpu), cpuMs=(used.user+used.system)/1000;
    const progress={attempt,frame:state.frame,utc:new Date().toISOString(),elapsedMs:performance.now()-timingStart,cpuMs};
    const b=serialize({meta,attempt,progress,state});
    writeFileSync(p,b,{flag:'wx'});
    renameSync(p,checkpoint);
    checkpointedFrames.push(state.frame);
    console.log(JSON.stringify({event:'birth-checkpoint',setting,size:b.length,sha256:sha256(b),...progress}));
  }
  console.log(JSON.stringify({event:'start',...meta,began,node:process.version,attempt,priorAttempt,resumedFrame:resume?.frame??0}));
  const data=solveWheel(f,nx,ny,us/1e6,tol,true,{checkpoint:save,resume});
  const used=process.cpuUsage(startCpu);
  const runtime={node:process.version,platform:process.platform,arch:process.arch,
    startUTC:began,endUTC:new Date().toISOString(),elapsedMs:performance.now()-timingStart,
    cpuMs:(used.user+used.system)/1000,maxRssKiB:process.resourceUsage().maxRSS,
    attempt,priorAttempt,resumedFrame:resume?.frame??0,checkpointedFrames};
  const rows=data.rows.map((q,i)=>{
    const {J}=verifyRow(q,f[i],series.rec[i].wheels[wheel].g,tol);
    return {...q,J};
  });
  const outputSha256=newJson(file,{...meta,...data,rows,runtime});
  console.log(JSON.stringify({event:'sealed',...meta,file,outputSha256,runtime,capacity:data.capacity,stats:data.stats}));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const [dir,out,setting,...other]=process.argv.slice(2);
  assert.ok(dir&&out&&setting&&other.length===0);
  run(dir,out,setting);
}
