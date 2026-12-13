import assert from 'node:assert/strict';
import { assignRivalVoices, rivalVoiceControl } from '../src/game/enginesound/rival-voice.js';

function param(){
  return {events:[],setTargetAtTime(v,t,tau){this.events.push({kind:'target',v,t,tau});},
    setValueAtTime(v,t){this.events.push({kind:'set',v,t});},
    linearRampToValueAtTime(v,t){this.events.push({kind:'ramp',v,t});},
    cancelScheduledValues(t){this.events=this.events.filter(e=>e.t<t);}};
}
function slot(){
  const v={o1:{frequency:param()},o2:{frequency:param()},lp:{frequency:param()},
    g:{gain:param()},pan:{pan:param()},id:null};
  v.control=rivalVoiceControl(v);return v;
}
const A={},B={},C={},D={};
const p=(primary,level=.07)=>({primary,secondary:primary*.502,cutoff:primary*2,pan:primary>200?.6:-.5,level});
const assertEvent=(events,kind,v,t)=>assert.ok(events.some(e=>e.kind===kind&&e.v===v&&Math.abs(e.t-t)<1e-8),events);
const v=slot(), hz=v.o1.frequency, gain=v.g.gain;
v.control.update(A,p(400),1);
assertEvent(hz.events,'set',400,1);
assertEvent(gain.events,'set',0,1);
assertEvent(gain.events,'target',.07,1.012);
v.control.update(A,p(420),1.03);
assertEvent(hz.events,'target',420,1.03);
v.control.update(B,p(100),1.3);
assertEvent(hz.events,'set',100,1.31);
assertEvent(v.o2.frequency.events,'set',50.2,1.31);
assertEvent(v.lp.frequency.events,'set',200,1.31);
assertEvent(v.pan.pan.events,'set',-.5,1.31);
assertEvent(gain.events,'ramp',0,1.31);
assertEvent(gain.events,'target',.07,1.322);
assert.equal(v.control.ownerAt(1.308),A);
v.control.update(C,p(170,.06),1.305);
assert.ok(!hz.events.some(e=>e.v===100));
assertEvent(hz.events,'set',170,1.31);
assertEvent(gain.events,'target',.06,1.322);
assert.equal(v.control.ownerAt(1.3101),C);
v.control.update(C,p(180,.05),1.313);
assertEvent(hz.events,'target',180,1.313);
assertEvent(gain.events,'target',.05,1.322);
v.control.update(D,p(200,.05),1.317); // change during zero-gain filter settling
assertEvent(hz.events,'set',200,1.317);
assertEvent(gain.events,'target',.05,1.329);
assert.ok(!gain.events.some(e=>e.t===1.322&&e.kind==='target'));
v.control.update(A,p(390),1.6);
v.control.update(D,p(210),1.605); // revive the still-audible owner before the cut
assert.equal(v.control.ownerAt(1.615),D);
assert.ok(!hz.events.some(e=>e.v===390));
assertEvent(hz.events,'target',210,1.605);
assert.ok(gain.events.some(e=>e.kind==='set'&&e.t===1.605&&e.v>.01));
v.control.update(B,p(100),1.85);
v.control.release(1.854,true,.05); // stop while a future source is scheduled
assert.equal(v.control.ownerAt(2),null);
assert.ok(!hz.events.some(e=>e.v===100));
assertEvent(gain.events,'target',0,1.854);
assert.ok(gain.events.every(e=>e.t<=1.854));
console.log('PASS startup/fade/snap/settle, rapid replacement, old-owner revive, inactive release without stale automation');

const ss=[slot(),slot(),slot()], near=(...ids)=>ids.map(id=>({car:{id}}));
assignRivalVoices(ss,near(A,B,C),1);
const enqueue=(t)=>ss.forEach((x,i)=>x.id===null?x.control.release(t):x.control.update(x.id,p(100+50*i),t));
enqueue(1);
assignRivalVoices(ss,near(C,A,B),1.1);
assert.deepEqual(ss.map(x=>x.id),[A,B,C]);
enqueue(1.1);
assignRivalVoices(ss,near(B,C,D),1.2);enqueue(1.2);
assert.deepEqual(ss.map(x=>x.id),[D,B,C]);
assignRivalVoices(ss,near(A,D,B),1.205);enqueue(1.205);
assert.deepEqual(ss.map(x=>x.id),[A,B,D],'returning audible A outranks its own not-yet-heard reservation');
assert.equal(ss[0].control.ownerAt(1.209),A);
assert.equal(ss[1].control.ownerAt(1.209),B);
assert.equal(ss[2].control.ownerAt(1.209),C);
assert.ok(!ss[1].g.gain.events.some(e=>e.kind==='ramp'),'unchanged B never fades');
console.log('PASS stable ownership, nearest ordering and no interruption of unchanged occupants');
