// Makes assets/launch/japan.json, the outline map of the launch screen, from Natural Earth 1:10m (public domain).
//   node tools/launch-map/japan.mjs <folder with the unpacked shapefiles>
// Needs ne_10m_admin_1_states_provinces, ne_10m_roads and ne_10m_lakes (.shp and .dbf) from naturalearthdata.com.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2]; if (!dir) throw new Error('usage: node tools/launch-map/japan.mjs <folder>');
const BOX = [121, 23, 151, 47.5];

function* rows(name) {
  const shp = readFileSync(join(dir, name + '.shp')), dbf = readFileSync(join(dir, name + '.dbf'));
  const head = dbf.readUInt16LE(8), size = dbf.readUInt16LE(10), fields = [];
  for (let o = 32, at = 1; dbf[o] !== 0x0d; o += 32) { const n = dbf[o + 16]; fields.push([dbf.toString('latin1', o, o + 11).replace(/\0.*$/, '').toLowerCase(), at, n]); at += n; }
  for (let o = 100, i = 0; o < shp.length; i++) {
    const len = shp.readInt32BE(o + 4) * 2, b = o + 8, type = shp.readInt32LE(b); o += 8 + len;
    if (type !== 3 && type !== 5) continue;
    const box = [0, 1, 2, 3].map((k) => shp.readDoubleLE(b + 4 + 8 * k));
    if (box[2] < BOX[0] || box[0] > BOX[2] || box[3] < BOX[1] || box[1] > BOX[3]) continue;
    const parts = shp.readInt32LE(b + 36), points = shp.readInt32LE(b + 40), starts = [];
    for (let k = 0; k < parts; k++) starts.push(shp.readInt32LE(b + 44 + 4 * k)); starts.push(points);
    const p0 = b + 44 + 4 * parts, lines = [];
    for (let k = 0; k < parts; k++) { const l = []; for (let j = starts[k]; j < starts[k + 1]; j++) l.push([shp.readDoubleLE(p0 + 16 * j), shp.readDoubleLE(p0 + 16 * j + 8)]); lines.push(l); }
    const rec = head + i * size;
    yield { lines, get: (f) => { const [, at, n] = fields.find((q) => q[0] === f); return dbf.toString('utf8', rec + at, rec + at + n).replace(/\0/g, '').trim(); } };
  }
}
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const middle = (r) => { const A = area(r); let x = 0, y = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], c = a[0] * b[1] - b[0] * a[1]; x += (a[0] + b[0]) * c; y += (a[1] + b[1]) * c; } return [x / 6 / A, y / 6 / A]; };
// Douglas-Peucker. A ring is cut at the point farthest from its start, so that shared borders simplify alike.
function thin(p, e) {
  const keep = new Uint8Array(p.length), open = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
  while (open.length) {
    const [a, b] = open.pop(), dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], l = Math.hypot(dx, dy); let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const d = l < 1e-9 ? Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]) : Math.abs((p[i][0] - p[a][0]) * dy - (p[i][1] - p[a][1]) * dx) / l; if (d > far) { far = d; at = i; } }
    if (far > e) { keep[at] = 1; open.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
// Thousandths of a degree, each point as the step from the one before.
const pack = (l) => { const o = []; let x = 0, y = 0; for (const p of l) { const a = Math.round(p[0] * 1000), b = Math.round(p[1] * 1000); if (o.length && a === x && b === y) continue; o.push(a - x, b - y); x = a; y = b; } return o; };
const JA = { Hokkaidō: '北海道' };

const prefs = [], near = [], home = [];
for (const r of rows('ne_10m_admin_1_states_provinces')) {
  const code = r.get('iso_a2');
  if (code === 'JP') { home.push([r.get('name_ja') || JA[r.get('name')] || r.get('name'), r.lines]); continue; }
  for (const l of r.lines) {
    const [x, y] = middle(l), A = Math.abs(area(l));
    if (x > 145.2 && x < 149.5 && y > 43.2 && y < 45.7) { home.push(['北海道', [l]]); continue; }   // as drawn on the maps of the Geospatial Information Authority of Japan
    if (A > .01) { const t = thin(l, .02).map(([a, b]) => [Math.max(BOX[0], Math.min(BOX[2], a)), Math.max(BOX[1], Math.min(BOX[3], b))]); if (Math.abs(area(t)) > .01) near.push(pack(t)); }
  }
}
for (const [n, lines] of home) { let p = prefs.find((q) => q.n === n); if (!p) prefs.push(p = { n, rings: [] }); p.rings.push(...lines); }
const out = prefs.map(({ n, rings }) => {
  const big = rings.filter((r) => Math.abs(area(r)) > .0006).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  return { n, c: middle(big[0]).map((v) => +v.toFixed(3)), p: big.map((r) => pack(thin(r, .0045))).filter((r) => r.length > 6) };
}).filter((p) => p.p.length);
const roads = [];
for (const r of rows('ne_10m_roads')) {
  const [x, y] = r.lines[0][0];
  if (+r.get('expressway') === 1 && x > 129.3 && x < 146 && y > 31 && y < 45.6 && !(x < 130 && y > 34.4)) for (const l of r.lines) roads.push(pack(thin(l, .004)));
}
const lakes = [];
for (const r of rows('ne_10m_lakes')) for (const l of r.lines) { const [x, y] = middle(l); if (x > 129 && x < 146 && y > 31 && y < 46 && Math.abs(area(l)) > .002) lakes.push(pack(thin(l, .004))); }
const file = JSON.stringify({ credit: 'Made with Natural Earth', prefs: out, near, roads, lakes });
writeFileSync(new URL('../../assets/launch/japan.json', import.meta.url), file);
console.log(out.length, 'prefectures,', roads.length, 'motorways,', lakes.length, 'lakes,', near.length, 'neighbours,', file.length, 'bytes');
console.log(out.map((p) => p.n).join(' '));
