// Engines as built: gas-cycle data from the game's presets, exhaust layout rebuilt per engine type.
import { ENGINE_SOUNDS as S } from './presets.js';
import { kazeAPath } from './kaze-a-paths.js';

function net() {
  const pipes = {}, nodes = [];
  const b = {
    pipes, nodes,
    pipe(id, L, d, zone = 'p', x = {}) { pipes[id] = { L, d, zone, ...x }; return id; },
    // one primary per exhaust port, valve node at its head
    headers(lens, d) { lens.forEach((L, j) => { b.pipe('h' + j, L, d, 'p'); nodes.push({ t: 'valve', at: ['h' + j, 'a'] }); }); },
    join(ins, out, name) { nodes.push({ t: 'junc', name, ports: [...ins.map((i) => [i, 'b']), [out, 'a']] }); return out; },
    split(inp, outs, name) {
      const n = { t: 'junc', name, ports: [[inp, 'b'], ...outs.map((o) => [o, 'a'])] };
      nodes.push(n); return n;
    },
    tails(p, from, pans, td, len = 0.55, name, mufflerOutlet = false) {   // one or more tailpipes leaving `from`, each radiating at its pan (-1 left .. +1 right)
      const ids = pans.map((_, k) => b.pipe(p + 't' + (pans.length > 1 ? k : ''), len, td, 't', { loss: 0.1 }));
      const n = b.split(from, ids, name);
      if (mufflerOutlet) n.afterfireSite = 'out';
      ids.forEach((id, k) => nodes.push({ t: 'open', at: [id, 'b'], pan: pans[k] }));
    },
    // mufflers. reactive: 2 chambers + connecting tube + quarter-wave side resonator (cancels its own band)
    //           straight: perforated straight-through core in packing (no area step, HF absorbed)
    //           sport: one wide chamber, as in firing-order's cars
    //           valved: reactive path always, plus a bypass whose valve opens at high rpm / load, both into one chamber
    reactive(p, inp, o, nm) {
      b.pipe(p + 'm1', 0.22, o.cd ?? 0.16, 't', { loss: 0.3, fc: 2800 }); b.pipe(p + 'tu', 0.2, o.td * 0.8, 't', { loss: 0.2 });
      b.pipe(p + 'm2', 0.26, o.cd ?? 0.16, 't', { loss: 0.3, fc: 2800 });
      // Helmholtz side resonator (neck + closed volume) tuned to the cruise drone: V = An / ((2 pi f / c)^2 Leff)
      const fz = o.rzHz ?? 100, cT = 425, Ln = 0.08, dn = 0.035, An = Math.PI * dn * dn / 4, Leff = Ln + 0.85 * dn, dv = 0.12, Av = Math.PI * dv * dv / 4;
      const Lv = Math.min(0.5, An / (Math.pow(2 * Math.PI * fz / cT, 2) * Leff) / Av);
      b.pipe(p + 'rn', Ln, dn, 't', { loss: 0.5 }); b.pipe(p + 'rv', Lv, dv, 't', { loss: 0.3 });
      nodes.push({ t: 'junc', name: nm && 'mufIn', ports: [[inp, 'b'], [p + 'm1', 'a']] });
      nodes.push({ t: 'junc', ports: [[p + 'm1', 'b'], [p + 'tu', 'a'], [p + 'rn', 'a']] }); nodes.push({ t: 'junc', ports: [[p + 'rn', 'b'], [p + 'rv', 'a']] }); nodes.push({ t: 'closed', at: [p + 'rv', 'b'] });
      nodes.push({ t: 'junc', ports: [[p + 'tu', 'b'], [p + 'm2', 'a']] }); return p + 'm2';
    },
    muffler(p, inp, pan, o = {}) {
      const td = o.td ?? 0.06, ty = globalThis.FORCE_MUF || o.type || 'reactive', pans = o.pans || [pan], nm = !!o.first;
      const inlet = nodes.length; // first junction of this silencer, before any bypass split
      if (ty === 'chamber') {   // single expansion chamber (the earlier prototype's muffler; kept for timing audits)
        b.pipe(p + 'm', o.len ?? 0.42, 0.15, 't', { loss: 0.3, fc: 2800 }); nodes.push({ t: 'junc', name: nm ? 'mufIn' : undefined, ports: [[inp, 'b'], [p + 'm', 'a']] }); b.tails(p, p + 'm', pans, td, o.tail, nm ? 'mufOut' : undefined, true);
      } else if (ty === 'sport') {   // 0.45 m long, a perforated baffle halfway
        for (const k of ['m1', 'm2']) b.pipe(p + k, (o.len ?? 0.45) / 2, o.cd ?? 0.155, 't', { loss: 0.14, fc: 4200 });
        nodes.push({ t: 'junc', name: nm ? 'mufIn' : undefined, ports: [[inp, 'b'], [p + 'm1', 'a']] }); nodes.push({ t: 'junc', ports: [[p + 'm1', 'b'], [p + 'm2', 'a']] });
        b.tails(p, p + 'm2', pans, o.outletTd ?? td, o.tail, nm ? 'mufOut' : undefined, true);
      } else if (ty === 'straight') {
        b.pipe(p + 'm', o.len ?? 0.5, td * 1.05, 't', { loss: 0.15, fc: o.fc ?? 700 });
        nodes.push({ t: 'junc', name: nm ? 'mufIn' : undefined, ports: [[inp, 'b'], [p + 'm', 'a']] }); b.tails(p, p + 'm', pans, td, o.tail, nm ? 'mufOut' : undefined, true);
      } else if (ty === 'reactive') {
        const out = b.reactive(p, inp, { ...o, td }, nm); b.tails(p, out, pans, o.outletTd ?? td, o.tail, nm ? 'mufOut' : undefined, true);
      } else {   // valved
        b.pipe(p + 'in', 0.1, td, 't'); b.join([inp], p + 'in', nm ? 'mufIn' : undefined);
        b.pipe(p + 'ra', 0.05, td, 't'); b.pipe(p + 'by', o.byLen ?? 0.6, td, 't', { valve: 'mv' }); b.split(p + 'in', [p + 'ra', p + 'by']);
        const out = b.reactive(p + 'r', p + 'ra', { ...o, td }, false);
        b.pipe(p + 'rc', o.rcLen ?? 0.15, o.rcd ?? 0.1, 't', { loss: 0.3, fc: 2000 }); b.join([out, p + 'by'], p + 'rc');
        b.tails(p, p + 'rc', pans, td, o.tail, nm ? 'mufOut' : undefined, true);
      }
      nodes[inlet].afterfireSite = 'in';
    },
    turbine(ups, down, o = {}) { nodes.push({ t: 'turbine', up: ups.map((u) => [u, 'b']), down: [down, 'a'], ...o }); },
    topo(ports) { return { ports, pipes, nodes }; },
  };
  return b;
}
// intake: runners -> plenum -> throttle -> duct (-> intercooler -> compressor) -> airbox -> snorkel (open end)
//   itb: every runner has its own throttle and bell-mouth into one airbox
function intake(nPorts, o) {
  const ib = net(), rs = Array.from({ length: nPorts }, (_, k) => ib.pipe('r' + k, o.rl, o.rd, 'i'));
  rs.forEach((r) => ib.nodes.push({ t: 'valve', at: [r, 'a'] }));
  let up;
  if (o.itb) {
    const ts = rs.map((r, k) => { const t = ib.pipe('t' + k, 0.05, o.rd, 'i', { throttle: true }); ib.join([r], t); const bm = ib.pipe('bm' + k, 0.08, o.rd * 1.3, 'i'); ib.join([t], bm); return bm; });
    ib.pipe('ab', o.abL ?? 0.35, o.abd ?? 0.3, 'i', { loss: 0.4, fc: 2500 }); ib.join(ts, 'ab'); up = 'ab';
  } else {
    ib.pipe('pl', o.plL ?? 0.3, o.pld ?? 0.12, 'i', { loss: 0.2 }); ib.join(rs, 'pl', o.isg ? 'isgPlenum' : undefined); ib.nodes.at(-1).plenum = true;
    ib.pipe('th', 0.03, o.thd ?? 0.065, 'i', { throttle: true }); ib.join(['pl'], 'th');
    if (o.turbo) {   // charge pipe -> intercooler -> compressor wheel (passes the mean flow, blocks most pulses) -> inlet
      ib.pipe('cp', 1.2, 0.055, 'i'); ib.join(['th'], 'cp'); ib.pipe('ic', 0.6, 0.13, 'i', { loss: 0.5, fc: 1200 }); ib.join(['cp'], 'ic');
      ib.pipe('cm', 0.08, 0.05, 'i', { loss: 0.05, fc: 80 }); ib.join(['ic'], 'cm'); up = 'cm';
    } else up = 'th';
    ib.pipe('tb', o.tbL ?? 0.6, o.tbd ?? 0.065, 'i'); ib.join([up], 'tb', o.turbo ? 'compressorInlet' : undefined);
    ib.pipe('ab', o.abL ?? 0.3, o.abd ?? 0.18, 'i', { loss: 0.4, fc: 2500 }); ib.join(['tb'], 'ab'); up = 'ab';
  }
  ib.pipe('sn', o.snL ?? 0.25, o.snd ?? 0.07, 'i'); ib.join([up], 'sn'); ib.nodes.push({ t: 'open', at: ['sn', 'b'] });
  return ib.topo(Array.from({ length: nPorts }, (_, k) => o.ports ? o.ports[k] : [k + 1]));
}
// cam events as full sin^2 valve windows from duration and centre line (deg after / before overlap TDC)
const camC = (icl, ecl, din, dex) => ({ ivo: 360 + icl - din / 2, ivc: (360 + icl + din / 2) % 720, evo: 360 - ecl - dex / 2, evc: 360 - ecl + dex / 2 });
// durations quoted at a checking lift (fraction f of peak lift) widened to the full window of the lift curve y (1.35 - 0.35 y), y = sin^2
const atLift = (dur, f) => dur / (1 - 2 * Math.asin(Math.sqrt((1.35 - Math.sqrt(1.35 * 1.35 - 1.4 * f)) / 0.7)) / Math.PI);
const CAMS = {
  // LS3: 204/211 deg @0.050", lift .551/.525", ~117 deg LSA, intake centre ~120 deg ATDC (GM cam card as quoted on corvetteforum)
  V8_CROSS: camC(120, 234 - 120, atLift(204, 0.050 / 0.551), atLift(211, 0.050 / 0.525)),
  // Dual cams: the base events are at idle; shifts are crank degrees, not
  // camshaft degrees. Only the FA20 limits / operating directions are from
  // Toyota. Interior targets and M840T timing are estimates (docs/audio/mech-cam.md).
  F4_NA: { ivo: 384, ivc: 639, evo: 98, evc: 350,
    dualVvt: { inAdvance: 40, exRetard: 28, highInRetard: 14, highExAdvance: 10 } },
  // Keep the previous 112/112 centre lines under medium load. No OEM map.
  V8_FLAT_TT: { ...camC(142, 118, 250, 250),
    dualVvt: { inAdvance: 30, exRetard: 6, highInRetard: 6, highExAdvance: 4 } },
  // the rest: class-typical estimates (full window ~ advertised duration)
  I4_NA: camC(104, 106, 266, 260), I4_TURBO: camC(110, 112, 248, 240), I6_NA: camC(106, 108, 262, 256), I6_TURBO: camC(112, 112, 236, 236),
  V6_60: camC(110, 110, 244, 240), V8_FLAT: camC(104, 106, 272, 266), V10: camC(104, 104, 276, 270),
  V12: camC(106, 106, 262, 260), F6_NA: camC(104, 104, 272, 266), F4_EJ: camC(110, 110, 246, 244),
};
// intake cam phaser: idle/light-load retard of the intake events [deg crank] (estimates)
const VVT = { I4_NA: 30, I6_TURBO: 30, V8_FLAT: 35, V10: 35, V12: 30, F6_NA: 35, F4_EJ: 30 };
const P4 = (k, gas = k) => ({ ...S[gas], ...(CAMS[k] || {}), ...(VVT[k] ? { vvt: { idleRetard: VVT[k] } } : {}) });

const B = {};
// stock-type mufflers; valve opening points are estimates except the LFA (opens above 3000 rpm)
// one-chamber sports silencer (firing-order); the stricter two-chamber type stays behind the valves and in V8_CROSS_REACT
const R4 = { type: 'sport' };
// intake radiation to the rear microphone: equal-strength scale 6.8 (matches the exhaust path incl. its IR gain),
//   minus distance + body shielding: front engine bay ~ -20 dB, mid/rear engine ~ -11 dB (estimates)
const IR_F = 6.8 * Math.pow(10, -20 / 20), IR_M = 6.8 * Math.pow(10, -11 / 20);
// sound from the engine bay reaches a mic behind the car through bonnet / body panels (mass law: loss grows ~6 dB/oct) -> low-pass (estimates)
const LP_F = 1000, LP_M = 2500;
const drone = (cyl, rpm = 2200) => rpm / 60 * cyl / 2;   // firing frequency at cruise
// 直4 NA (高回転型): 4-2-1 (1&4, 2&3 are 360° apart), one tailpipe; intake: plenum + single throttle
B.I4_NA = () => { const b = net(); b.headers([0.72, 0.74, 0.74, 0.72], 0.042);
  b.pipe('s14', 0.45, 0.05, 's'); b.pipe('s23', 0.45, 0.05, 's'); b.join(['h0', 'h3'], 's14'); b.join(['h1', 'h2'], 's23');
  b.pipe('c', 1.6, 0.057, 's'); b.join(['s14', 's23'], 'c'); b.muffler('M', 'c', 0, { ...R4, first: true, rzHz: drone(4) });
  return { ...P4('I4_NA'), topo: b.topo([[1], [2], [3], [4]]), itopo: kazeAPath(intake(4, { rl: 0.3, rd: 0.042 }), 'I4_NA'), intakeRad: IR_F, intakeLP: LP_F }; };
// 直4ターボ (SR20DET): short cast 4-1 manifold -> turbine (volute + nozzle, internal wastegate) -> downpipe
B.I4_TURBO = (inletBuild = 'tuned-blocked-return') => { const b = net(); b.headers([0.26, 0.24, 0.24, 0.26], 0.038);
  b.pipe('cm', 0.12, 0.05, 'p'); b.join(['h0', 'h1', 'h2', 'h3'], 'cm');
  b.pipe('dp', 0.7, 0.07, 's'); b.turbine(['cm'], 'dp', { At: 8e-4, Awg: 4.5e-4, Vv: 4e-4 }); b.pipe('c', 1.8, 0.07, 's'); b.join(['dp'], 'c');
  b.muffler('M', 'c', 0.2, { ...R4, first: true, td: 0.075, rzHz: drone(4) });
  const base = P4('I4_TURBO');
  const stock = inletBuild === 'factory-recirculating';
  return { ...base, ov: { ...base.ov, bov: stock ? 'recirc' : 'flutter' },
    topo: b.topo([[1], [2], [3], [4]]), itopo: intake(4, { rl: 0.28, rd: 0.04, turbo: true }), intakeRad: IR_F, intakeLP: LP_F,
    wgOpen: 0.5, turbPhys: true, comp: { d: 0.046, L: 0.5, V: 0.006, Utip: 420, useChargeGeometry: true, plateTau: 0.025, referenceFlow: !stock, returnD: stock ? 0.028 : 0, inletBuild: stock ? 'factory-recirculating' : 'tuned-blocked-return' } }; };
// 直6 NA: two 3-into-1 collectors (1-2-3 / 4-5-6), each fires every 240°, then one pipe
B.I6_NA = () => { const b = net(); b.headers([0.82, 0.8, 0.84, 0.81, 0.83, 0.8], 0.044);
  b.pipe('cA', 0.35, 0.058, 's'); b.pipe('cB', 0.35, 0.058, 's'); b.join(['h0', 'h1', 'h2'], 'cA'); b.join(['h3', 'h4', 'h5'], 'cB');
  b.pipe('c', 1.5, 0.065, 's'); b.join(['cA', 'cB'], 'c'); b.muffler('M', 'c', 0, { ...R4, first: true, td: 0.065, rzHz: drone(6) });
  return { ...P4('I6_NA'), topo: b.topo([[1], [2], [3], [4], [5], [6]]), itopo: kazeAPath(intake(6, { rl: 0.34, rd: 0.042, pld: 0.13, plL: 0.45 }), 'I6_NA'), intakeRad: IR_F, intakeLP: LP_F }; };
// 直6ターボ (2JZ-GTE型 シーケンシャルツイン): front 3 / rear 3 manifolds meet, feed turbo 1 and turbo 2;
//   below ~4000 rpm the exhaust control valve keeps turbo 2 shut (only the bypass valve's trickle pre-spools it), then both run
B.I6_TURBO = () => { const b = net(); b.headers([0.3, 0.28, 0.3, 0.29, 0.3, 0.28], 0.04);
  b.pipe('cA', 0.15, 0.05, 'p'); b.pipe('cB', 0.15, 0.05, 'p'); b.join(['h0', 'h1', 'h2'], 'cA'); b.join(['h3', 'h4', 'h5'], 'cB'); b.pipe('x', 0.1, 0.06, 'p'); b.join(['cA', 'cB'], 'x');
  b.pipe('f1', 0.12, 0.05, 'p'); b.pipe('f2', 0.25, 0.05, 'p'); b.split('x', ['f1', 'f2']);
  b.pipe('d1', 0.3, 0.06, 's'); b.pipe('d2', 0.4, 0.06, 's'); b.turbine(['f1'], 'd1', { At: 5e-4, Awg: 4e-4, Vv: 3e-4 }); b.turbine(['f2'], 'd2', { At: 5e-4, Awg: 0, Vv: 3e-4, gate: 'egcv' });
  b.pipe('dp', 0.8, 0.075, 's'); b.join(['d1', 'd2'], 'dp'); b.pipe('c', 1.8, 0.075, 's'); b.join(['dp'], 'c');
  b.muffler('M', 'c', 0, { ...R4, first: true, td: 0.08, rzHz: drone(6) });
  return { ...P4('I6_TURBO'), topo: b.topo([[1], [2], [3], [4], [5], [6]]), itopo: kazeAPath(intake(6, { rl: 0.3, rd: 0.04, turbo: true, pld: 0.13, plL: 0.45 }), 'I6_TURBO'), intakeRad: IR_F, intakeLP: LP_F,
    wgOpen: 0.5, turbPhys: true, comp: { d: 0.042, L: 0.7, V: 0.009, Utip: 400 }, egcv: { on: 4000, off: 3600, minLoad: 0.5 } }; };
// V6 60° (VQ型): each bank 3-1 (bank fires every 240°), Y-pipe, then split to two mufflers
B.V6_60 = () => { const b = net(); b.headers([0.7, 0.7, 0.68, 0.72, 0.7, 0.71], 0.042);
  b.pipe('cL', 0.5, 0.055, 's'); b.pipe('cR', 0.65, 0.055, 's'); b.join(['h0', 'h2', 'h4'], 'cL'); b.join(['h1', 'h3', 'h5'], 'cR');
  b.pipe('y', 1.2, 0.065, 's'); b.join(['cL', 'cR'], 'y'); b.pipe('yL', 0.5, 0.055, 't'); b.pipe('yR', 0.5, 0.055, 't'); b.split('y', ['yL', 'yR']);
  b.muffler('L', 'yL', -0.7, { ...R4, first: true, rzHz: drone(6) }); b.muffler('R', 'yR', 0.7, { ...R4, rzHz: drone(6) });
  return { ...P4('V6_60'), topo: b.topo([[1], [2], [3], [4], [5], [6]]), itopo: kazeAPath(intake(6, { rl: 0.38, rd: 0.04, pld: 0.12, plL: 0.4 }), 'V6_60'), intakeRad: IR_F, intakeLP: LP_F }; };
// V8 クロスプレーン (LS型 6.2, firing order 1-8-7-2-6-5-4-3, odd cylinders on one bank): long-tube 4-1 per bank (bank fires 90/180/270° apart), true dual with an H balance pipe
const v8cross = (cross, muf = 'valved', hNeck = 0.05) => { const b = net(); b.headers([0.78, 0.95, 0.7, 0.88, 0.85, 0.74, 0.92, 0.8], 0.046);
  b.pipe('cL', 0.3, 0.076, 's'); b.pipe('cR', 0.3, 0.076, 's'); b.join(['h0', 'h2', 'h4', 'h6'], 'cL'); b.join(['h1', 'h3', 'h5', 'h7'], 'cR');
  b.pipe('sL1', 0.7, 0.064, 's'); b.pipe('sR1', 0.7, 0.064, 's'); b.join(['cL'], 'sL1'); b.join(['cR'], 'sR1');
  b.pipe('sL2', 1.0, 0.064, 't'); b.pipe('sR2', 1.0, 0.064, 't');
  if (cross === 'X') b.nodes.push({ t: 'junc', ports: [['sL1', 'b'], ['sR1', 'b'], ['sL2', 'a'], ['sR2', 'a']] });
  else { b.pipe('hb', 0.3, hNeck, 't'); b.nodes.push({ t: 'junc', ports: [['sL1', 'b'], ['sL2', 'a'], ['hb', 'a']] }); b.nodes.push({ t: 'junc', ports: [['sR1', 'b'], ['sR2', 'a'], ['hb', 'b']] }); }
  // C6 Corvette NPP-type dual-mode mufflers: bypass valves open at high rpm or a hard throttle (opening point estimated)
  b.muffler('L', 'sL2', -0.85, { type: muf, first: true, td: 0.064, rzHz: drone(8) }); b.muffler('R', 'sR2', 0.85, { type: muf, td: 0.064, rzHz: drone(8) });
  return { ...P4('V8_CROSS'), bore: 0.10325, order: [1, 8, 7, 2, 6, 5, 4, 3], topo: b.topo([[1], [2], [3], [4], [5], [6], [7], [8]]),
    itopo: intake(8, { rl: 0.36, rd: 0.048, pld: 0.15, plL: 0.45, thd: 0.09, tbd: 0.09, snd: 0.09 }), intakeRad: IR_F, intakeLP: LP_F, mvalve: { rpm: 3500, thr: 0.6, minRpm: 2000 } }; };
// A balance tube exchanges waves but is not a near-full-bore merger. Preserve
// the irregular bank orders rather than acoustically blending them like the X.
B.V8_CROSS = () => v8cross('H', 'valved', 0.029);
B.V8_CROSS_X = () => ({ ...v8cross('X'), name: 'V8クロスプレーン（Xパイプ）' });
B.V8_CROSS_REACT = () => ({ ...v8cross('H', 'reactive'), name: 'V8クロスプレーン（多室マフラー）' });
B.V8_CROSS_STRAIGHT = () => ({ ...v8cross('H', 'straight'), name: 'V8クロスプレーン（ストレートマフラー）' });
// Two acoustic plenums behind two throttles, fed by a shared airbox/mouth.
// With individual throttles the pipe after each runner is that cylinder's
// butterfly; the two coupled boxes then approximate a split surge volume.
// The layout lengths and diameters are game acoustics, not OEM measurements.
function bankInduction(n, o) {
  const b = net(), ends = [];
  for (let side = 0; side < 2; side++) {
    const ports = [];
    for (let i = 0; i < n; i++) {
      const j = n * side + i, length = typeof o.rl === 'function' ? o.rl(i) : o.rl;
      const r = b.pipe('r' + j, length, o.rd, 'i');
      b.nodes.push({ t: 'valve', at: [r, 'a'] });
      if (o.itb) {
        const t = b.pipe('t' + j, 0.05, o.rd, 'i', { throttle: true }); b.join([r], t);
        const mp = b.pipe('bm' + j, 0.07, o.rd * 1.24, 'i'); b.join([t], mp); ports.push(mp);
      } else ports.push(r);
    }
    const p = b.pipe('pl' + side, o.plL[side], o.pld, 'i', { loss: 0.27, fc: o.itb ? 2600 : 3200 });
    b.join(ports, p); b.nodes.at(-1).plenum = !o.itb;
    if (o.itb) ends.push(p);
    else {
      const t = b.pipe('th' + side, o.thL ?? 0.06, o.thd, 'i', { throttle: true });
      b.join([p], t); ends.push(t);
    }
  }
  const sn = b.pipe('sn', o.snL, o.snd, 'i');
  if (o.itb) b.join(ends, sn);
  else {
    const ab = b.pipe('ab', o.abL, o.abd, 'i', { loss: 0.35, fc: 2500 });
    b.join(ends, ab); b.join([ab], sn);
  }
  b.nodes.push({ t: 'open', at: [sn, 'b'] });
  return b.topo(Array.from({ length: n * 2 }, (_, j) => [j + 1]));
}

// V8 flat-plane: evenly spaced in each bank; pair cylinders 360° apart.
// Keep the 4-2-1 sides independent, with short primaries and long secondaries;
// tuned length split separates their upper-range acoustic character from the cross.
B.V8_FLAT = () => { const b = net(); b.headers(Array(8).fill(0.46), 0.042);
  for (const [s, a, c] of [['L1', 0, 3], ['L2', 1, 2], ['R1', 4, 7], ['R2', 5, 6]]) { b.pipe(s, 0.52, 0.05, 's'); b.join(['h' + a, 'h' + c], s); }
  b.pipe('cL', 0.63, 0.061, 's'); b.pipe('cR', 0.63, 0.061, 's'); b.join(['L1', 'L2'], 'cL'); b.join(['R1', 'R2'], 'cR');
  b.muffler('L', 'cL', -0.3, { type: 'valved', first: true, rzHz: drone(8), byLen: 0.34, rcLen: 0.18, tail: 0.37 }); b.muffler('R', 'cR', 0.3, { type: 'valved', rzHz: drone(8), byLen: 0.34, rcLen: 0.18, tail: 0.37 });
  return { ...P4('V8_FLAT'), topo: b.topo([[1], [2], [3], [4], [5], [6], [7], [8]]),
    itopo: bankInduction(4, { rl: 0.26, rd: 0.044, plL: [0.32, 0.32], pld: 0.106, thd: 0.060, abL: 0.31, abd: 0.19, snL: 0.26, snd: 0.085 }),
    intakeRad: IR_M, intakeLP: LP_M, mvalve: { rpm: 3500, thr: 0.7, minRpm: 2500 } }; };
// M840T / 720S: McLaren specifies two electrically actuated twin-scroll turbochargers.
// Represent each scroll as its own acoustic volute/nozzle. The paired cylinders on
// a bank fire 360 shaft degrees apart, so the neighbouring pulses enter the other
// scroll rather than the same collector. Pairing and acoustic dimensions are model
// estimates, not measured McLaren components. Each pair sums to the previous
// per-turbine area and volute volume; the twin outlets share the existing downpipe.
B.V8_FLAT_TT = () => { const b = net(); b.headers(Array(8).fill(0.3), 0.04);
  for (const [side, pairs] of [['L', [[0, 3], [1, 2]]], ['R', [[4, 7], [5, 6]]]]) {
    const outlets = pairs.map((pair, j) => {
      const inlet = b.pipe('c' + side + j, 0.1, 0.055 / Math.SQRT2, 'p');
      b.join(pair.map(i => 'h' + i), inlet);
      // One short numerical merger section behind the shared turbine wheel.
      const outlet = b.pipe('o' + side + j, 0.05, 0.065 / Math.SQRT2, 's');
      b.turbine([inlet], outlet, { At: 4e-4, Awg: 2e-4, Vv: 2e-4 });
      return outlet;
    });
    const down = b.pipe('d' + side, 0.75, 0.065, 's');
    b.join(outlets, down);
  }
  b.muffler('L', 'dL', -0.5, { type: 'valved', first: true, td: 0.065, rzHz: drone(8) }); b.muffler('R', 'dR', 0.5, { type: 'valved', td: 0.065, rzHz: drone(8) });
  return { ...P4('V8_FLAT_TT'), name: 'V8 ツインスクロール 4.0L（M840T型）', topo: b.topo([[1], [2], [3], [4], [5], [6], [7], [8]]), itopo: intake(8, { rl: 0.24, rd: 0.042, turbo: true, pld: 0.15, plL: 0.5, isg: true }), intakeRad: IR_M, intakeLP: LP_M,
    // Stock diverter routes released charge back to the compressor inlet,
    // not a free-air valve. d/L/V, return area, and valve control remain
    // equivalent-model estimates for the paired hardware, not OEM data.
    wgOpen: 0.52, turbPhys: true,
    comp: { d: 0.046, L: 0.6, V: 0.010, Utip: 430, returnD: 0.020, reliefControl: 'electric', inletBuild: 'factory-recirculating' },
    mvalve: { rpm: 3500, thr: 0.7, minRpm: 2500 } }; };
// 72° V10, LFA-inspired routing. Equal 5-into-1 banks stay separate until
// the central can; above 3000 rpm the short valved path leads to one common
// resonance chamber and three outlets. The split intake surge volume comes
// from the architecture inspiration, but its lumped lengths are estimates.
B.V10 = () => { const b = net(); b.headers(Array(10).fill(0.6), 0.04);
  b.pipe('cL', 1.11, 0.06, 's'); b.pipe('cR', 1.11, 0.06, 's'); b.join(['h0', 'h1', 'h2', 'h3', 'h4'], 'cL'); b.join(['h5', 'h6', 'h7', 'h8', 'h9'], 'cR');
  b.pipe('c', 0.14, 0.082, 's'); b.join(['cL', 'cR'], 'c', 'rearCanEntry');
  b.muffler('M', 'c', 0, { type: 'valved', first: true, td: 0.058, pans: [0, -0.12, 0.12], rzHz: drone(10), rcLen: 0.27, rcd: 0.17, byLen: 0.32 });
  // Different exit-neck travel distances give weak, plausible decorrelation;
  // perfectly identical branches had (apart from pan) the same pressure trace.
  for (const [j, L] of [0.37, 0.44, 0.41].entries()) b.pipes['Mt' + j].L = L;
  return { ...P4('V10'), topo: b.topo([[1], [2], [3], [4], [5], [6], [7], [8], [9], [10]]),
    itopo: bankInduction(5, { rl: 0.22, rd: 0.042, itb: true, plL: [0.31, 0.37], pld: 0.224, snL: 0.24, snd: 0.09 }),
    trackMovingIntakeClose: true, // 602–637° intake close never wraps the 720° cycle.
    intakeRad: IR_F, intakeLP: LP_F, mvalve: { rpm: 3000 } }; };

// 60° V12. Each bank fires 120° apart. Stage the exhaust as two trios per
// bank, each firing 240° apart, before its final collector and valve. The
// twin inlet paths use two fixed runner lengths as an acoustic estimate;
// this does not implement continuously variable geometry or its torque effect.
B.V12 = () => { const b = net(); b.headers(Array(12).fill(0.6), 0.04);
  for (const [side, start] of [['L', 0], ['R', 6]]) {
    const subs = [0, 1].map(j => {
      const p = b.pipe('v12' + side + j, j ? 0.36 : 0.31, 0.053, 's');
      b.join([0, 1, 2].map(k => 'h' + (start + j * 3 + k)), p); return p;
    });
    const c = b.pipe('c' + side, 0.77, 0.068, 's'); b.join(subs, c);
    // The collector is the entrance neck: don't allocate the common model's
    // two extra adapter tubes as well as the new staged branch collectors.
    const tube = (id, L, d, extra) => b.pipe(side + id, L, d, 't', extra);
    const m1 = tube('m1', 0.22, 0.16, { loss: 0.3, fc: 2800 });
    const m2 = tube('m2', 0.26, 0.16, { loss: 0.3, fc: 2800 });
    const link = tube('ln', 0.20, 0.052, { loss: 0.2 });
    const neck = tube('rn', 0.08, 0.035, { loss: 0.5 });
    const cavity = tube('rv', 0.069, 0.12, { loss: 0.3 });  // approx. 0.78 L side volume
    const bypass = tube('by', 0.53, 0.065, { valve: 'mv' });
    const rear = tube('rc', 0.22, 0.10, { loss: 0.3, fc: 2000 });
    b.split(c, [m1, bypass], side === 'L' ? 'mufIn' : undefined).afterfireSite = 'in';
    b.split(m1, [link, neck]); b.join([neck], cavity); b.nodes.push({ t: 'closed', at: [cavity, 'b'] });
    b.join([link], m2); b.join([m2, bypass], rear);
    b.tails(side, rear, [side === 'L' ? -0.25 : 0.25], 0.065, 0.55, side === 'L' ? 'mufOut' : undefined, true);
  }
  return { ...P4('V12'), topo: b.topo([[1], [2], [3], [4], [5], [6], [7], [8], [9], [10], [11], [12]]),
    itopo: bankInduction(6, { rl: i => i < 3 ? 0.35 : 0.24, rd: 0.04, plL: [0.38, 0.38], pld: 0.115, thd: 0.064, abL: 0.33, abd: 0.19, snL: 0.29, snd: 0.09 }),
    intakeRad: IR_F, intakeLP: LP_F, mvalve: { rpm: 3500, thr: 0.7, minRpm: 2500 } }; };
// 水平対向6 (GT3型): each bank 3-1 (every 240°), into a central muffler with flaps, two center tips
B.F6_NA = () => { const b = net(); b.headers([0.7, 0.74, 0.78, 0.7, 0.74, 0.78], 0.044);
  b.pipe('cL', 0.9, 0.06, 's'); b.pipe('cR', 0.9, 0.06, 's'); b.join(['h0', 'h1', 'h2'], 'cL'); b.join(['h3', 'h4', 'h5'], 'cR');
  b.pipe('c', 0.4, 0.07, 's'); b.join(['cL', 'cR'], 'c'); b.muffler('M', 'c', 0, { type: 'valved', first: true, td: 0.07, pans: [-0.1, 0.1], rzHz: drone(6) });
  return { ...P4('F6_NA'), topo: b.topo([[1], [2], [3], [4], [5], [6]]), itopo: kazeAPath(intake(6, { rl: 0.3, rd: 0.044, pld: 0.14, plL: 0.5 }), 'F6_NA'), intakeRad: IR_M, intakeLP: LP_M,
    trackMovingIntakeClose: true, // 600–635° intake close never wraps the 720° cycle
    mvalve: { rpm: 3500, thr: 0.7, minRpm: 2500 } }; };
// 水平対向4 (FA20): OEM 4-2-1; equal lengths and cross-bank 360° pairs are model estimates
B.F4_NA = () => { const b = net(); b.headers([0.62, 0.62, 0.62, 0.62], 0.04);
  // Nominal gas bore from the stock comparator: 45 mm tube minus two
  // 1.5 mm walls. This is not a measured local bend/collector section.
  const secondaryBore = 0.042;
  b.pipe('sA', 0.4, secondaryBore, 's'); b.pipe('sB', 0.4, secondaryBore, 's'); b.join(['h0', 'h1'], 'sA'); b.join(['h2', 'h3'], 'sB');
  b.pipe('c', 2.2, 0.057, 's'); b.join(['sA', 'sB'], 'c'); // The stock car has a single rear muffler and two lateral exits.
  // Preserve the existing total rear outlet area and layout.
  b.muffler('M', 'c', 0, { ...R4, first: true, rzHz: drone(4), pans: [-0.6, 0.6], outletTd: (R4.td ?? 0.06) / Math.SQRT2 });
  return { ...P4('F4_NA'), topo: b.topo([[1], [2], [3], [4]]), itopo: intake(4, { rl: 0.32, rd: 0.04 }), intakeRad: IR_F, intakeLP: LP_F, stockCoastFuelCut: true }; };
// 水平対向4 (EJ20型): bank pairs (1&3 / 2&4, 180° apart) and banks of unequal length -> pulses reach the collector unevenly
B.F4_EJ = () => { const b = net(); b.headers([0.42, 0.42, 0.42, 0.42], 0.04);
  b.pipe('bR', 0.3, 0.05, 's'); b.pipe('bL', 0.95, 0.05, 's'); b.join(['h0', 'h2'], 'bR'); b.join(['h1', 'h3'], 'bL');
  b.pipe('c', 2.2, 0.057, 's'); b.join(['bR', 'bL'], 'c'); b.muffler('M', 'c', 0.15, { ...R4, first: true, rzHz: drone(4) });
  return { ...P4('F4_EJ', 'F4_NA'), name: '水平対向4（EJ20型 不等長）', topo: b.topo([[1], [2], [3], [4]]), itopo: intake(4, { rl: 0.32, rd: 0.04 }), intakeRad: IR_F, intakeLP: LP_F }; };
// 2ローター (13B型): 2 rotors x 3 faces = 6 chambers, 1 firing per rotor per eccentric-shaft rev;
// the 3 faces of a rotor share one peripheral exhaust port, opened abruptly by the apex seal
const rotary = (bridge) => { const b = net(); b.headers([0.42, 0.42], 0.055);
  b.pipe('c', 0.5, 0.065, 's'); b.join(['h0', 'h1'], 'c'); b.pipe('mid', 1.3, 0.065, 's'); b.join(['c'], 'mid');
  b.muffler('M', 'mid', 0.2, { ...R4, first: true, td: 0.07, rzHz: drone(4) });
  const base = P4('R2_ROTARY');
  return { ...base, rotary: true, cyl: 6, cycle: 1080, fire: [0, 360, 720, 180, 540, 900], faceVol: 654e-6, cr: 9.4,
    // E-shaft deg after firing TDC (BDC = 270): 13B-REW exhaust opens 75° BBDC, closes 48° ATDC; secondary intake opens 32° ATDC, closes 50° ABDC
    // intake: primary side port (opens 45° ATDC) always open; secondary port (32° ATDC) behind a shutter that opens at high load
    evo: 195, evc: 588, ivo: bridge ? 495 : 585, ivc: bridge ? 880 : 860, ivo2: 572, ivc2: 860, portRamp: 14,
    exValveArea: 1.5e-3, inValveArea: bridge ? 1.6e-3 : 0.8e-3, inValveArea2: 0.9e-3, ssv: { load: 0.6, rpm: 3800 }, spark: 18, burnDur: 75, Tex: 1.1, wallLoss: 12,
    dilTol: 0.36, name: bridge ? '2ローター（ブリッジポート）' : '2ローター（13B型）',
    topo: b.topo([[1, 2, 3], [4, 5, 6]]), itopo: intake(2, { rl: 0.4, rd: 0.05, ports: [[1, 2, 3], [4, 5, 6]] }), intakeRad: IR_F, intakeLP: LP_F }; };
B.R2_ROTARY = () => { const p = rotary(false); return { ...p, itopo: kazeAPath(p.itopo, 'R2_ROTARY') }; };
B.R2_BRIDGE = () => rotary(true);


// 直4 VTEC (B16A型 1.6L, DOHC VTEC on intake and exhaust): two cam profiles, switched by oil-pressure lock pins.
// cam events are given at 1 mm lift (of 10) and widened to the full window so that the 1 mm points land where given.
const at1mm = (o, c) => { const d = atLift(c - o, 0.1), m = (o + c) / 2; return [m - d / 2, m + d / 2]; };
const cam = (ivo, ivc, evo, evc, inA, exA) => { const [i0, i1] = at1mm(ivo, ivc), [e0, e1] = at1mm(evo, evc); return { ivo: (i0 + 720) % 720, ivc: i1 % 720, evo: e0, evc: e1, inValveArea: inA, exValveArea: exA }; };
B.I4_VTEC = () => { const b = net(); b.headers([0.42, 0.44, 0.44, 0.42], 0.038);
  b.pipe('s14', 0.4, 0.045, 's'); b.pipe('s23', 0.4, 0.045, 's'); b.join(['h0', 'h3'], 's14'); b.join(['h1', 'h2'], 's23');
  b.pipe('c', 1.8, 0.054, 's'); b.join(['s14', 's23'], 'c'); b.muffler('M', 'c', 0.15, { ...R4, first: true, td: 0.055, rzHz: drone(4) });
  const low = cam(360, 570, 150, 360, 1.2e-3, 1.0e-3), high = cam(342, 588, 132, 376, 1.7e-3, 1.45e-3);
  return { ...P4('I4_NA'), vvt: undefined, name: '直列4気筒 VTEC 1.6L（B16A型）', bore: 0.081, stroke: 0.0774, rod: 0.1379, cr: 10.4, spark: 30, burnDur: 48,
    ...low, vtec: { on: 5200, off: 4900, minLoad: 0.45, tau: 0.06, low, high }, red: 8200, idleRpm: 800,
    topo: b.topo([[1], [2], [3], [4]]), itopo: intake(4, { rl: 0.32, rd: 0.042, pld: 0.11, plL: 0.25, thd: 0.06, tbd: 0.06, abd: 0.18, snd: 0.065 }), intakeRad: IR_F, intakeLP: LP_F }; };
B.I4_VTEC_LOCKLO = () => { const e = B.I4_VTEC(); return { ...e, name: e.name + '（VTEC切替なし）', vtec: { ...e.vtec, on: 1e9 } }; };

// Levels measured on each engine with a virtual dyno run: trim of the exhaust, so that the lighter silencers and the steeper waves
// leave the balance with the induction as it was; noise of the engine block (knock, valves, gears going in) as firing-order sets it
// (18 % of the exhaust at 70 % of the redline and full load, times 0.8 outside the car; flat-six 30 %, V10 14 %, rotary 10 %);
// the three resonances of the structure [Hz].
const LEVELS = {
  F4_EJ: [0.288, 0.0032],
  F4_NA: [0.168, 0.0022],
  F6_NA: [0.181, 0.0022, [1100, 2400, 4300]],
  I4_NA: [0.098, 0.0017],
  I4_TURBO: [0.4, 0.0055],
  I4_VTEC: [0.094, 0.0011],
  I4_VTEC_LOCKLO: [0.094, 0.0012],
  I6_NA: [0.111, 0.0008],
  I6_TURBO: [0.657, 0.0036],
  R2_BRIDGE: [0.033, 0.0123],
  R2_ROTARY: [0.036, 0.0033],
  V10: [0.338, 0.0006, [1100, 2400, 4400]],
  V12: [0.528, 0.0015, [1100, 2400, 4400]],
  V6_60: [0.095, 0.0014],
  V8_CROSS: [1.01, 0.0062],
  V8_CROSS_REACT: [0.775, 0.0034],
  V8_CROSS_STRAIGHT: [0.597, 0.0050],
  V8_CROSS_X: [0.295, 0.0019],
  V8_FLAT: [0.334, 0.0013],
  V8_FLAT_TT: [0.721, 0.0018],
};
for (const [k, [exTrim, mechGain, block]] of Object.entries(LEVELS)) { const make = B[k]; B[k] = (...a) => ({ exTrim, mechGain, ...(block ? { block } : {}), ...make(...a) }); }

export const MECH = B;
