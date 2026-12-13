// Usage, contract and reproducible commands: docs/r5/A8_QUADRATURE.md.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {recording,sha} from './research/a8-quadrature/contract.mjs';
import {jobs} from './research/a8-quadrature/rules.mjs';
import {replay} from './research/a8-quadrature/replay.mjs';

const [action,...args]=process.argv.slice(2);
const all=jobs();

function git(...args){
  return execFileSync('git',args,{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'}).trim();
}
function provenance(){
  git('diff','--quiet','HEAD','--','test');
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

switch(action){
  case 'jobs':console.log(JSON.stringify(all));break;
  case 'replay':case 'rerun':run();break;
  default:throw Error('expected jobs, replay or rerun');
}
