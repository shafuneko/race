import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { CarAudio } from '../src/game/audio.js';
import { buildSpec } from '../src/sim/carspec.js';

const Engine = new Function('return (' + mechWorkletMain.toString() + ')();')();
const p = {...MECH.F6_NA(), flowNz: 0, jet: 0, idle: 1000, redline: 8400};
const q = {rpm:4200,thr:.5,load:.5,cut:0,boost:0};
const snap = (d) => [d.theta, d.man.p, d.heat, [...d.out], d.dryOut,
  d.cyl.map(c => [c.g.m,c.g.E,c.mb,c.mTrap,c.burnF,c.burnStart,c.burnDur,c.unb,c.nFire])];
for (const sr of [22050,24000,44100,48000]) {
  const a=new Engine(sr,531841), b=new Engine(sr,531841);
  a.setPreset(p);b.setPreset(p);
  b.flowRandom.next(); // one inaudible gated draw; no gas forcing in fixture
  for (let i=0;i<3500;i++) { a.tick({...q}); b.tick({...q}); }
  assert.deepEqual(snap(a),snap(b));
  assert.equal(a.combRandom.next(),b.combRandom.next());
  assert.equal(a.popRandom.next(),b.popRandom.next());

  // A deterministic reset affects only this instance. Different presets
  // naturally use different numbers of random cylinder scalars during setup.
  b.setPreset(MECH.V8_FLAT_TT());
  b.flowRandom.next();b.popRandom.next();b.combRandom.next();
  b.setPreset(p);
  const clean = new Engine(sr,531841);clean.setPreset(p);
  assert.deepEqual(b.cyl.map(c=>c.scale),clean.cyl.map(c=>c.scale));
  for (let i=0;i<25;i++) {
    for (const k of ['combRandom','flowRandom','popRandom'])
      assert.equal(b[k].next(),clean[k].next());
  }
}
const d=new Engine(24000);
const audio=new CarAudio();audio.mech=true;let resets=0;
audio.sim={port:{postMessage:({type,p})=>{assert.equal(type,'preset');resets++;d.setPreset(p);}}};
const toy=buildSpec('F','RWD',null,'I6_NA','TOY_86');
const mcl=buildSpec('M','RWD',null,'I6_NA','MCL_720S');
audio.setEngine(toy);
audio.ext=.25; audio.listen={dist:0,doppler:1}; audio.setEngine({...toy}); // onboard replay
audio.ext=1; audio.listen={dist:20,doppler:.96}; audio.setEngine({...toy}); // TV replay
assert.equal(resets,1,'replay/view selection does not reset same-car streams');
audio.setEngine(mcl);assert.equal(resets,2,'garage engine change resets streams');
audio.setEngine(toy);assert.equal(resets,3,'switch back has fresh reproducible preset');
assert.deepEqual(d.cyl.map(c=>c.scale), (()=>{const x=new Engine(24000);x.setPreset({...MECH.F4_NA(),redline:toy.redline,idle:toy.idleRpm,levelMax:24});return x.cyl.map(c=>c.scale);})());
console.log('PASS per-engine draw isolation, four rates, deterministic preset reset and replay no-reset');
