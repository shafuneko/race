import { MECH } from '../../src/game/enginesound/mechpresets.js';
import { sounds } from '../../src/game/enginesound/firing-order.js';
import { ENGINES } from '../../src/sim/engines.js';
import { CARS } from '../../src/sim/cars.js';
import { buildSpec } from '../../src/sim/carspec.js';

// Each group becomes one serial pipe per exhaust bank. Sum lengths and
// preserve internal volume. A parallel branch uses one representative run.
// The stock donor supplies loss, radiation, starter and mechanical parameters.
const paths = {
  I6_NA:      [8,  'cA | c | Mm1 Mm2 | Mt'],
  I4_NA:      [18, 's14 | c | Mm1 Mm2 | Mt'],
  I6_TURBO:   [9,  'cA f1 | d1 dp c | Mm1 Mm2 | Mt'],
  V6_60:      [8,  'cL | y yL | Lm1 Lm2 | Lt'],
  V8_CROSS:   [0,  'cL | sL1 sL2 Lin | Lrm1 Lrtu Lrm2 | Lrc Lt'],
  V8_FLAT:    [15, 'L1 | cL Lin | Lrm1 Lrtu Lrm2 | Lrc Lt'],
  V10:        [16, 'cL | c Min | Mrm1 Mrtu Mrm2 | Mrc Mt0'],
  V12:        [1,  'v12L0 | cL | Lm1 Lln Lm2 | Lrc Lt'],
  F6_NA:      [17, 'cL | c Min | Mrm1 Mrtu Mrm2 | Mrc Mt0'],
  R2_ROTARY:  [20, 'c | mid | Mm1 Mm2 | Mt'],
  V8_FLAT_TT: [15, 'cL0 oL0 | dL Lin | Lrm1 Lrtu Lrm2 | Lrc Lt'],
  I4_TURBO:   [21, 'cm | dp c | Mm1 Mm2 | Mt'],
  F4_NA:      [18, 'sA | c | Mm1 Mm2 | Mt0'],
};

export function profile(sound) {
  const [motor, e] = Object.entries(ENGINES).find(([, engine]) => engine.sound === sound);
  const car = Object.keys(CARS).find(k => CARS[k].motor === motor) ?? 'KAZE_GT';
  const spec = buildSpec('F', 'RWD', null, motor, car);
  const p = MECH[sound](), pipes = p.topo.pipes, intake = p.itopo.pipes;
  const [donor, path] = paths[sound];
  const exhaust = path.split(' | ').map(group => {
    const parts = group.split(' ').map(key => pipes[key]);
    const length = parts.reduce((a, v) => a + v.L, 0);
    const diameter = Math.sqrt(parts.reduce((a, v) => a + v.L * v.d ** 2, 0) / length);
    return [length, diameter];
  });
  const cyl = Array.from({length:p.cyl}, (_, i) => {
    const port = p.rotary ? Math.floor(i / 3) : i;
    const angle = p.fire?.[i] ?? p.order.indexOf(i + 1) * p.cycle / p.cyl;
    return [angle, p.bank[port], pipes['h' + port].L, p.rotary ? port : -1];
  });
  const plenum = Object.entries(intake).filter(([name]) => /^pl\d*$/.test(name))
    .reduce((a, [,v]) => a + Math.PI / 4 * v.d ** 2 * v.L * 1000, 0);
  // Upstream expresses rotary port timing on a normalized 720-degree cycle.
  const scale = 720 / p.cycle;
  const fields = {
    litres: p.rotary ? p.faceVol * p.bank.length * 1000 : Math.PI / 4 * p.bore**2 * p.stroke * p.cyl * 1000,
    ...(!p.rotary && {boreStroke:p.bore / p.stroke}),
    compression:p.cr, idle:e.idle, redline:e.redline, inertia:e.inertia,
    evo:p.evo * scale, evc:p.evc * scale, ivo:p.ivo * scale, ivc:p.ivc * scale,
    burnDur:p.burnDur * scale, headerDia:pipes.h0.d, runnerLen:intake.r0.L, plenum,
    mass:spec.mass, gears:spec.gears.length, shiftTime:spec.shiftTime,
    spread:spec.gears[0] / spec.gears.at(-1),
    vmax:e.redline * Math.PI / 30 * spec.wheelRadius * 3.6 / (spec.finalDrive * spec.gears.at(-1)),
    // Game boost is a torque fraction, used here as a pressure-ratio estimate.
    boostBar:e.turbo?.boost ?? 0, spool:e.turbo ? e.turbo.up / 0.55 : 1,
  };
  const valve = !e.turbo ? 'None' : p.ov.bov === 'flutter' ? 'Flutter' : 'BlowOff';
  if (!Object.values(fields).every(Number.isFinite) || !plenum || cyl.some(([angle]) => angle < 0))
    throw Error('Invalid firing-order data for ' + sound);
  return {sound, donor, fields, cyl, exhaust, valve};
}

export function gameProfiles() {
  return sounds.map(sound => {
    const {donor, fields, cyl, exhaust, valve} = profile(sound);
    const init = rows => '{' + rows.map(row => '{' + row.join(',') + '}').join(',') + '}';
    return `{
      auto s = catalog.at(${donor});
      s.name = "${sound}";
      s.blurb.clear();
      s.cyl = ${init(cyl)};
      ${Object.entries(fields).map(([k,v]) => 's.'+k+'='+v+';').join('\n      ')}
      s.blown = Blown::${valve === 'None' ? 'None' : 'Turbo'};
      s.bov = Valve::${valve};
      const auto& stock = catalog.at(${donor}).exhaust;
      s.exhaust.clear();
      int i = 0;
      for (auto pipe : std::vector<PipeSpec>${init(exhaust.map(row => [...row,0,0]))}) {
          const auto& ref = stock[(i++ * (stock.size() - 1) + 1) / 3];
          pipe.lossHz = ref.lossHz;
          pipe.gain = ref.gain;
          s.exhaust.push_back(pipe);
      }
      catalog.push_back(s);
    }`;
  }).join('\n');
}
