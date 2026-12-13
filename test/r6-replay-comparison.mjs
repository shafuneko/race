// Compare offline runs only. Match each input recording by SHA-256.
// Keep the signed per-wheel impulse and also the integral of the
// absolute time-series difference, which cannot cancel sign errors.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const [directory,mode='full']=process.argv.slice(2);
assert.ok(['full','pilot'].includes(mode));
const full=mode==='full';
const norm=a=>a.reduce((s,x)=>s+Math.abs(x),0);
function score(q,r){
  const M=q.impulse??q.M,P=q.plastic??q.P;
  assert.ok(M.length===4&&q.series.length===4&&P>0&&r.P>0);
  const delta=M.map((x,i)=>x-r.M[i]);
  let l1=0,total=0;
  for(const [i,w] of q.series.entries()){
    assert.equal(w.length,r.frames);
    assert.ok(Math.abs(w.reduce((a,b)=>a+b,0)-M[i])<1e-8);
    l1+=norm(w.map((x,k)=>x-r.series[i][k]));
    total+=norm(r.series[i]);
  }
  const plastic=Math.abs(P/r.P-1),impulse=norm(delta)/norm(r.M),trace=l1/total;
  assert.ok([plastic,impulse,trace].every(Number.isFinite));
  return {P,M,delta,plastic,impulse,trace};
}
const all=[];
for(const speed of [8,25]){
  const get=name=>JSON.parse(readFileSync(join(directory,name+'.json')));
  const ref=get('R'+speed+(full?'_256c':'_256b'));
  assert.equal(ref.speed,speed);
  assert.ok(ref.frames>=800&&ref.h===(full ? .00003125 : .0000625)&&ref.nx===256&&ref.ny===96);
  function read(name){
    const d=get(name);
    assert.equal(d.hash,ref.hash,'replay histories differ');
    assert.equal(d.speed,speed);
    return d;
  }
  const files=['64','128','256','128b','256b','128c'];
  if(full)files.push('512','256c','128d');
  const refs=Object.fromEntries(files.map(key=>{
    const q=read('R'+speed+'_'+key);
    assert.equal(q.frames,ref.frames);
    assert.equal(q.nx,parseInt(key,10));
    assert.equal(q.ny,q.nx*3/8);
    assert.equal(q.h,.000125/({b:2,c:4,d:8}[key.at(-1)]??1));
    return [key,q];
  }));
  const changes={};
  function pair(a,b,gate){
    const q=score(refs[a],refs[b]);
    changes[a+'-'+b]={...q,gate};
    if(gate)assert.ok(q.plastic<.001&&q.impulse<.001,'independent refinement outside tolerance');
  }
  pair('64','128',false);
  pair('128','256',true);
  pair('128b','256b',true);
  pair('128','128b',false);
  pair('128b','128c',true);
  if(full){
    pair('256','512',true);
    pair('128c','256c',true);
    pair('256b','256c',true);
    pair('128c','128d',true);
  }
  const data={};
  for(const name of ['prod'+speed,'paired'+speed+'_24','inter'+speed,'transverse'+speed,
    ...(full?['paired'+speed+'_32']:[])]){
    const q=read(name);
    assert.equal(q.mode,'aligned');
    assert.ok(Math.abs(q.elapsed-.8)<1e-10);
    for(const o of q.results){
      assert.equal(o.offset,'nominal');
      assert.ok(o.peakCap<1e-8&&o.peakGap<1e-9&&o.peakBalance<1e-9);
      const key=o.layout+'-'+o.nx+'x'+o.ny;
      if(data[key]){
        assert.equal(data[key].plastic,o.plastic);
        assert.deepEqual(data[key].series,o.series);
      }
      data[key]=o;
    }
  }
  const results={};
  for(const [key,o] of Object.entries(data)){
    const n=o.nx*o.ny;
    const control={96:'grid-16x6',192:'grid-24x8',384:'grid-32x12'}[n];
    const tests=[refs['128c'],refs['256b'],ref].map(r=>{
      const a=score(o,r),b=score(data[control],r);
      return {integral:a.plastic<b.plastic&&a.impulse<b.impulse,trace:a.trace<b.trace};
    });
    results[key]={...score(o,ref),control,integral:tests.every(t=>t.integral),timeSeries:tests.every(t=>t.trace)};
  }
  const mixed=[];
  for(const m of [2,4]){
    const q=read('mix'+speed+'_'+m);
    assert.ok(q.nx===16&&q.ny===6&&q.m===m&&q.h===refs['64'].h);
    const rules=Object.fromEntries(q.results.map(o=>[o.name,{...score(o,ref),selection:o.selection,
      capacityGap:o.capacityGap,defect:o.defect}]));
    if(m===4){
      const children=rules.children,r=refs['64'];
      assert.ok(Math.abs(children.P-r.P)<1e-6&&norm(children.M.map((x,i)=>x-r.M[i]))<1e-8);
    }
    mixed.push({m,stats:q.stats,rules});
  }
  all.push({speed,hash:ref.hash,reference:{P:ref.P,M:ref.M,h:ref.h,defect:ref.defect,capacityGap:ref.capacityGap},
    changes,results,mixed});
}
const names=Object.keys(all[0].results);
const improved=names.filter(key=>all.every(q=>q.results[key].integral));
const candidates=improved.filter(key=>all.every(q=>q.results[key].timeSeries));
console.log(JSON.stringify({mode,improved,candidates,all}));
