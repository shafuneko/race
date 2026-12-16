import { layoutCode } from '../sim/carspec.js';

// A changed timing line or elevation invalidates times and ghosts, not tuning.
// Leave the previous records intact and keep Kirishima's original short keys.
export function courseKeys(layout, settings) {
  const prefix = layout.id === 'kirishima' ? '' : layout.id + ':';
  const records = layout.timingRevision ? prefix + 'v' + layout.timingRevision + ':' : prefix;
  const codeOf = (e, d, m = settings.motor, c = settings.car) => records + layoutCode(e, d, m, c);
  return {
    codeOf,
    curCode: () => codeOf(settings.engine, settings.drive),
    setupCode: () => prefix + layoutCode(settings.engine, settings.drive, settings.motor, settings.car),
  };
}
