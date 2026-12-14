// Same existing material update, preserved exact per-label states. Snapshot
// only between accepted intervals. V8 binary preserves e.g. signed zero; a
// resume never adds points, interpolates a material state, or replays a prefix.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {serialize,deserialize} from 'node:v8';
import {sha,contract} from './contract.mjs';
import {initial} from './rules.mjs';
import {grid3MaterialAdvance} from './replay.mjs';

const stem=at=>String(at).padStart(4,'0')+'.v8.gz';
export function solveGrid(tape,setting,code,{checkpoint=null,every=48,stop=tape.rec.length,progress=false}={}){
  const start=initial(tape.meta.speed,setting);
  const m=contract.material;
  for(const p of start.patches){
    for(const k of ['length','width','kx','ky','mu','weakening','ratio','pressure'])assert.equal(p[k],m[k]);
    assert.equal(p.carcass.offset,m.offset,'same physical patch lever');
  }
  const s={...setting,pointsSha256:sha(JSON.stringify([start.h[0].X,start.h[0].Y]))};
  const lineage={code,settings:s,input:tape.meta.inputSha256,name:tape.name,format:'a8-grid3-checkpoint-v1'};
  let h=start.h,frames=[],totals={P:0,I:[0,0,0,0],J:Array.from({length:4},()=>[0,0,0]),segments:0,exits:0},at=0;
  const kept=[];
  if(checkpoint){
    mkdirSync(checkpoint,{recursive:true});
    const known=readdirSync(checkpoint).filter(n=>/^[0-9]{4}\.v8\.gz$/.test(n)&&existsSync(join(checkpoint,n+'.sha256'))).sort();
    const last=known.at(-1);
    if(last){
      const bytes=readFileSync(join(checkpoint,last)),digest=readFileSync(join(checkpoint,last+'.sha256'),'utf8').trim();
      assert.equal(sha(bytes),digest,'resumed checkpoint digest');
      const x=deserialize(gunzipSync(bytes));
      assert.deepEqual(x.lineage,lineage,'checkpoint from exact input, implementation and configuration only');
      assert.equal(stem(x.at),last);assert.equal(x.frames.length,x.at);assert.equal(x.h.length,4);
      for(const [i,f] of x.frames.entries()){
        assert.equal(f.t,tape.rec[i].t);assert.equal(f.dt,tape.rec[i].dt);assert.equal(f.wheels.length,4);
      }
      ({at,h,frames,totals}=x);
      kept.push({at,digest,resumed:true});
    }
  }
  assert.ok(Number.isSafeInteger(stop)&&stop>0&&stop<=tape.rec.length&&at<=stop);
  assert.ok(Number.isSafeInteger(every)&&every>0);
  function persist(){
    const bytes=gzipSync(serialize({lineage,at,h,frames,totals}),{level:3}), name=stem(at),x=join(checkpoint,name);
    const digest=sha(bytes),temp=x+'.'+process.pid+'.tmp';
    assert.ok(!existsSync(x+'.sha256'),'never overwrite completed snapshot');
    writeFileSync(temp,bytes,{flag:'wx'});
    renameSync(temp,x);writeFileSync(x+'.sha256',digest+'\n',{flag:'wx'});
    kept.push({at,digest});
    if(progress)console.error(JSON.stringify({history:tape.name,setting:setting.id,frame:at,of:tape.rec.length,sha256:digest}));
  }
  for(;at<stop;){
    const {t,dt,wheels,mid}=tape.rec[at];
    const f={t,dt,wheels:[]};frames.push(f);
    for(const [i,wheel] of wheels.entries()){
      const {next,values:v}=grid3MaterialAdvance(start.patches[i],h[i],wheel,mid,dt,undefined);
      h[i]=next;f.wheels.push(v);
      totals.P+=v.P;totals.I[i]+=v.I;
      for(let j=0;j<3;j++)totals.J[i][j]+=v.J[j];
      totals.segments+=v.segments;totals.exits+=v.exits;
    }
    at++;
    if(checkpoint&&at<tape.rec.length&&(at%every===0||at===stop))persist();
  }
  tape.check();
  return {log:{meta:tape.meta,settings:s,settingsSha256:sha(JSON.stringify(s)),frames,totals},kept};
}
