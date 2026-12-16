import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/game/launch-ui.js',import.meta.url),'utf8');
const loop=src.slice(src.indexOf('const map={0:'),src.indexOf("window.addEventListener('rr:home'"));
const keyboardCalls=[];
const pad=()=>({connected:true,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false}))});
const devices=[pad(), pad()];
const pulses=new Function('document','gamepadSlots','controls','requestAnimationFrame',loop+';return pads;')(
  {body:{classList:{contains:()=>true}}},()=>devices,key=>keyboardCalls.push(key),()=>{});
devices[1].buttons[0].pressed=true; pulses(10);
devices[0].buttons[0].pressed=true; pulses(20);
assert.deepEqual(keyboardCalls,['Enter'],'connected second device works and shared confirm does not double-fire');
devices[0].buttons[0].pressed=false; devices[1].buttons[0].pressed=false; pulses(30);
devices[0].buttons[0].pressed=true; pulses(40);
devices[1].axes[1]=1; pulses(50); pulses(450);
assert.deepEqual(keyboardCalls,['Enter','Enter','ArrowDown','ArrowDown'],'first device works and second device can hold a direction');
console.log('PASS multi-pad title navigation');
