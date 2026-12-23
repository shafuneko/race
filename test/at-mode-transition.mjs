import assert from 'node:assert/strict';
import { autoGearbox, setAutomaticTransmission } from '../src/sim/control/transmission.js';

const c = {auto:true,gear:1,input:{brake:1,throttle:0},vLocal:{x:0,z:0},speed:0,wheels:[],
  spec:{idleRpm:800,redline:7000,wheelRadius:.3,gears:[3,2]},rpm:800,
  gearRatio:()=>3,inputShaft:()=>0,shift(){}};
const tick = n => { for(let i=0;i<n;i++) autoGearbox.call(c,.001); };
const nextMode = mode => setAutomaticTransmission(c, mode);
tick(440); assert.equal(c.gear,1);
nextMode(true); assert(c._revTimer > .43, 'reapplying unchanged AT settings does not cancel an active request');
nextMode(false); c.input.brake=0; tick(1000); nextMode(true);
c.input.brake=1; tick(15); assert.equal(c.gear,1, 'no inherited reverse request after MT');
tick(440); assert.equal(c.gear,-1, 'reverse still engages after a fresh hold');
c.input.brake=0; c.input.throttle=1; tick(190); assert.equal(c.gear,-1);
nextMode(false); nextMode(true); tick(15); assert.equal(c.gear,-1, 'even paused mode switches discard earlier forward request');
tick(190); assert.equal(c.gear,1);
console.log('PASS AT/MT mode transitions require a fresh pedal hold');
