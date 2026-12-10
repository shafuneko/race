// Usage: node test/refactor-input-parity.mjs /path/to/original/real-racing
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
if(!process.argv[2])throw new Error('Pass original project root');
const base=await import(pathToFileURL(resolve(process.argv[2],'src/game/input.js')));
const next=await import('../src/game/input.js');
const handlers=[]; let active;
globalThis.addEventListener=(name,fn)=>active[name]=fn;
globalThis.screen={orientation:{angle:0}};globalThis.window={orientation:0};
const controls=[base,next].map(m=>{active={};handlers.push(active);return new m.Controls();});
const pad=()=>({index:0,connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({pressed:false,value:0}))});
const pads=[pad(),pad()];controls.forEach((c,i)=>c.pads=()=>[pads[i]]);
let n=0;
function compare(){
 for(const c of controls)c.poll();
 const state=c=>({keys:[...c.keys],device:c.device,raw:c.raw,lookHeld:c.lookHeld,actions:c.actions,padPrev:c._padPrev,tiltVal:c.tiltVal});
 assert.deepEqual(state(controls[0]),state(controls[1]));n++;
}
function key(type,code){for(const h of handlers)h[type]({code,repeat:false,preventDefault(){},target:{tagName:'BODY'}});}
compare();key('keydown','KeyW');key('keydown','KeyA');compare();key('keyup','KeyA');key('keydown','KeyE');compare();
for(const p of pads){p.axes[0]=0.7;p.axes[1]=0.7;p.buttons[7].value=0.85;p.buttons[0].pressed=true;}compare();compare();
for(const p of pads){p.axes[0]=0;p.axes[1]=0;p.buttons[7].value=0;p.buttons[0].pressed=false;p.buttons[6].value=0.7;}compare();
for(const c of controls){c.touch.active=true;c.touch.steer=-0.4;c.touch.throttle=0.4;c.touch.brake=0.1;}compare();
for(const c of controls)c.settings.tilt=true;for(const h of handlers)h.deviceorientation({gamma:14,beta:0});compare();
for(const c of controls)c.touch.active=false;for(const h of handlers)h.blur();compare();
// Capture a gamepad button and axis; verify capture result and subsequent device precedence.
const results=[[],[]];controls.forEach((c,i)=>c.capture={kind:'pad',done(v){results[i].push(v);c.capture=null;}});compare();
for(const p of pads)p.buttons[3].pressed=true;compare();assert.deepEqual(results[0],results[1]);
controls.forEach((c,i)=>c.capture={kind:'pad',done(v){results[i].push(v);c.capture=null;}});compare();
for(const p of pads)p.axes[2]=0.9;compare();assert.deepEqual(results[0],results[1]);
console.log(`PASS: ${n} input polls, keyboard / gamepad / touch / tilt / binding capture identical.`);
