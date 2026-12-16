import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Race } from '../src/sim/race.js';

// Run the production HUD update with minimal elements, without WebGL.
const hudSource = readFileSync(new URL('../src/game/hud.js', import.meta.url), 'utf8');
const hudMethods = hudSource.slice(hudSource.indexOf('  raceUpdate('), hudSource.indexOf('  raceClear('));
assert.ok(hudMethods.includes('gapA'));
const els = Object.create(null);
const $ = id => els[id] ||= {classList:{contains:()=>false}, children:[]};
const {raceUpdate} = new Function('$','fmtTime','return ({'+hudMethods+'});')($,String);
const hud = {_cache:{}, _set(el,key,v){el.textContent=v;}};

const L = 13_300, s0=250, f=8_280;
const world = {
  track: {length:L, layout:{startS:s0}, ds:1, N:L, sprint:{finishS:s0+f},
    hw:new Float32Array(L).fill(6), racingLine:()=>new Float32Array(L)},
  place() {}, events: [],
};
const car={}, rival={ai:{grip:0.9},car:{}};
const entries=[{car:rival.car,o:rival,short:'CPU'},{car,player:true,short:'YOU'}];
const race = new Race(world,{laps:3,entrants:entries});
const [cpu,you]=race.entrants;
race.state='run';
const step = (p,c,dt=0.001) => {
  world.s=s0+p;
  rival.s=s0+c;
  race.update(world,dt);
};
step(-0.03,-0.03);
step(0.03,0.03);
for(let d=20;d<f-1;d+=20) step(d,d,0.5);
step(f-40.03,f-0.03);
step(f-39.97,f+0.03);
raceUpdate.call(hud,0.25,race,you,()=>40);
assert.equal(els.gapA.textContent,'+1.0','HUD gap is about 40 m / 40 m/s');
assert.ok(!els.tower.innerHTML.includes('+1 LAP'),'one-way race has no lapping');
assert.equal(cpu.progress,f);
assert.equal(race.order()[0],cpu);
step(f-1,f+250);
assert.equal(cpu.progress,f,'a finished CPU cannot gain progress in runoff');
const restarted = new Race(world,{laps:1,entrants:entries});
assert.deepEqual(restarted.entrants.map(e=>[e.progress,e.finish]),[[0,null],[0,null]]);
console.log('Sprint HUD: finish gap, frozen progress, and clean re-grid PASS');
