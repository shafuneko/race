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

for (const id of ['haruna', 'haruna_up', 'turnpike', 'sugo']) {
  const {race, track, w, tick, player, cpu} = setup(id);
  tick(-17, -9);
  assert.equal(race.order()[0], cpu);
  tick(-1, 1);
  tick(1, 5);
  tick(-0.1, 6);
  assert.equal(player.cross, 0, id+' start line crossed backwards');
  assert.ok(Math.abs(player.progress + 0.1) < 1e-8);
  assert.equal(race.order()[0], cpu);
  assert.equal(player.finish, null);
  tick(0.1, 7);
  assert.equal(player.cross, 1);
  const f = track.raceLength;
  for (let s = 5; s < f - 0.1; s += 10) tick(s, s);
  tick(f-0.1, f-0.1);
  tick(f+0.1, f-0.01);
  assert.notEqual(player.finish, null);
  assert.equal(cpu.finish, null);
  tick(f+0.2, f+0.1);
  tick(-1, f+1);
  assert.equal(w.events.filter(x => x.type === 'finish').length, 2);
  assert.equal(player.lapTimes.length, 1);
  console.log(id, 'start/rollback/recross/finish PASS');
}
