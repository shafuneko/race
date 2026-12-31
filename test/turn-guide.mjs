// The corner guidance: which way each turn goes, how tight it is, and what is announced from where.
import assert from 'node:assert/strict';
import { LAYOUTS, COURSE_ORDER, Track } from '../src/sim/track.js';
import { CARS } from '../src/sim/cars.js';
import { buildSpec } from '../src/sim/carspec.js';
import { idealLap } from '../src/sim/laptime.js';
import { findTurns, TurnGuide, turnArrow, turnName } from '../src/game/turn-guide.js';

let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };
const spec = buildSpec('F', CARS.NIS_S15.drive || 'RWD', null, 'I6_NA', 'NIS_S15');

for (const id of COURSE_ORDER) {
  const t = new Track(LAYOUTS[id]), turns = findTurns(t), L = t.N * t.ds;
  ok(turns.length > 1, `${id} has turns`);
  ok(turns.every((q, i) => q.s >= 0 && q.s < L && q.end > q.s && (!i || q.s >= turns[i - 1].s)), `${id}: in order`);
  ok(turns.every((q) => (q.dir === 1 || q.dir === -1) && q.r > 5 && q.r <= 240 && q.deg >= 17), `${id}: direction, radius, angle`);
  if (t.sprint) ok(turns.every((q) => q.end <= L + 1), `${id}: a one-way road does not join its ends`);
  else { let sum = 0; for (let i = 0; i < t.N; i++) sum += t.k[i] * t.ds; ok(Math.abs(Math.abs(sum) - 2 * Math.PI) < .4 || Math.abs(sum) < .4, `${id}: closes on itself (${sum})`); }
}

// Suzuka: the first corner goes right, the S curves that follow start to the left, and the hairpin goes left.
const suzuka = new Track(LAYOUTS.suzuka), guide = new TurnGuide(suzuka), lap = idealLap(suzuka, spec);
const from = (s) => guide.ahead(s, 0, 1e5).turn;
const line = LAYOUTS.suzuka.startS, esses = guide.turns.filter((q) => q.s > line).slice(0, 6).map((q) => q.dir);
assert.deepEqual(esses, [-1, -1, 1, -1, 1, -1], 'corners one and two go right, then left, right, left, right'); n++;
ok(guide.turns.some((q) => q.dir === 1 && q.deg > 140 && q.r < 40), 'the hairpin');
// Fuji: a long straight, then a tight right-hander.
const fuji = new TurnGuide(new Track(LAYOUTS.fuji)), first = fuji.ahead(LAYOUTS.fuji.startS, 0, 1e5).turn; ok(first.dir === -1 && first.r < 45, `TGR corner ${turnName(first)}`);

// The speed told is a round figure below the ideal lap's slowest point in the turn.
guide.pace(lap.v);
for (const q of guide.turns) { let least = Infinity; for (let i = Math.floor(q.s / suzuka.ds); i <= q.end / suzuka.ds; i++) least = Math.min(least, lap.v[i % suzuka.N] * 3.6); ok(q.speed % 5 === 0 && q.speed >= 20 && q.speed <= Math.max(20, least + 1), `${turnName(q)}: ${q.speed} of ${least}`); }

// Going round: the distance falls to zero, then the next turn is announced, all the way across the line.
let last = null, changes = 0;
for (let s = 0; s < guide.length; s += 5) {
  const a = guide.ahead(s, 150, 1e5); assert.ok(a && a.distance >= 0 && a.distance < guide.length);
  if (last && a.turn === last.turn) assert.ok(a.distance <= last.distance + 1e-6, `at ${s} m the turn moves away`); else if (last) changes++;
  last = a;
}
ok(changes >= guide.turns.length - 1, 'every turn has its moment');
ok(guide.ahead(guide.length - 1, 0, 1e5).turn === from(0), 'across the line the first corner is next');
// "Slow down" depends on speed and distance, and stops once slow enough.
const t1 = from(line); ok(guide.ahead(t1.s - 40, t1.speed + 90).slow && !guide.ahead(t1.s - 40, t1.speed).slow && !guide.ahead(t1.s - 700, t1.speed + 30).slow, 'braking');
ok(guide.ahead(t1.s - 100, 0, 50) === null, 'nothing is announced from too far');
// Right and left arrows mirror each other.
ok(!/NaN|undefined/.test(turnArrow(1, 90) + turnArrow(-1, 180)) && turnArrow(1, 90) !== turnArrow(-1, 90), 'arrows');
console.log(`PASS ${n} corner guidance checks on ${COURSE_ORDER.length} courses`);
