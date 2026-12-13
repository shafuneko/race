// Additional offline capacity mode. Legacy test/r6-a8-independent.mjs is unchanged.
// Usage: node test/research/a8-independent/capacity-replay.mjs <inputs> <out> <F8|F25> <nx> <step-us> <tol-N> [wheel]
import assert from 'node:assert/strict';
import { writeFileSync,mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { decode,readHistory } from './history.mjs';
import { solveWheel } from './solve.mjs';
const [inDir,out,name,n,h,e,only] = process.argv.slice(2);
const nx=Number(n), ny=nx*3/8, us=Number(h), tol=Number(e);
assert.ok(Number.isInteger(nx/16) && nx>=16 && [us,tol].every(v=>Number.isFinite(v) && v>0));
assert.ok(['F8','F25'].includes(name));
const { rec, sha256 }=readHistory(inDir,name);
mkdirSync(out,{recursive:true});
for (const wheel of only===undefined?[0,1,2,3]:[Number(only)]) {
  assert.ok(Number.isInteger(wheel) && wheel>=0 && wheel<4);
  const frames=rec.map(r=>decode(r,wheel)), before=performance.now(), cpu=process.cpuUsage();
  const got=solveWheel(frames,nx,ny,us/1e6,tol);
  const elapsedMs=performance.now()-before, used=process.cpuUsage(cpu);
  assert.ok(got.stats.P>=0 && got.stats.excessN<1e-7);
  const file=join(out,[name,nx,us,tol,wheel].join('_')+'.json');
  writeFileSync(file,JSON.stringify({name,sha256,nx,ny,us,tol,wheel,...got})+'\n',{flag:'wx'});
  console.log(JSON.stringify({name,nx,us,tol,wheel,elapsedMs,cpuMs:(used.user+used.system)/1e3,...got.capacity,...got.stats}));
}
