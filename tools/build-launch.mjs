import { build } from 'esbuild';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { LAYOUTS, COURSE_ORDER, Track } from '../src/sim/track.js';
import { CARS, CAR_ORDER } from '../src/sim/cars.js';
import { COURSE_INFO } from '../src/game/launch-data.js';
import { readTown } from '../src/sim/town/map.js';
import { buildSpec } from '../src/sim/carspec.js';
import { ENGINES } from '../src/sim/engines.js';
import { idealLap, medals } from '../src/sim/laptime.js';
import { STAND_IN, TOWN_AT, PREFECTURE, RELIEF } from './launch-map/places.mjs';

const specs = Object.fromEntries(CAR_ORDER.map((id) => [id, buildSpec('F', CARS[id].drive || 'RWD', null, 'I6_NA', id)]));
const atlas = { credit: '地図：Natural Earth／© OpenStreetMap contributors／国土地理院', relief: RELIEF, courses: {}, town: null };
const courses = COURSE_ORDER.map((id) => {
  const layout = LAYOUTS[id], t = new Track(layout), pts = [], line = [], alt = [];
  const indices = [];
  for (let i = 0; i < t.N; i++) if (!t.hiddenI[i]) indices.push(i);
  // For the map: the centre line in whole metres, about 300 points.
  const every = Math.max(1, Math.round(indices.length / 300));
  for (let j = 0; j < indices.length; j += every) { const i = indices[j]; line.push(Math.round(t.x[i]), Math.round(t.z[i])); alt.push(Math.round(t.y[i])); }
  const heights = indices.map((i) => t.y[i]);
  atlas.courses[id] = { geo: layout.geo || STAND_IN[id], line, start: Math.round(layout.startS / t.length * line.length / 2) };
  // For the list: a small silhouette in a square of 1000.
  const x = indices.map((i) => t.x[i]), z = indices.map((i) => t.z[i]);
  const x0 = Math.min(...x), z0 = Math.min(...z);
  const scale = 1000 / Math.max(1, Math.max(...x) - x0, Math.max(...z) - z0);
  const step = Math.max(1, Math.floor(indices.length / 100));
  for (let j = 0; j < indices.length; j += step) pts.push([Math.round((x[j] - x0) * scale), Math.round((z[j] - z0) * scale)]);
  const j = indices.length - 1;
  if (t.sprint && j % step) pts.push([Math.round((x[j] - x0) * scale), Math.round((z[j] - z0) * scale)]);
  const low = Math.min(...alt), thin = alt.filter((_, k) => k % 5 === 0).map((y) => y - low);
  return { id, jp: layout.jp, name: layout.name, length: t.raceLength, real: !!layout.real,
    sprint: !!t.sprint, pts, desc: COURSE_INFO[id]?.desc ?? layout.desc ?? '', tag: COURSE_INFO[id]?.tag ?? layout.tag ?? '',
    pref: PREFECTURE[id] ?? '', climb: Math.round(Math.max(...heights) - Math.min(...heights)), alt: thin,
    gold: CAR_ORDER.map((car) => +medals(idealLap(t, specs[car]).time)[1][1].toFixed(3)) };
});
const vehicles = CAR_ORDER.map((id) => {
  const { name, short, desc, model, custom, drive, mass } = CARS[id];
  return { id, name, short, desc, model, custom: !!custom, drive, mass };
});
// The figures on the catalogue page.
const catalogue = CAR_ORDER.map((id) => {
  const s = specs[id], curve = s.torqueCurveFull || s.torqueCurve, power = curve.map(([r, t]) => [t * r * Math.PI / 30 / 735.5, r]);
  const ps = power.reduce((a, b) => b[0] > a[0] ? b : a), nm = curve.reduce((a, b) => b[1] > a[1] ? b : a);
  return { id, size: s.dims.slice(0, 2), wheelbase: s.wheelbase, mass: s.mass, front: s.frontWeight, engine: ENGINES[s.motor]?.name || s.motorName, at: s.engine, drive: s.drive,
    ps: Math.round(ps[0]), psAt: ps[1], nm: Math.round(nm[1]), nmAt: nm[0], redline: s.redline, gears: s.gears, curve };
});
// The town's streets, in metres from the station.
{
  const T = readTown(JSON.parse(await readFile('assets/town/yaho.json', 'utf8')));
  // Drop the points that lie within 1.5 m of the line between their neighbours.
  const thin = (p, a = 0, b = p.length - 1) => {
    let far = 1.5, m = 0; const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], l = Math.hypot(dx, dz) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / l; if (d > far) { far = d; m = i; } }
    return m ? [...thin(p, a, m), ...thin(p, m, b).slice(1)] : [p[a], p[b]];
  };
  const metres = (flat) => thin(Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]])).flat().map(Math.round);
  const main = (e) => e.rank === 4 || e.width >= 8 && e.length > 30;
  atlas.town = { geo: TOWN_AT, half: Math.round(T.half), roads: T.edges.map((e) => ({ w: +e.width.toFixed(1), main: main(e) ? 1 : 0, p: metres(e.line.p) })), rail: T.tracks.map((l) => metres(l.p)) };
}
const source = 'export const COURSES=' + JSON.stringify(courses) + ';\nexport const VEHICLES=' + JSON.stringify(vehicles) + ';';
await mkdir('dist/layouts', { recursive: true });
await copyFile('tools/firing-order/firing-order.wasm', 'dist/firing-order.wasm');
await copyFile('tools/firing-order/LICENSE', 'dist/firing-order.LICENSE.txt');
await Promise.all(courses.map(({ id }) => writeFile('dist/layouts/' + id + '.json', JSON.stringify(LAYOUTS[id]))));
const result = await build({
  metafile: true,
  entryPoints: { launch: 'src/game/launch-ui.js' },
  bundle: true, format: 'esm', splitting: true, minify: true, target: 'es2020',
  outdir: 'dist', chunkNames: 'chunks/[name]-[hash]',
  plugins: [{ name: 'launch-catalog', setup(plugins) {
    plugins.onResolve({ filter: /launch-catalog\.generated\.js$/ }, () => ({ path: 'launch-catalog', namespace: 'launch-catalog' }));
    plugins.onLoad({ filter: /.*/, namespace: 'launch-catalog' }, () => ({ contents: source, loader: 'js' }));
  } }],
});
// Keep the first paint honest: the static closure of launch.js cannot import
// any real course, renderer, car model loader, or simulation runtime.
const outputs = result.metafile.outputs, visited = new Set();
function staticSize(file) {
  if (visited.has(file)) return 0;
  visited.add(file);
  const out = outputs[file];
  if (!out) throw new Error('Missing launch output: ' + file);
  for (const input of Object.keys(out.inputs)) {
    if (/node_modules\/three|src\/sim\/|src\/data\/courses|src\/game\/(?:main|carview)\.js/.test(input)) {
      throw new Error('Heavy input on the home path: ' + input);
    }
  }
  return out.bytes + out.imports.filter((ref) => ref.kind === 'import-statement' && !ref.external)
    .reduce((total, ref) => total + staticSize(ref.path), 0);
}
const homeJS = staticSize('dist/launch.js');
if (homeJS > 80_000) throw new Error('Home JS exceeds the 80 kB startup budget: ' + homeJS);
console.log('Home JS: ' + homeJS + ' bytes before compression; runtime/3D are not static dependencies.');
await copyFile('index.html', 'dist/index.html');
await copyFile('src/game/launch-ui.css', 'dist/launch-ui.css');
// The map and the catalogue are fetched after the first paint.
await mkdir('dist/launch', { recursive: true });
await writeFile('dist/launch/atlas.json', JSON.stringify(atlas));
await writeFile('dist/launch/cars.json', JSON.stringify(catalogue));
await Promise.all((await readdir('assets/launch')).map((name) => copyFile('assets/launch/' + name, 'dist/launch/' + name)));
