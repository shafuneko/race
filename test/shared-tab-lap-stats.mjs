import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLaunchContext, stageR5LaunchStorage, launchPreferences } from '../src/game/launch-data.js';
import { writeReplayStore } from '../src/game/enginesound/replay-source.js';

const source = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/game/ui.js', import.meta.url), 'utf8');
function chunk(text, from, to) {
  const i = text.indexOf(from), j = text.indexOf(to, i + 1);
  assert.ok(i >= 0 && j > i, from);
  return text.slice(i, j);
}
const fixture = new Function('env', `
  const { localStorage, sessionStorage, persistence, r5, storeKey, launchPreferences, writeReplayStore } = env;
  const settings = {};
  const trackKey = 'sugo:TOY_86', curCode = () => trackKey;
  const world = { timing: {} }, noop = () => {};
  const hud = { sector: noop, lapCard: noop };
  const car = { spec: { engine: 'F', drive: 'RWD', gears: [] } }, raceMode = null;
  const captureReplayShaftEdge = noop, recordedReplayCuts = noop, recordedReplayLoad = noop, recordedReplayShaft = noop, medalFor = noop;
  let rec = [], recX = [], recShaft = null, recCut = [], recLoad = [], lastReplay = null, bestGhost;
  let bestReplayX, bestReplayBoost, bestReplayCut, bestReplayLoad, bestReplayShaft;
  let lapWithSavedHistory;
  const GHOST_HZ = 30, recordReplaySample = noop;
  ${chunk(source, 'function loadStore()', 'const settings = Object.assign')}
  store.bests ||= {};
  ${source.includes('let history = store.history') ? 'let history = store.history || [];' : ''}
  ${chunk(source, 'function visibleHistory()', 'function loadBest()')}
  ${chunk(source, 'function onEvent(e)', '// ---------- replay:')}
  const actions = { ${chunk(source, 'deleteRecords: () => {', '  toTitle:') } };
  const ctx = { car, history: visibleHistory, curCode }, board = {innerHTML: ''};
  const $ = id => id === 'board' ? board : {};
  const fmtTime = t => String(t), codeName = noop;
  ${chunk(uiSource, 'function renderPause()', 'let resetArm =')}
  const finish = (sectors, invalid = false) => onEvent({ type: 'lap', lap: { time: sectors.at(-1), sectors, invalid } });
  return { finish, erase: actions.deleteRecords, board() { renderPause(); return board.innerHTML; },
    settingsSave() { store.settings = {...store.settings, camera: 'hood'}; saveStore(store); } };
`);
for (const search of ['', '?physics=mf']) {
  const context = resolveLaunchContext(search), other = resolveLaunchContext(search ? '' : '?physics=mf');
  const key = 'sugo:TOY_86', otherKey = 'sugo:NIS_S15', row = (time, code = key) => ({time, code, date:time});
  const oldBest = {time:110, ghost:'saved-86'}, otherBest = {time:90, ghost:'saved-s15'};
  const original = JSON.stringify({ bests: {[key]:oldBest, [otherKey]:otherBest}, settings:{volume:.8}, history:[row(110),row(90,otherKey)],
    splits:{[key]:[36,37,37], [otherKey]:[30,31,29]} });
  const values = new Map([[context.store, original],[other.store, original]]);
  const localStorage = {getItem: k => values.get(k) ?? null, setItem: (k,v) => { values.set(k,v); }};
  function open() {
    const r5 = context.physics === 'r5', tx = r5 ? stageR5LaunchStorage(context, () => localStorage) : null;
    const tab = fixture({r5, localStorage, sessionStorage: tx?.storage, persistence: tx?.persistence, storeKey:context.store, launchPreferences, writeReplayStore});
    tx?.commit();
    return tab;
  }
  const a = open(), b = open(), read = () => JSON.parse(values.get(context.store));
  b.finish([32,67,100]);
  a.finish([35,71,105]);
  assert.deepEqual(read().history.map(h => h.time), [105,100,110,90]);
  assert.deepEqual(read().splits[key], [32,35,33]);
  assert.match(open().board(), /<span>100<\/span>.*<span>105<\/span>/);
  b.erase();
  a.settingsSave();
  const emptied = read();
  assert.equal(emptied.splits[key], undefined);
  assert.equal(emptied.bests[key], undefined);
  assert.deepEqual(emptied.bests[otherKey], otherBest);
  assert.deepEqual(emptied.splits[otherKey], [30,31,29]);
  assert.deepEqual(emptied.history.map(h => h.time), [90]);
  assert.match(open().board(), /class="empty"/);
  assert.equal(values.get(other.store), original);
  a.finish([37,72,108], true);
  assert.equal(read().splits[key], undefined);
  assert.match(open().board(), /class="empty"/);
  console.log(context.physics + ': shared history, sector minima, delete and Records reload OK');
}
