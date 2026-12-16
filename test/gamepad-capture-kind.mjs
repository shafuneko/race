import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';

const c = new Controls();
const pad = {id:'test pad',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],
  buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
c.pads = () => [pad];
let chosen;
function capture(padType) {
  chosen = undefined;
  c.capture = {kind:'pad',padType,done:({b})=>{chosen=b;c.capture=null;}};
  c.poll();
}
capture('a');
pad.buttons[0].pressed=true; c.poll();
assert(c.capture, 'steering capture ignores a button press');
pad.buttons[0].pressed=false; pad.axes[2]=1; c.poll();
assert.equal(chosen?.i, 2);
pad.axes[2]=0;
capture('b');
pad.axes[1]=.95; c.poll();
assert(c.capture, 'shift capture ignores stick motion');
pad.buttons[3].pressed=true; c.poll();
assert.deepEqual(chosen, {t:'b',i:3});
console.log('PASS incompatible pad inputs do not close binding capture');
