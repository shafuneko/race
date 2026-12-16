// Full catalogue for authoring, pregeneration and Node simulations. Browser driving uses track-core.
import { LAYOUT, LAYOUT_BAY, LAYOUT_HWY } from './track-core.js';
export * from './track-core.js';

// real-world courses (OpenStreetMap centrelines + GSI elevation, generated offline)
import C_SUZUKA from '../data/courses/suzuka.json' with { type: 'json' };
import C_SUZUKA_EAST from '../data/courses/suzuka_east.json' with { type: 'json' };
import C_FUJI from '../data/courses/fuji.json' with { type: 'json' };
import C_MOTEGI from '../data/courses/motegi.json' with { type: 'json' };
import C_TSUKUBA from '../data/courses/tsukuba.json' with { type: 'json' };
import C_TSUKUBA1000 from '../data/courses/tsukuba1000.json' with { type: 'json' };
import C_OKAYAMA from '../data/courses/okayama.json' with { type: 'json' };
import C_SUGO from '../data/courses/sugo.json' with { type: 'json' };
import C_AUTOPOLIS from '../data/courses/autopolis.json' with { type: 'json' };
import C_TURNPIKE from '../data/courses/turnpike.json' with { type: 'json' };
import C_HARUNA from '../data/courses/haruna.json' with { type: 'json' };
import { harunaUphill } from '../data/courses/haruna-uphill.js';
import { tougeStations } from '../data/courses/touge-stations.js';
const REAL = [C_SUZUKA, C_SUZUKA_EAST, C_FUJI, C_MOTEGI,
  // Two 1.5 m runoff extensions beyond the rails, plus 0.2 m clearance.
  { ...C_TSUKUBA, infieldGap: 3.2 }, { ...C_TSUKUBA1000, infieldGap: 3.2 }, C_OKAYAMA, C_SUGO, C_AUTOPOLIS,
  tougeStations(C_TURNPIKE), tougeStations(C_HARUNA), harunaUphill(C_HARUNA)];
for (const c of REAL) { if (c.walls == null) delete c.walls; if (c.run == null) delete c.run; }

// all circuits (id -> layout)
export const LAYOUTS = { kirishima: LAYOUT, shiokaze: LAYOUT_BAY, wangan: LAYOUT_HWY };
for (const c of REAL) LAYOUTS[c.id] = c;
export const COURSE_ORDER = ['kirishima', 'shiokaze', 'wangan', 'turnpike', 'haruna', 'haruna_up', 'suzuka', 'suzuka_east', 'fuji', 'motegi', 'sugo', 'autopolis', 'okayama', 'tsukuba', 'tsukuba1000'];
