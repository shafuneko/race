// Usage, contract and reproducible commands: docs/r5/A8_QUADRATURE.md.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {recording,sha,base} from './research/a8-quadrature/contract.mjs';
import {jobs} from './research/a8-quadrature/rules.mjs';
import {replay} from './research/a8-quadrature/replay.mjs';
import {audit,load} from './research/a8-quadrature/audit.mjs';
import {compare,reference} from './research/a8-quadrature/compare.mjs';
import {checks} from './research/a8-quadrature/checks.mjs';
import {phase2} from './research/a8-quadrature/phase2.mjs';
import {phase2Checks} from './research/a8-quadrature/phase2-checks.mjs';
import {grid3} from './research/a8-quadrature/grid3-run.mjs';
import {grid3Check} from './research/a8-quadrature/grid3-checks.mjs';
import {grid3Compare} from './research/a8-quadrature/grid3-reference-compare.mjs';
import {referenceGateCheck} from './research/a8-quadrature/grid3-reference-checks.mjs';

const [action,...args]=process.argv.slice(2);
const all=jobs();

function git(...args){
  return execFileSync('git',args,{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'}).trim();
}
function provenance(){
  git('diff','--quiet','HEAD','--','test');
  assert.equal(git('rev-parse',base.sha+'^{tree}'),base.tree,'wrong research base');
  git('diff','--quiet',base.sha,'HEAD','--','test',':!test/r6-a8-quadrature.mjs',':!test/research/a8-quadrature');
  return {sha:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),node:process.version,
    platform:process.platform,arch:process.arch};
}

function run(){
  const [directory,target,speed,selected]=args;
  assert.ok(args.length===3||args.length===4);
  const source=recording(directory,Number(speed));
  const code=provenance();
  const groups=selected?[all[selected]]:Object.values(all);
  mkdirSync(target,{recursive:true});
  for(const group of groups){
    assert.ok(group,'unknown job');
    for(const log of replay(source,group)){
      const {settings,settingsSha256,meta,totals}=log;
      const name='F'+speed+'-'+settings.id;
      const path=join(target,name),raw=Buffer.from(JSON.stringify(log)+'\n');
      const receipt={name,code,settings,settingsSha256,inputSha256:meta.inputSha256,
        frames:log.frames.length,totals,rawSha256:sha(raw)};
      if(action==='replay'){
        writeFileSync(path+'.json.gz',gzipSync(raw),{flag:'wx'});
        writeFileSync(path+'.receipt.json',JSON.stringify(receipt)+'\n',{flag:'wx'});
      }else{
        const original=JSON.parse(readFileSync(path+'.receipt.json'));
        assert.equal(receipt.rawSha256,original.rawSha256,name+' rerun SHA-256');
        assert.deepEqual(receipt.settings,original.settings);
        assert.ok(raw.equals(gunzipSync(readFileSync(path+'.json.gz'))),name+' rerun bytes');
      }
      console.log(JSON.stringify({action,...receipt}));
    }
  }
}

// The experiment executed at A. New bookkeeping readers can verify and
// assemble A's exact data without running or re-stamping a solver.
function frozenPhase3(){
  const [kind,...rest]=args;
  assert.ok(kind==='seal'||kind==='direction','phase3-frozen <seal|direction> ...; read-only with respect to candidate outputs');
  const live=provenance();
  const sha='d361d27de5572c7813a10eeac6fe544bfa05d746',tree='0a89d6a5fbdaaee720bbc706e529184afdc88a97';
  assert.equal(git('rev-parse',sha+'^{tree}'),tree,'actual frozen execution object');
  git('diff','--quiet',sha,live.sha,'--',...['grid3-resume','grid3-protocol','grid3-analysis','replay','rules','contract']
    .map(n=>'test/research/a8-quadrature/'+n+'.mjs'));
  return grid3('phase3-'+kind,rest,{...live,sha,tree});
}

switch(action){
  case 'jobs':console.log(JSON.stringify(all));break;
  case 'replay':case 'rerun':run();break;
  case 'check':console.log(JSON.stringify(checks()));break;
  case 'audit':{
    assert.equal(args.length,4);
    const [source,target,baseline,speed]=args;
    console.log(JSON.stringify(audit(source,target,baseline,Number(speed),all)));
    break;
  }
  case 'compare':{
    assert.equal(args.length,5);
    const [stem,file,hash,commit,tree]=args;
    const {log,receipt}=load(stem);
    const ref=reference(readFileSync(file),hash,commit,tree);
    console.log(JSON.stringify({candidate:receipt,reference:{hash,commit,tree},...compare(log,ref)}));
    break;
  }
  case 'phase2-check':{
    assert.equal(args.length,1,'phase2-check <pinned-handoff>');
    console.log(JSON.stringify(phase2Checks(args[0])));
    break;
  }
  case 'phase2':console.log(JSON.stringify(phase2(args,provenance())));break;
  case 'phase3-check':{assert.equal(args.length,1);console.log(JSON.stringify(grid3Check(args[0])));break;}
  case 'phase3-reference-check':{
    assert.equal(args.length,0);console.log(JSON.stringify(referenceGateCheck()));break;
  }
  case 'phase3-compare':console.log(JSON.stringify(grid3Compare(args,provenance())));break;
  case 'phase3-frozen':console.log(JSON.stringify(frozenPhase3()));break;
  case 'phase3-jobs':console.log(JSON.stringify(grid3(action,args)));break;
  case 'phase3-run':case 'phase3-direction':case 'phase3-seal':
    console.log(JSON.stringify(grid3(action,args,provenance())));break;
  default:throw Error('expected jobs, replay, rerun, check, audit, compare, phase2-check, phase2, phase3-check, phase3-jobs, phase3-run, phase3-direction, phase3-seal, phase3-frozen, phase3-reference-check or phase3-compare');
}
