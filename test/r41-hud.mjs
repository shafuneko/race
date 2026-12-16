import assert from 'node:assert/strict';
import {driftIndicator,fmtTime,hudSpeedKmh,tcIndicator} from '../src/game/hud.js';
let n=0;
for(const kmh of [0,20,100,160]) for(const deg of [0,15,30,45,60,90,135,180,-45]) {
 const a=deg*Math.PI/180, v=kmh/3.6;
 assert.equal(hudSpeedKmh({vLocal:{x:v*Math.sin(a),y:3,z:v*Math.cos(a)}}),kmh);n++;
}
for(const [tc,tcSport,cut,brake,expected] of [
 [true,true,.97,0,{label:'TC S 97%',active:true}],
 [true,true,0,600,{label:'TC S B',active:true}],
 [true,true,.6,600,{label:'TC S 60% B',active:true}],
 [true,false,0,0,{label:'TC',active:false}],
 [false,true,.97,600,{label:'TC',active:false}],
]){assert.deepEqual(tcIndicator({tc,tcSport,_tcCut:cut,wheels:[{tcB:brake}]}),expected);n++;}
for (const [time, sign, expected] of [
  [59.9994, false, '59.999'], [59.99999, false, '1:00.000'],
  [119.99999, true, '+2:00.000'], [-59.99999, true, '−1:00.000'],
  [125.432, false, '2:05.432'], [null, false, '-:--.---'],
]) { assert.equal(fmtTime(time, sign), expected); n++; }
let clock = 0;
for (let i = 0; i < 300000; i++) clock += 0.001;
assert.equal(fmtTime(clock), '5:00.000'); n++;
console.log(`PASS ${n} HUD speed, TCS and time format cases`);

for (const [beta, speed, enabled, assistActive, active] of [
  [-.872, 13, true, true, false], [15, 13, true, true, true],
  [-15, 13, true, true, true], [15, -5, true, true, false],
  [15, 13, false, true, false], [15, 13, true, false, false],
]) {
  const car = {vLocal: {x: Math.abs(speed) * Math.tan(beta * Math.PI / 180), z: speed}};
  assert.deepEqual(driftIndicator(car, {driftAssist: enabled}, {driftActive: assistActive}), {on: enabled, active});
}
