import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Timing } from '../src/sim/timing.js';
import { World } from '../src/sim/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { courseKeys } from '../src/game/course-keys.js';
import { setOffTrack } from '../src/sim/track-core.js';
import SUGO from '../src/data/courses/sugo.json' with { type: 'json' };
import { resolveLaunchContext, stageR5LaunchStorage } from '../src/game/launch-data.js';
import * as replaySource from '../src/game/enginesound/replay-source.js';
import * as replayCut from '../src/game/enginesound/replay-cut.js';
import * as replayShaft from '../src/game/enginesound/replay-shaft.js';

function model(sprint = false) {
  const track = { length: 600, layout: { startS: 350, sectors: [550, 150] },
    sprint: sprint ? { finishS: 280 } : null };
  const timing = new Timing(track), events = [];
  let t = 0;
  const check = (...types) => assert.deepEqual(events.splice(0).map(e => e.type), types);
  const tick = (r, allOff = false) => timing.update(t += 0.001, (350 + r + 1200) % 600, allOff, events);
  const forward = (a, b, allOff = false, ds = 5) => { for (let r = a; r <= b; r += ds) tick(r, allOff); };
  return { timing, events, tick, forward, check };
}

// Backward start crossing (including exactly on the line), then restart in either course type.
for (const sprint of [false, true]) {
  const { timing, tick, forward, check } = model(sprint);
  [-2, 0, 2, 0, -2, 0].forEach(r => tick(r));
  check('start', 'lapAbort', 'start');
  assert.equal(timing.best, null);
  assert.equal(timing.lastLap, null);
  forward(5, sprint ? 530 : 600);
  if (sprint) check('sector', 'sector', 'lap', 'best');
  else check('sector', 'sector', 'lap', 'best', 'start');
  assert.ok(timing.best.time > 0);
  assert.equal(timing.best.sectors.length, 3);
  assert.equal(timing.finished, sprint);
  if (sprint) {
    tick(535); tick(525); tick(530); check();
    timing.reset();
    tick(-5); tick(0); check('start');
  }
}

// The world coordinate wrap is not the timing start, and a small reversal at
// a sector gate doesn't restart the lap or count the same sector twice.
{
  const { tick, forward, check } = model();
  tick(-2); tick(0);
  forward(5, 205);
  tick(195); tick(200); forward(205, 600);
  check('start', 'sector', 'sector', 'lap', 'best', 'start');
}

// A pose projection jump must not look like a start or a finish.
{
  const { timing, tick, forward, check } = model();
  tick(-49); tick(49); check();
  tick(40); tick(20); tick(0); tick(-2); tick(0); check('start');
  forward(5, 555); check('sector', 'sector');
  tick(49); check('lapAbort');
  assert.equal(timing.best, null);
}

// Ordinary track-limits invalidation and manual restart remain intact.
{
  const { timing, tick, forward, check } = model();
  tick(-1); tick(0);
  forward(1, 41, true, 1); check('start', 'invalid');
  forward(42, 597); tick(600); check('sector', 'sector', 'lap', 'start');
  assert.equal(timing.lastLap.invalid, true);
  assert.equal(timing.best, null);
  timing.reset(); tick(-1); tick(0); check('start');
}

const source = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
function fragment(from, to) {
  const i = source.indexOf(from), j = source.indexOf(to, i + 1);
  assert.ok(i >= 0 && j > i, from + ' production source anchors');
  return source.slice(i, j);
}

// Use the browser application's actual recorder, event handlers and save/load
// functions with no renderer or audio device and a dedicated in-memory store.
const steps = fragment('const tm = world.timing, recordCut', 'const trace=deferredInspector') +
  '\nworld.step();\n' + fragment('if (recordCut) {', 'if(trace){lastTrace');
const body = fragment('const b64 =', 'const settings = Object.assign') +
  fragment('store.bests = store.bests || {}', 'store.setups = store.setups') +
  fragment('const GHOST_HZ =', 'function ghostSample') +
  fragment('function onEvent(e)', '// ---------- replay:') + `
  const car = world.car;
  loadBest();
  return { key: curCode(), setup: setupCode(), step() { ${steps} }, best() { return world.timing.best; },
    ghost() { return bestGhost; }, last() { return lastReplay; }, inspect() { return store; }, history: visibleHistory };
`;
const data = Object.create(null);
const backing = { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
function session(world, context, layout = SUGO) {
  const r5 = context.physics === 'r5', tx = r5 ? stageR5LaunchStorage(context, () => backing) : null;
  const env = { ...replaySource, ...replayCut, ...replayShaft, courseKeys, LAY: layout, world, settings: { course: 'sugo', engine: 'F', drive: 'RWD', motor: 'I6_NA', car: 'TOY_86' },
    raceMode: null, medalFor: () => null, hud: { resetSectors() {}, message() {}, sector() {}, lapCard() {} },
    r5, storeKey: context.store, sessionStorage: tx?.storage, persistence: tx?.persistence, localStorage: backing };
  const game = new Function(...Object.keys(env), body)(...Object.values(env));
  tx?.commit();
  return game;
}
function encode(floats) {
  return Buffer.from(floats.buffer, floats.byteOffset, floats.byteLength).toString('base64');
}

setOffTrack('real');
for (const search of ['', '?physics=mf']) {
  const context = resolveLaunchContext(search);
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', 'TOY_86'), SUGO, undefined, { tireMode: context.physics });
  world.respawn(SUGO.startS - 2);
  world.car.auto = world.timing.strict = true;
  world.events.length = 0;
  const before = data[context.store];
  const game = session(world, context);
  let phase = 0, furthest = 0;
  for (let i = 0; i < 8500 && world.timing.lapCount < 2; i++) {
    world.car.input.throttle = phase === 1 ? 0 : 1;
    world.car.input.brake = phase === 1 ? 1 : 0;
    game.step();
    assert.equal(world.allOff, false);
    const d = world.s - SUGO.startS;
    furthest = Math.max(furthest, Math.abs(d));
    if (phase === 0 && d > 1) phase = 1;
    if (phase === 1 && d < -1) phase = 2;
  }
  assert.equal(phase, 2);
  assert.equal(world.timing.lapCount, 2, 'forward return to start verified');
  assert.ok(furthest < 5, 'car stayed at the start line');
  assert.equal(world.timing.lastLap, null);
  assert.equal(game.best(), null);
  assert.equal(game.ghost(), null);
  assert.equal(game.last(), null);
  assert.equal(data[context.store], before, 'aborted lap never saves');

  const key = game.key, time = context.physics === 'r5' ? 5.672 : 6.060;
  const tm = world.timing, shortTrace = new Float32Array(Math.ceil(tm.L) + 2).fill(NaN);
  shortTrace[0] = 0;
  const short = { time, sectors: [time], trace: encode(shortTrace), ghost: encode(new Float32Array(16)) };
  const other = { time: 90, sectors: [30,60,90] };
  const seed = JSON.stringify({ bests: { [key]: short, 'other:TOY_86': other }, splits: { [key]: [time] },
    history: [{ code: key, time, invalid: false }] });
  data[context.store] = seed;
  const retry = session(world, context);
  assert.equal(retry.best(), null);
  assert.equal(retry.ghost(), null);
  assert.deepEqual(retry.history(), []);
  assert.deepEqual(retry.inspect().incompleteBests[key], short);
  assert.equal(data[context.store], seed, 'loading does not alter the backing store');

  // Feed a complete forward track history into the same recording boundary.
  // In this subcase only the projection is prescribed, not a driving model claim.
  tm.reset();
  let r = -2;
  world.step = () => {
    const s = SUGO.startS + r;
    const p = world.track.poseAt(s);
    world.car.pos.set(p.x, p.y, p.z);
    tm.update(world.t += .2, s, false, world.events);
    r += 5;
  };
  for (let i = 0; i < 800 && !retry.best(); i++) retry.step();
  assert.ok(retry.best().time > time, 'the first valid lap replaces the unusable best');
  assert.equal(retry.best().sectors.length, 3);
  assert.ok(retry.ghost().length >= 16);
  // The #67 recorder must keep both crossing samples even as the next lap starts.
  const first = world.track.poseAt(SUGO.startS + 3);
  for (const ghost of [retry.ghost(), retry.last().g]) {
    assert.deepEqual(Array.from(ghost.subarray(0, 3)), [first.x, first.y, first.z].map(Math.fround));
    assert.deepEqual(Array.from(ghost.subarray(-8, -5)), [world.car.pos.x, world.car.pos.y, world.car.pos.z].map(Math.fround));
  }
  const reloaded = session({ timing: new Timing(world.track), car: world.car }, context);
  assert.equal(reloaded.best().time, retry.best().time);
  assert.deepEqual(reloaded.ghost(), retry.ghost());
  assert.deepEqual(reloaded.inspect().incompleteBests[key], short);
  assert.deepEqual(reloaded.inspect().bests['other:TOY_86'], other);
  assert.equal(reloaded.inspect().splits[key].length, 3);
  assert.deepEqual(reloaded.history().map(h => h.time), [retry.best().time]);

  // A station revision changes the record key, not the tuning or stored old record.
  const oldBlob = data[context.store];
  const revised = session({ timing: new Timing(world.track), car: world.car }, context, { ...SUGO, timingRevision: 2 });
  assert.equal(revised.key, 'sugo:v2:TOY_86');
  assert.equal(revised.setup, reloaded.setup);
  assert.equal(revised.best(), null);
  assert.equal(revised.ghost(), null);
  assert.deepEqual(revised.inspect().incompleteBests[key], short);
  assert.equal(data[context.store], oldBlob);
}
const r5 = JSON.parse(data[resolveLaunchContext('').store]);
const mf = JSON.parse(data[resolveLaunchContext('?physics=mf').store]);
assert.notEqual(r5.incompleteBests['sugo:TOY_86'].time, mf.incompleteBests['sugo:TOY_86'].time);
// Exercise the real replay action dispatch without a browser/audio device.
const replayAction = new Function('replay', 'controls', 'audio', 'RCAM', 'stopReplay',
  fragment('  if (replay) {\n    for (const a of controls.take()) {', '  for (const a of replay ? [] : controls.take())'));
const controls = { actions: [], take() { return this.actions.splice(0); } };
const audio = { muted: true, toggleMute() { this.muted = !this.muted; } };
const replay = { mode: 0, cam: 1 };
let stopped = false;
controls.actions.push('mute', 'camera', 'mute', 'pause');
const seen = [];
audio.toggleMute = () => { audio.muted = !audio.muted; seen.push(audio.muted); };
replayAction(replay, controls, audio, ['TV', 'CHASE'], () => { stopped = true; });
assert.deepEqual(seen, [false, true]);
assert.deepEqual(replay, { mode: 1, cam: -1 });
assert.ok(stopped && audio.muted);
console.log('Time Attack: full circuit/sprint gates, reversals, track limits, R5/MF repro, and isolated save/reload, course revisions and replay mute dispatch OK');
