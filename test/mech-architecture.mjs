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
const fa = MECH.F4_NA(), faEngine = new Engine(24000);
faEngine.setPreset(fa);
assert.deepEqual(fa.order,[1,3,2,4]);
close(Math.abs(faEngine.fire[0] - faEngine.fire[1]), 360);
close(Math.abs(faEngine.fire[2] - faEngine.fire[3]), 360);
const tails = fa.topo.nodes.filter(n => n.t === 'open');
assert.deepEqual(tails.map(n => n.pan),[-0.6,0.6]);
assert.deepEqual(tails.map(n => n.at[0]),['Mt0','Mt1']);
assert.deepEqual(fa.topo.nodes.find(n=>n.name==='mufOut').ports,[['Mm2','b'],['Mt0','a'],['Mt1','a']]);
close(fa.topo.pipes.Mt0.d ** 2 + fa.topo.pipes.Mt1.d ** 2, 0.06 ** 2);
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
// Check the actual solver against both original implicit equations. Exercise
// boost, spool and release rather than only a zero-flow equilibrium.
const incoming = pe => pe.end === 'a' ? pe.p.inA : pe.p.inB;
const dt = 1 / e.sr;
let forward = false, reverse = false;
for (let i = 0; i < 4800; i++) {
  const oldPV = e.turbines.map(n => n.pv);
  const thr = i < 3600 ? i / 3600 : 0;
  e.tick({ rpm: 950 + 5700 * i / 4800, load: thr, thr, cut: 0, boost: thr * 0.8 });
  const pBack = 101325 * (1 + 0.04 * e.s.load);
  const density = T => pBack / (287 * T), speed = T => Math.sqrt(1.4 * 287 * T);
  const rU = density(e.T.p), zU = rU * speed(e.T.p);
  for (const [j, n] of e.turbines.entries()) {
    const Td = e.T[n.down.p.zone], zD = density(Td) * speed(Td) / n.down.p.A;
    const eff = 0.7 * (n.At + n.Awg * e.tc.wg), a = 0.5 * rU / (eff * eff);
    const Qin = n.ups.reduce((sum, pe) => sum + pe.p.A * (2 * incoming(pe) - n.pv) / zU, 0);
    assert.ok(Math.abs(n.pv - oldPV[j] - 1.4 * pBack * dt * (Qin - n.q) / n.Vv) < 1e-6, 'volute pressure balance');
    assert.ok(Math.abs(n.pv - 2 * incoming(n.down) - zD * n.q - a * n.q * Math.abs(n.q)) < 1e-6, 'nozzle pressure balance');
    forward ||= n.q > 1e-6; reverse ||= n.q < -1e-6;
  }
}
assert.ok(forward && reverse, 'sample both directions of acoustic flow');
const ls = MECH.V8_CROSS();
assert.deepEqual(ls.order, [1,8,7,2,6,5,4,3]);
close(ls.bore, 0.10325);
close(ls.stroke, 0.092);
console.log('OK: all', Object.keys(MECH).length, 'mechanical topologies, 4-stroke/Wankel geometry, LS3 dimensions and 720S paired scroll paths');
