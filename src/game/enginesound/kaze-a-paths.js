// Acoustic models for fictional KAZE engines. Metres; equivalent lengths and
// areas, not measurements of any production intake/exhaust.
function pipe(g, id, L, d, loss, fc) {
  g.pipes[id] = { L, d, zone: 'i', loss, fc };
}
function sideVolume(g, upstream, key, neckL, neckD, tankL, tankD) {
  const junction = g.nodes.find(n => n.ports?.some(([id, end]) => id === upstream && end === 'b'));
  if (!junction) throw Error('Missing acoustic junction: ' + upstream);
  const neck = key + 'Neck', tank = key + 'Tank';
  pipe(g, neck, neckL, neckD, 0.3, 1900);
  pipe(g, tank, tankL, tankD, 0.36, 1400);
  junction.ports.push([neck, 'a']);
  g.nodes.push({ t: 'junc', ports: [[neck, 'b'], [tank, 'a']] },
               { t: 'closed', at: [tank, 'b'] });
}
function splitPlenum(g, plum, groups) {
  const i = g.nodes.findIndex(n => n.ports?.some(([id, end]) => id === 'pl' && end === 'a'));
  const common = [['pl', 'a']];
  const branches = groups.map(([runners, L, d], index) => {
    const id = plum + index;
    pipe(g, id, L, d, 0.21, 2100);
    common.push([id, 'b']);
    return { t: 'junc', ports: [...runners.map(n => ['r'+n, 'b']), [id,'a']] };
  });
  g.nodes.splice(i, 1, ...branches, { t: 'junc', ports: common });
}
function twoSidedCooler(g) {
  // The sequential two-turbine exhaust is already separate. This represents
  // the shared *intake* cooler as hot inlet and cold outlet joined by a
  // retaining/damping core, not as one long undifferentiated charge pipe.
  const i = g.nodes.findIndex(n => n.ports?.some(([id, end]) => id === 'cm' && end === 'a'));
  pipe(g, 'hotCharge', 0.46, 0.055, 0.10, 1700);
  g.nodes.splice(i, 1,
    { t: 'junc', ports: [['ic', 'b'], ['hotCharge', 'a']] },
    { t: 'junc', ports: [['hotCharge', 'b'], ['cm', 'a']] });
  g.pipes.cp = { ...g.pipes.cp, L: 0.74 };
}
export function kazeAPath(g, id) {
  switch(id) {
    case 'I4_NA': // Single-throttle plenum and an upstream side-branch resonator.
      sideVolume(g, 'tb', 'i4Side', .079, .035, .16, .116); break;
    case 'I6_NA': // Even front/rear trios feed two equal plenums.
      splitPlenum(g, 'i6Plenum', [[[0,1,2], .16, .094], [[3,4,5], .16, .094]]); break;
    case 'I6_TURBO':
      twoSidedCooler(g); break;
    case 'V6_60': // Alternating banks, mildly asymmetric packaged entries.
      splitPlenum(g, 'v6Plenum', [[[0,2,4], .125, .087], [[1,3,5], .215, .087]]); break;
    case 'F6_NA': // Symmetric boxer banks with local air volume near each bank.
      splitPlenum(g, 'f6Plenum', [[[0,1,2], .207, .109], [[3,4,5], .207, .109]]);
      sideVolume(g, 'pl', 'f6Balance', .075, .028, .175, .125); break;
    case 'R2_ROTARY': // Paired housings with their own entry chambers. The
      // existing staged secondary port AREA still joins each rotor's one
      // solver input; this is not an independently simulated second valve.
      splitPlenum(g, 'rotorEntry', [[[0], .135, .079], [[1], .135, .079]]);
      sideVolume(g, 'tb', 'rotorSide', .084, .036, .204, .132); break;
  }
  return g;
}
