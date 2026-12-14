import assert from 'node:assert/strict';
import { LAYOUTS, Track } from '../src/sim/track.js';
import { woodlandCover } from '../src/game/sugo-woodland.js';
import { suzukaWoodland, suzukaWoodlandProbability, suzukaRidge, suzukaRidgeFacet } from '../src/game/suzuka-woodland.js';

const t = new Track(LAYOUTS.suzuka);
const rand = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let n = seed;
  n = Math.imul(n ^ (n >>> 15), n | 1);
  n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
};
const nearest = (x,z) => {
  let best = Infinity, i = 0;
  for(let j=0; j<t.N; j++) {
    const dd = (x-t.x[j])**2 + (z-t.z[j])**2;
    if(dd<best){best=dd;i=j;}
  }
  return {i, s:i*t.ds, d:(x-t.x[i])*t.lx[i]+(z-t.z[i])*t.lz[i]};
};
const isPaddock = (s,pad) => Math.abs(s - t.layout.startS) < 140 + pad;
const sample = (n) => suzukaWoodland(t,n,rand(5),nearest,isPaddock,()=>18);
const groups=sample(900), trees=groups.flat();
assert.deepEqual(groups,sample(900));
assert.equal(trees.length,900);
assert.ok(groups.every(g=>g.length>80));
const meanCover=trees.reduce((sum,[x,,z])=>sum+woodlandCover(x,z),0)/trees.length;
assert.ok(meanCover>.57, 'trees favor real contiguous mask islands');
for(const [x,y,z,h,,w] of trees) {
  assert.equal(y,17.8);
  assert.ok(h>7&&h<21&&w>.4&&w<.9);
  const q=nearest(x,z);
  assert.ok(!isPaddock(q.s,20)||Math.abs(q.d)>=80);
  for(let i=0;i<t.N;i+=4) {
    const dx=x-t.x[i], dz=z-t.z[i], side=dx*t.lx[i]+dz*t.lz[i];
    const r=(side>=0?t.wallL[i]:t.wallR[i])+9;
    assert.ok(dx*dx+dz*dz>=r*r,'clear both decks, not just nearest surface');
  }
}
let minSpacing=Infinity;
for(let i=0;i<trees.length;i++) for(let j=i+1;j<trees.length;j++)
  minSpacing=Math.min(minSpacing,Math.hypot(trees[i][0]-trees[j][0],trees[i][2]-trees[j][2]));
assert.ok(minSpacing>=4.2);
assert.equal(suzukaWoodlandProbability(.2,130),.025);
assert.ok(suzukaWoodlandProbability(.8,160)>.95);
const phase=[1,2,3,4];
for(const near of [false,true]){
  const height=Array.from({length:360},(_,i)=>suzukaRidge(i/360,near,phase));
  assert.ok(height.every(h=>h>=.12&&h<1.4));
  assert.ok(Math.abs(suzukaRidge(0,near,phase)-suzukaRidge(1,near,phase))<1e-14);
  assert.ok(height.slice(140,220).reduce((a,b)=>a+b,0)>height.slice(0,80).reduce((a,b)=>a+b,0)*1.6);
}
assert.ok(Math.abs(suzukaRidgeFacet(0,phase)-suzukaRidgeFacet(2*Math.PI,phase))<1e-15);
console.log('Full Suzuka: bounded deterministic groves, spacing, open paddock, both crossover decks, closed westward ridgelines', {meanCover,minSpacing});
