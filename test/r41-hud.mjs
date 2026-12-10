import assert from 'node:assert/strict';
import {hudSpeedKmh,tcIndicator} from '../src/game/hud.js';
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
console.log(`PASS ${n} HUD speed and TCS indication cases`);
