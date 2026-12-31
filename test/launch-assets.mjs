// The launch screen shows a photograph of every car at every place, and each place on the map: a new course or car must bring its own.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { LAYOUTS, COURSE_ORDER } from '../src/sim/track.js';
import { CAR_ORDER } from '../src/sim/cars.js';
import { VIEWS } from '../src/game/launch/catalogue.js';
import { STAND_IN, PREFECTURE, RELIEF } from '../tools/launch-map/places.mjs';

const files = [
  ...COURSE_ORDER.flatMap((id) => CAR_ORDER.map((car) => `place-${id}_${car}`)), ...CAR_ORDER.map((car) => `place-wangan_night_${car}`),
  ...['calm', 'normal', 'chaos'].map((mood) => `place-yaho_${mood}`), ...CAR_ORDER.flatMap((car) => VIEWS.map(([view]) => `car-${car}_${view}`)),
  ...Object.keys(RELIEF).map((id) => `relief-${id}`),
];
const missing = []; for (const f of files) { const s = await stat(`assets/launch/${f}.webp`).catch(() => null); if (!s || s.size < 2000) missing.push(f); }
assert.deepEqual(missing, [], 'photographs are missing');

for (const id of COURSE_ORDER) {
  const [lat, lon] = LAYOUTS[id].geo || STAND_IN[id] || []; assert.ok(lat > 30 && lat < 46 && lon > 128 && lon < 146, `${id} has no place on the map`);
  assert.ok(LAYOUTS[id].real === undefined || !LAYOUTS[id].real || PREFECTURE[id], `${id} is real but has no prefecture`);
}
const japan = JSON.parse(await readFile('assets/launch/japan.json', 'utf8')); assert.equal(japan.prefs.length, 47);
console.log(`PASS ${files.length} photographs, ${COURSE_ORDER.length} places on the map, 47 prefectures`);
