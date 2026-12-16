import assert from 'node:assert/strict';
import { Race } from '../src/sim/race.js';
import { Track } from '../src/sim/track-core.js';
import { LAYOUTS } from '../src/sim/track.js';

function setup(id, laps = 1) {
  const track = new Track(LAYOUTS[id]);
  const o = {car:{}, ai:{grip:0.9}, s:0};
  const w = { track, events: [], place() {} };
  const race = new Race(w, {laps, entrants:[{car:o.car,o,name:'CPU'},{car:{},player:true,name:'YOU'}]});
  race.state = 'run';
  function tick(player, cpu, dt = 0.001) {
    w.s = (race.startS + player + race.L) % race.L;
    o.s = (race.startS + cpu + race.L) % race.L;
    race.update(w, dt);
  }
  const [cpu, player] = race.entrants;
  return { race, track, w, tick, player, cpu };
}

import { readFileSync } from 'node:fs';
// Exercise the exact UI row builder without loading Three/WebGL or the menu.
const main = readFileSync(new URL('../src/game/main.js', import.meta.url), 'utf8');
const result = main.match(/^function raceResult\(\) \{[\s\S]*?^\}/m)?.[0];
assert.ok(result);
const runResult = new Function('raceMode', 'LAY', 'fmtTime', result + ';return raceResult();');

for (const id of ['haruna', 'haruna_up', 'turnpike', 'sugo']) {
  const {race, track, tick, player, cpu} = setup(id,id==='sugo'?2:1);
  const f = track.raceLength*race.laps;
  const v = 25, cv = v*(f-250)/f;
  for (let i=0; i<Math.ceil((f/v+7)*1000); i++) {
    tick(-9+v*i/1000,-17+cv*i/1000);
    if (player.finish!=null && race.raceT-player.finish>3.99999) break;
  }
  assert.notEqual(player.finish,null);
  assert.equal(cpu.finish,null);
  const rows = runResult({race},LAYOUTS[id], t=>String(t)).rows;
  const left = f-cpu.progress;
  const eta = (race.raceT-player.finish)+left/(cpu.progress/race.raceT);
  assert.ok(left>150 && left<180);
  assert.equal(rows[1].time,'+'+eta.toFixed(1)+'（走行中）',id);
  console.log(id, rows[1].time, 'PASS');
}
