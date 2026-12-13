// Standalone material replay on an immutable boundary history.
// All quadrature slots exist, initially unstressed, before time zero.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {point,advance,frozenWheel} from './research/frozen-road-reference.mjs';
const [file,nArg='64',hArg='.000125']=process.argv.slice(2);
const source=readFileSync(file);
const {rec,opts,law}=JSON.parse(source);
assert.ok(opts.fixed&&opts.load==='continuous'&&opts.scheme==='tread'&&law==='none'&&
  (opts.offset??'nominal')==='nominal');
const nx=Number(nArg),ny=nx*3/8,h=Number(hArg),size=nx*ny;
assert.ok(Number.isInteger(nx)&&Number.isInteger(ny)&&nx>=8&&Number.isFinite(h)&&h>0);
const stats={exits:0,cap:0};
const rows=[],series=[];
let visits=0,expected=0;
for(let i=0;i<4;i++){
  const frames=frozenWheel(rec,i,h);
  const points=Array.from({length:size},(_,j)=>point(.15*((j%nx+.5)/nx-.5),.19*((Math.floor(j/nx)+.5)/ny-.5)));
  const log=[];
  for(const [k,arcs] of frames.entries()){
    let M=0;
    for(const {o,z,A,B} of arcs){
      visits++;
      for(const p of points)advance(p,o,z,A,B,stats);
    }
    for(const p of points){M+=p.M;p.M=0;}
    log.push(M/size);
    expected+=rec[k].dt*rec[k].wheels[i].N*1.1;
  }
  const mean=key=>points.reduce((s,p)=>s+p[key],0)/size;
  const P=mean('P'),W=mean('W'),E=mean('E');
  rows.push({P,W,E,defect:W-P-E,I:mean('I'),M:log.reduce((s,x)=>s+x,0)});
  series.push(log);
}
const sum=key=>rows.reduce((s,x)=>s+x[key],0);
const out={hash:createHash('sha256').update(source).digest('hex'),speed:opts.speed,nx,ny,h,frames:rec.length,
  visits,stats,rows,P:sum('P'),M:rows.map(x=>x.M),defect:sum('defect'),capacityGap:expected-sum('I'),series};
assert.ok(stats.cap<1e-8&&Number.isFinite(out.defect)&&out.P>0);
console.log(JSON.stringify(out));
