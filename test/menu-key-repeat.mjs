import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/game/ui.js', import.meta.url), 'utf8');
const binding = source.match(/  scoped\(window, 'keydown', \(e\) => \{[\s\S]*?\n  \}\);/)[0];
const counts = { closes:0, clicks:0, moves:0 };
const document = {activeElement:{tagName:'BUTTON',dataset:{},click(){counts.clicks++;}}};
let listener;
new Function('scoped', 'window', 'document', 'isOpen', 'move', 'close', 'current', binding)(
  (_w,_t,handle) => {listener=handle;}, {}, document, () => true,
  () => counts.moves++, () => counts.closes++, 'pause');
for (const code of ['Escape','Backspace','Enter']) {
  let prevented = false;
  listener({code,repeat:true,preventDefault(){prevented=true;}});
  assert(prevented);
}
assert.deepEqual(counts,{closes:0,clicks:0,moves:0});
for (const code of ['Escape','Backspace','Enter']) listener({code,repeat:false,preventDefault(){}});
listener({code:'ArrowRight',repeat:true,preventDefault(){}});
assert.deepEqual(counts,{closes:2,clicks:1,moves:1});
console.log('PASS repeated action keys are ignored, navigation repeats are kept');
