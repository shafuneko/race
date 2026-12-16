import assert from 'node:assert/strict';
import { Race } from '../src/sim/race.js';

function finishTogether(sprint, playerFirst, ticksApart = false) {
  const s0 = 100, L = 1_000, finish = sprint ? 800 : s0;
  const world = {
    track: {length:L, layout:{startS:s0}, ds:1, N:L,
      sprint:sprint ? {finishS:finish} : null,
      hw:new Float32Array(L).fill(6), racingLine:()=>new Float32Array(L)},
    place() {}, events: [],
  };
  const car = {}, rival = {ai:{grip:0.9}, car:{}};
  const a = {car, player:true}, b = {car:rival.car, o:rival};
  // Browser supplies CPU entries before the player. Also test the opposite array order.
  const race = new Race(world, {laps:1, entrants:playerFirst ? [a,b] : [b,a]});
  race.state = 'run';
  const step = (p,c) => {
    world.s = p;
    rival.s = c;
    race.update(world,0.001);
  };
  step(s0-0.05,s0-0.05);
  step(s0+0.05,s0+0.05);
  for(let s=120;s<(sprint?800:1_100);s+=20) step(s%L,s%L);
  step(finish-0.02,finish-0.04);
  // Both cars cover 0.05 m this tick. Player crosses at 40%, CPU at 80%.
  step(finish+0.03, ticksApart ? finish-0.01 : finish+0.01);
  if(ticksApart) step(finish+0.08,finish+0.04);
  const events = world.events.filter(e => e.type === 'finish');
  assert.deepEqual(events.map(e => [e.player,e.pos]),[[true,1],[false,2]]);
  const [first,second] = race.order();
  assert.equal(first.player,true);
  assert.ok(Math.abs(second.finish-first.finish-(ticksApart?0.0008:0.0004))<1e-12);
  assert.equal(first.best,first.lapTimes[0]);
  step(finish+0.13,finish+0.09);
  assert.equal(world.events.filter(e=>e.type==='finish').length,2);
}
for(const sprint of [false,true]) {
  finishTogether(sprint,false);
  finishTogether(sprint,true);
  finishTogether(sprint,false,true);
}
console.log('Same-tick finish order: 6 circuit/sprint cases PASS');
