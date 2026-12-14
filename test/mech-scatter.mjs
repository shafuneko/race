import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';

// Grouping the scatter pass is valid only if every acoustic termination
// consumes exactly one incoming wave and writes its own outgoing delay.
const DSP = mechWorkletMain();
for (const rate of [24000, 48000]) {
  const engine = new DSP(rate);
  for (const [key, make] of Object.entries(MECH)) {
    engine.setPreset(make());
    const nodes = [...engine.scatterValves, ...engine.junctions, ...engine.turbines,
      ...engine.closedEnds, ...engine.openEnds];
    const seen = new Set(nodes);
    assert.equal(nodes.length, engine.nodes.length, key);
    assert.equal(seen.size, nodes.length, key);
    assert.ok(engine.nodes.every(n => seen.has(n)), key);
    const ends = nodes.flatMap(n => n.ports || (n.ups ? [...n.ups, n.down] : [n.port]));
    const writers = new Set();
    for (const {p, end, out} of ends) {
      assert.equal(out, end === 'a' ? p.f : p.b, key);
      assert.ok(!writers.has(out), key + ': overlapping delay writers');
      writers.add(out);
    }
    assert.equal(writers.size, 2 * engine.plist.length, key);
    for (const p of engine.plist) assert.ok(writers.has(p.f) && writers.has(p.b), key);
    for (const n of nodes) n.inj = 1;
    for (let i = 0; i < 129; ++i) engine.tick({ rpm: 3800, load: 0.6, thr: 0.7, cut: 0, boost: 0.4 });
    assert.ok(nodes.every(n => n.inj === 0), key + ': stale injection');
    for (const delay of writers) assert.equal(delay.w, 129, key + ': not one write per sample');
    assert.equal(engine.bad, 0, key);
  }
}
console.log('OK: one scatter pass per node and per delay end, all presets, both rates');
