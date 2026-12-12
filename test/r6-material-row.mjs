// Tests independent of the scalar trajectory comparison. Include exact
// face endpoints, reversal, zero tread, two-axis loading and repeated exits.
import assert from 'node:assert/strict';
import {brushPatch} from './research/moving-history-patch.mjs';
import {materialRow,advanceRow} from './research/material-row.mjs';

const patch=(nx,ratio=.75)=>brushPatch({transport:'paths',pressure:'faces',weakening:'cascade',ratio,nx,ny:1});
const stats={steps:0,visits:0,exits:0,cap:0,normalization:0,balance:0,outflow:0,loss:0};
function step(p,h,V,sx,sy,N,dt){
  const o=advanceRow(p,h,V,sx,sy,N,dt);
  stats.steps++;
  stats.visits+=o.visits;stats.exits+=o.exits;
  stats.balance=Math.max(stats.balance,Math.abs(o.balance));
  stats.cap=Math.max(stats.cap,o.capExcess,Math.hypot(...o.F)-p.mu*N);
  stats.outflow=Math.max(stats.outflow,o.outflow);
  stats.loss=Math.min(stats.loss,o.plastic,o.release);
  const {phase,labels}=o.history;
  assert.ok(phase>=0&&phase<=1&&labels.length===p.nx);
  let total=0;
  for(const [i,q] of labels.entries()){
    const pressure=(1-phase)*p.left[i]+phase*p.right[i];
    total+=pressure;
    const cap=N*p.mu*pressure*(p.ratio+(1-p.ratio)*q.z);
    stats.cap=Math.max(stats.cap,Math.hypot(q.x,q.y)-cap);
    assert.ok(q.z>=0&&q.z<=1&&q.w>=0&&q.w<=1);
  }
  stats.normalization=Math.max(stats.normalization,Math.abs(total/p.nx-1));
  return o;
}

const p=patch(8,1),dt=1/512,tread=p.length/(p.nx*dt);
assert.throws(()=>materialRow({...p,ny:2}),/invalid/);
assert.throws(()=>materialRow(p,1.1),/invalid/);
const orig=materialRow(p),before=structuredClone(orig);
assert.throws(()=>advanceRow(p,orig,0,0,0,-1,dt),/invalid/);
const edge=step(p,orig,tread/2,.01,0,3000,dt);
assert.deepEqual(orig,before);
assert.equal(edge.history.phase,1);
assert.equal(edge.exits,0);
assert.equal(edge.history.labels.at(-1).x,0);
const back=step(p,edge.history,-tread/2,0,0,3000,dt);
assert.equal(back.history.phase,.5);
assert.equal(back.exits,0);
const forward=step(p,edge.history,tread,0,0,3000,dt);
assert.equal(forward.exits,1);
assert.equal(forward.history.labels[0].x,0);
assert.equal(forward.history.labels[3].x,edge.history.labels[2].x);
assert.ok(forward.history.labels[3].x>0);
for(const sign of [-1,1]){
  const empty=step(p,edge.history,sign*10*tread,0,0,3000,dt);
  assert.equal(empty.energy,0);
  assert.ok(Math.abs(empty.plastic-edge.energy)<1e-12);
  assert.ok(empty.release<1e-12&&empty.outflow===0);
}
const lost=step(p,edge.history,0,0,0,0,dt);
assert.ok(Math.abs(lost.release-edge.energy)<1e-14&&lost.energy===0&&lost.plastic===0);

// For constant tread in either direction and sub-yield uniform slip,
// stress is stiffness times slip times the age since entry. Compare each
// material point after several full traversals, then stop at fixed load.
for(const sign of [-1,1]){
  const V=sign*10,s=.001,T=.05;
  const o=step(p,materialRow(p,.25),V,s,0,3000,T);
  const h=o.history;
  for(const [i,q] of h.labels.entries()){
    const t=(i+h.phase)/p.nx;
    const age=(sign>0?t:1-t)*p.length/Math.abs(V);
    const cap=p.mu*3000*((1-h.phase)*p.left[i]+h.phase*p.right[i]);
    assert.ok(p.kx*s*age<cap);
    assert.ok(Math.abs(q.x-p.kx*s*age)<1e-10);
  }
  const hold=step(p,h,0,0,0,3000,.1);
  assert.equal(hold.energy,o.energy);
  assert.equal(hold.plastic,0);
}

let seed=4012;
const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
for(const n of [2,7,16,32]){
  const b=patch(n);
  let h=materialRow(b);
  for(let i=0;i<500;i++){
    const V=i%11?160*rand()-80:0,N=i%17?9600*rand():0;
    const o=step(b,h,V,10*rand()-5,10*rand()-5,N,10**(-5+3*rand()));
    h=o.history;
  }
}
console.log(JSON.stringify(stats));
assert.ok(stats.cap<1e-8&&stats.balance<1e-9&&stats.loss>=-1e-10&&
  stats.outflow===0&&stats.normalization<1e-12);
