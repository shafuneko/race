// Usage: node test/r6-a8-independent.mjs <inputs> <output-dir> <F8|F25> <nx> <max-us> [wheel]
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { decode, readHistory } from './research/a8-independent/history.mjs';
import { solveWheel } from './research/a8-independent/solve.mjs';
const [dir,out,name,n,h,only] = process.argv.slice(2);
const nx=Number(n), ny=nx*3/8, us=Number(h);
assert.ok(Number.isInteger(nx/16) && nx>=16 && us>0 && Number.isFinite(us));
const { rec, sha256 }=readHistory(dir,name);
mkdirSync(out, { recursive:true });
const wheels=only===undefined?[0,1,2,3]:[Number(only)];
const P=[], I=[];
for (const wheel of wheels) {
  assert.ok([0,1,2,3].includes(wheel));
  const result=solveWheel(rec.map(r=>decode(r,wheel)),nx,ny,us/1e6);
  const file=join(out,[name,nx,us,wheel].join('_')+'.json');
  const data={ name,sha256,nx,ny,us,wheel,...result };
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify({file, ...result.stats}));
  P.push(result.stats.P); I.push(result.stats.I);
}
console.log(JSON.stringify({name,sha256,nx,ny,us,wheels,P:P.reduce((a,b)=>a+b,0),I}));
