import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { LAYOUTS, COURSE_ORDER, Track } from '../src/sim/track.js';
import { CARS, CAR_ORDER } from '../src/sim/cars.js';
import { COURSE_INFO } from '../src/game/launch-data.js';
import { readTown } from '../src/sim/town/map.js';

const courses = COURSE_ORDER.map((id) => {
  const layout = LAYOUTS[id], t = new Track(layout), pts = [];
  // Normalized, small 2D silhouette from the real game geometry (not full course data).
  const indices = [];
  for (let i = 0; i < t.N; i++) if (!t.hiddenI[i]) indices.push(i);
  const x = indices.map((i) => t.x[i]), z = indices.map((i) => t.z[i]);
  const x0 = Math.min(...x), z0 = Math.min(...z);
  const scale = 1000 / Math.max(1, Math.max(...x) - x0, Math.max(...z) - z0);
  const step = Math.max(1, Math.floor(indices.length / 100));
  for (let j = 0; j < indices.length; j += step) pts.push([Math.round((x[j] - x0) * scale), Math.round((z[j] - z0) * scale)]);
  const j = indices.length - 1;
  if (t.sprint && j % step) pts.push([Math.round((x[j] - x0) * scale), Math.round((z[j] - z0) * scale)]);
  return { id, jp: layout.jp, name: layout.name, length: t.raceLength, real: !!layout.real,
    sprint: !!t.sprint, pts, desc: COURSE_INFO[id]?.desc ?? layout.desc ?? '', tag: COURSE_INFO[id]?.tag ?? layout.tag ?? '' };
});
const vehicles = CAR_ORDER.map((id) => {
  const { name, short, desc, model, custom, drive, mass } = CARS[id];
  return { id, name, short, desc, model, custom: !!custom, drive, mass };
});
// The town's streets for its card: the band around the station, 860 m wide, as SVG paths in 2000 x 860 units.
function townMap(T, top = -60) {
  const k = 1000 / T.half, at = (x, z) => [Math.round((x + T.half) * k), Math.round((z - top) * k)];
  // Drop the points that lie within 1.5 m of the line between their neighbours.
  const thin = (p, a = 0, b = p.length - 1) => {
    let far = 1.5, m = 0; const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], l = Math.hypot(dx, dz) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / l; if (d > far) { far = d; m = i; } }
    return m ? [...thin(p, a, m), ...thin(p, m, b).slice(1)] : [p[a], p[b]];
  };
  const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
  const draw = (lines) => lines.map((line) => {
    const p = thin(pairs(line)).map(([x, z]) => at(x, z)); if (p.every(([, y]) => y < -20 || y > 880)) return '';
    return 'M' + p[0].join(' ') + p.slice(1).map(([x, y], i) => 'l' + (x - p[i][0]) + ' ' + (y - p[i][1])).join('');
  }).join('').replace(/ -/g, '-');
  const kind = (e) => e.rank === 4 || e.width >= 8 && e.length > 30 ? 'roads' : e.width >= 5 ? 'streets' : 'lanes';
  const of = (name) => draw(T.edges.filter((e) => kind(e) === name).map((e) => e.line.p));
  return { roads: of('roads'), streets: of('streets'), lanes: of('lanes'), rail: draw([T.tracks[0].p]),
    platforms: T.platforms.map((p) => 'M' + pairs(p).map(([x, z]) => at(x, z).join(' ')).join('L') + 'Z').join('') };
}
const town = townMap(readTown(JSON.parse(await readFile('assets/town/yaho.json', 'utf8'))));
const source = 'export const COURSES=' + JSON.stringify(courses) + ';\nexport const VEHICLES=' + JSON.stringify(vehicles) + ';\nexport const TOWN_MAP=' + JSON.stringify(town) + ';';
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
await copyFile('assets/launch-backdrop.jpg', 'dist/launch-backdrop.jpg');
