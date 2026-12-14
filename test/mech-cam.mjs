import assert from 'node:assert/strict';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';

const Engine = new Function('return (' + mechWorkletMain.toString() + ')();')();
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' != ' + y);
assert.deepEqual(Object.keys(MECH).filter(k => MECH[k]().dualVvt).sort(), ['F4_NA', 'V8_FLAT_TT']);
assert.equal(MECH.I4_TURBO().vvt, undefined);
assert.equal(MECH.F4_EJ().vvt.idleRetard, 30);
const fa = MECH.F4_NA();
assert.deepEqual([fa.ivo, fa.ivc, fa.evo, fa.evc], [384, 639, 98, 350]);

for (const key of ['F4_NA', 'V8_FLAT_TT']) for (const sr of [48000, 24000, 44100, 22050]) {
  const p = { ...MECH[key](), crankFluct: false, redline: key === 'F4_NA' ? 7400 : 8100 };
  assert.equal(p.vvt, undefined, 'no second intake correction');
  const e = new Engine(sr);
  e.setPreset(p);
  const cam = e.camLo;
  // A test seek must also rebase the other cylinders' event histories.
  const position = angle => {
    e.theta = angle;
    e.cyl.forEach((c, i) => { c.prevTh = (angle - e.fire[i] + 720) % 720; c.unb = 0; });
  };
  const settle = (rpmN, load) => {
    for (let i = 0; i < 1000; ++i) e.phaseCams(p.dualVvt, rpmN, load, 0.005);
    close(cam.ivc - cam.ivo, p.ivc - p.ivo);
    close(cam.evc - cam.evo, p.evc - p.evo);
    if (key === 'F4_NA') {
      assert.ok(cam.ivo >= 316 && cam.ivo <= 384 && cam.ivc >= 571 && cam.ivc <= 639);
      assert.ok(cam.evo >= 98 && cam.evo <= 153 && cam.evc >= 350 && cam.evc <= 405);
    } else {
      assert.ok(cam.ivo >= p.ivo - 30 && cam.ivo <= p.ivo && cam.evo >= p.evo && cam.evo <= p.evo + 6);
    }
    return { ...cam };
  };
  const idle = settle(0.1, 0.08);
  assert.ok(idle.evc <= idle.ivo);
  const cruise = settle(0.35, 0.3), mid = settle(0.45, 0.55), high = settle(0.98, 1);
  assert.ok(idle.ivc > cruise.ivc && cruise.ivc > mid.ivc && high.ivc > mid.ivc);
  assert.ok(idle.evo < cruise.evo && cruise.evo < mid.evo && high.evo < mid.evo);
  assert.ok(mid.evc > mid.ivo);
  // Put the previous sample between the old and new threshold. A detector
  // testing both angles against only today's threshold will miss or repeat.
  for (const edge of ['evo', 'ivc']) for (const hit of [true, false]) {
    const fromMid = (edge === 'evo') === hit;
    settle(0.35, fromMid ? 0.55 : 0);
    const cy = e.cyl[0], load = fromMid ? 0 : 0.55;
    position(cam[edge] + (hit ? -1 : 1) * 1e-5);
    Object.assign(e.s, { rpm: 2300, load, thr: 0.5, cut: 0 });
    cy.mTrap = -1;
    cy.unb = 1;
    e.ov.rate = 1e6; // deterministic eligibility probe, not a production rate
    let pops = 0;
    e.afterfire = () => { pops++; };
    const tick = () => e.tick({ rpm: 2300, load, thr: 0.5, cut: 0 });
    tick();
    if (edge === 'evo') {
      assert.equal(pops, Number(hit));
      close(cy.Aex, p.exValveArea * e.open(cy.prevTh, cam.evo, cam.evc));
      assert.ok(cy.Aex > 0 && Math.abs(cy.dm) > 0);
    } else {
      assert.equal(cy.mTrap > 0, hit);
      assert.equal(cy.aIn, 0);
    }
    tick();
    assert.equal(pops, Number(edge === 'evo' && hit));
  }
  // Neither wrap nor zero shaft speed crosses IVC/EVO.
  for (const rpm of [2300, 0]) {
    const cy = e.cyl[0];
    position(rpm ? 719.99 : 102);
    cy.mTrap = -1;
    cy.unb = 1;
    e.s.rpm = rpm;
    e.afterfire = () => assert.fail('spurious afterfire');
    e.tick({ rpm, load: 0.6, thr: 0.6, cut: 1 });
    assert.equal(cy.mTrap, -1);
  }
  e.setPreset(p);
  close(e.camLo.evo, idle.evo);
  close(e.camLo.ivc, idle.ivc);
}
console.log('PASS: dual cam bounds, operating direction, charge trapping and phased blowdown/afterfire at 48/44.1 kHz full/lite');
