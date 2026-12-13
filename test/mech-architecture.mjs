import assert from 'node:assert/strict';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
const Engine = mechWorkletMain();
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' != ' + b);
for (const [name, preset] of Object.entries(MECH)) {
  const p = preset(), e = new Engine(24000);
  e.setPreset(p);
  assert.equal(new Set(e.fire).size, p.cyl, name + ': chamber events must be unique');
  const checkPorts = (topo) => {
    assert.deepEqual(topo.ports.flat().sort((a,b) => a-b), Array.from({length:p.cyl},(_,i)=>i+1),
      name + ': each chamber must have one path on this side');
  };
  checkPorts(p.topo);
  checkPorts(p.itopo);
  const sorted = Array.from(e.fire).sort((a,b)=>a-b);
  for (let j = 1; j < sorted.length; j++) close(sorted[j] - sorted[j-1], p.cycle / p.cyl);
  const stroke = p.rotary ? 270 : 180;
  close(e.volumeAt(0), e.Vc);
  close(e.volumeAt(stroke), e.Vc + e.Vd);
  close(e.volumeAt(stroke * 2), e.Vc);
  close(e.volumeAt(stroke * 3), e.Vc + e.Vd);
  close(e.volumeAt(stroke * 4), e.Vc);
}
const m = MECH.V8_FLAT_TT(), e = new Engine(24000);
e.setPreset(m);
assert.equal(e.turbines.length, 4, 'two independent acoustic scrolls per turbo');
for (const bank of ['L', 'R']) {
  const collect = (j) => m.topo.nodes.find(n => n.t === 'junc' && n.ports.some(([id, end]) => id === 'c' + bank + j && end === 'a'));
  const cyls = [0,1].map(j => collect(j).ports.filter(([id])=>id.startsWith('h')).map(([id])=>+id.slice(1)));
  for (const [a,b] of cyls) close(Math.abs(e.fire[a] - e.fire[b]), 360);
  const exit = m.topo.nodes.find(n => n.t === 'junc' && n.ports.some(([id, end]) => id === 'd' + bank && end === 'a'));
  assert.deepEqual(exit.ports.filter(([,end])=>end==='b').map(([id])=>id), ['o'+bank+'0', 'o'+bank+'1']);
}
const ls = MECH.V8_CROSS();
assert.deepEqual(ls.order, [1,8,7,2,6,5,4,3]);
close(ls.bore, 0.10325);
close(ls.stroke, 0.092);
console.log('OK: all', Object.keys(MECH).length, 'mechanical topologies, 4-stroke/Wankel geometry, LS3 dimensions and 720S paired scroll paths');
