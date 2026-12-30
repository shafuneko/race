// The runtime and launcher share the retry state across asynchronous cleanup.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { TOWN } from '../src/game/launch-data.js';

const read = file => readFileSync(new URL('../src/game/' + file, import.meta.url), 'utf8');
const init = read('main.js');
const launch = read('launch-ui.js');
const draft = init.match(/^const currentDraft = [\s\S]*?^\}\);/m)?.[0];
const early = init.match(/^let contextLossDraft = .*;$/m)?.[0];
const lost = init.match(/renderer\.domElement\.addEventListener\('webglcontextlost', [\s\S]*?\}, \{ signal \}\);/)?.[0];
const home = launch.match(/window\.addEventListener\('rr:home',[\s\S]*?^\}\);/m)?.[0];
assert.ok(early && draft && lost && home, 'fixture must exercise the live runtime and launch handlers');

const listeners = {};
const addEventListener = (name, fn) => { listeners[name] = fn; };
const context = {
  raceMode: null, driveNight: false, traffic: null, TOWN, townMood: 'normal',
  signal: new AbortController().signal,
  settings: { car: 'NIS_S15', course: 'tsukuba1000', rOpps: 3, rLaps: 2, rLevel: 'ace', rGrid: 'mid' },
  draft: { mode: 'race', car: 'TOY_86', course: 'tsukuba1000', rOpps: 5, rLaps: 3 },
  renderer: { domElement: { addEventListener } },
  window: { addEventListener },
  document: { body: { classList: { add() {} } } },
  onExit(detail) { listeners['rr:home']({ detail }); },
  render() {}, error: false, step: 0, task: null, showSettings: false,
};
runInNewContext([early, home, lost].join('\n'), context);
listeners.webglcontextlost({ preventDefault() {} });
assert.equal(context.step, 2);
assert.equal(context.error, true);
assert.equal(context.draft.car, 'TOY_86');
assert.equal(context.draft.mode, 'race');

runInNewContext(draft + '\ncontextLossDraft = currentDraft;', context);
let prevented = 0;
listeners.webglcontextlost({ preventDefault() { prevented++; } });
assert.equal(prevented, 1);
assert.equal(context.step, 2);
assert.equal(context.error, true);
assert.equal(context.draft.car, 'NIS_S15');
assert.equal(context.draft.course, 'tsukuba1000');
assert.equal(context.draft.mode, 'timeattack');
assert.equal(context.draft.rOpps, 3);
assert.equal(context.draft.rLaps, 2);
context.settings.course = 'wangan';
context.traffic = {};
context.driveNight = true;
listeners.webglcontextlost({ preventDefault() {} });
assert.equal(context.draft.mode, 'drive');
assert.equal(context.draft.timeOfDay, 'night');
listeners['rr:home']({ detail: { draft: { mode: 'drive', course: TOWN.id, mood: 'calm' }, error: 'context lost' } });
assert.equal(context.error, true);
assert.equal(context.step, 2);
assert.equal(context.draft.course, TOWN.id);
assert.equal(context.townMood, 'calm');
console.log('PASS context loss retries with the current garage car, mode and race options.');
