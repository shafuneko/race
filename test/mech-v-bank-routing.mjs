import assert from 'node:assert/strict';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';

const Engine = mechWorkletMain(), e = new Engine(24000);
const jun = (topo, id) => topo.nodes.find(n => n.t === 'junc' && n.ports.some(([pipe,end]) => pipe === id && end === 'a'));
const parents = (n) => n.ports.filter(([,end]) => end === 'b').map(([pipe]) => pipe);
const phases = (ids) => ids.map(id => e.fire[+id.slice(1)]);
const gaps = (v) => [...v].sort((a,b) => a-b).map((x,i,s) => ((s[(i+1)%s.length]-x+720)%720)).sort((a,b)=>a-b);
const source = key => { const p=MECH[key](); e.setPreset(p); return p; };

const cx = source('V8_CROSS');
for (const bank of ['L','R']) assert.deepEqual(gaps(phases(parents(jun(cx.topo, 'c'+bank)))), [90,180,180,270]);
assert.ok((cx.topo.pipes.hb.d/cx.topo.pipes.sL1.d)**2 < .25);
assert.equal(MECH.V8_CROSS_REACT().topo.pipes.hb.d, .05, 'leave the other listening variants unchanged');
assert.ok(!MECH.V8_CROSS_X().topo.pipes.hb);

const flat = source('V8_FLAT');
for (const bank of ['L','R']) {
  const groups = parents(jun(flat.topo,'c'+bank));
  const all = groups.flatMap(id => parents(jun(flat.topo,id)));
  assert.deepEqual(gaps(phases(all)), [180,180,180,180]);
  for (const id of groups) assert.deepEqual(gaps(phases(parents(jun(flat.topo,id)))), [360,360]);
}
assert.equal(flat.itopo.nodes.filter(n=>n.t==='valve').length,8);
for(const [i,side] of ['0','1'].entries()){
  assert.deepEqual(parents(jun(flat.itopo,'pl'+side)),Array.from({length:4},(_,n)=>'r'+(i*4+n)));
  assert.equal(flat.itopo.pipes['th'+side].throttle,true);
}

const ten = source('V10');
for (const bank of ['L','R']) assert.deepEqual(gaps(phases(parents(jun(ten.topo,'c'+bank)))), Array(5).fill(144));
assert.equal(jun(ten.topo,'c').name,'rearCanEntry');
assert.ok(ten.topo.pipes.c.L < ten.topo.pipes.cL.L / 5);
assert.equal(ten.mvalve.rpm,3000);
assert.deepEqual(parents(jun(ten.itopo,'sn')),['pl0','pl1']);
assert.equal(Object.values(ten.itopo.pipes).filter(pipe=>pipe.throttle).length,10);
assert.equal(new Set(ten.topo.nodes.filter(n=>n.t==='open').map(n=>ten.topo.pipes[n.at[0]].L)).size,3);

const twelve = source('V12');
for (const bank of ['L','R']) {
  const groups=parents(jun(twelve.topo,'c'+bank));
  const all=groups.flatMap(id=>parents(jun(twelve.topo,id)));
  assert.deepEqual(gaps(phases(all)),Array(6).fill(120));
  for (const id of groups) assert.deepEqual(gaps(phases(parents(jun(twelve.topo,id)))),[240,240,240]);
  const folded=groups.map(id=>twelve.topo.pipes[id].L);
  assert.notEqual(folded[0],folded[1]);
}
assert.equal(Object.values(twelve.itopo.pipes).filter(pipe=>pipe.throttle).length,2);
assert.equal(twelve.itopo.pipes.r0.L,twelve.itopo.pipes.r6.L);
assert.notEqual(twelve.itopo.pipes.r0.L,twelve.itopo.pipes.r3.L);
console.log('OK: cross-plane bank/H cadence, flat-plane pairs, V10 routing/ITBs, and V12 even trios/twin throttles');
