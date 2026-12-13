// Full catalogue for authoring, pregeneration and Node simulations. Browser driving uses track-core.
import { LAYOUT, LAYOUT_BAY, LAYOUT_HWY } from './track-core.js';
export * from './track-core.js';

// real-world courses (OpenStreetMap centrelines + GSI elevation, generated offline)
import C_SUZUKA from '../data/courses/suzuka.json' with { type: 'json' };
import C_FUJI from '../data/courses/fuji.json' with { type: 'json' };
import C_MOTEGI from '../data/courses/motegi.json' with { type: 'json' };
import C_TSUKUBA from '../data/courses/tsukuba.json' with { type: 'json' };
import C_OKAYAMA from '../data/courses/okayama.json' with { type: 'json' };
import C_SUGO from '../data/courses/sugo.json' with { type: 'json' };
import C_AUTOPOLIS from '../data/courses/autopolis.json' with { type: 'json' };
import C_TURNPIKE from '../data/courses/turnpike.json' with { type: 'json' };
import C_HARUNA from '../data/courses/haruna.json' with { type: 'json' };
const REAL = [C_SUZUKA, C_FUJI, C_MOTEGI, C_TSUKUBA, C_OKAYAMA, C_SUGO, C_AUTOPOLIS, C_TURNPIKE, C_HARUNA];
for (const c of REAL) { if (c.walls == null) delete c.walls; if (c.run == null) delete c.run; }

// all circuits (id -> layout)
export const LAYOUTS = { kirishima: LAYOUT, shiokaze: LAYOUT_BAY, wangan: LAYOUT_HWY };
for (const c of REAL) LAYOUTS[c.id] = c;
export const COURSE_ORDER = ['kirishima', 'shiokaze', 'wangan', 'turnpike', 'haruna', 'suzuka', 'fuji', 'motegi', 'sugo', 'autopolis', 'okayama', 'tsukuba'];
