import assert from 'node:assert/strict';
import {makeRivalObservations} from '../src/game/enginesound/rivals.js';
import {CarAudio} from '../src/game/audio.js';
const C=343, equal=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,[a,b]);
const z=z=>({x:0,y:0,z});
const w=(id,p)=>({id,pos:typeof p==='number'?z(p):p,rpm:5400,cyl:4,thr:.5});
const get=(rows,id)=>rows.find(r=>r.car.id===id)?.doppler;
const id={}, other={};
const data=makeRivalObservations(), c=z(0), live=z(60);
equal(get(data.sample([w(id,live)],c,0,0),id),1);
live.z=54; // same mutable physics vector, fresh audio wrapper
equal(get(data.sample([w(id,live)],c,.1,0),id),C/(C-60));
live.z=60;
const joined=data.sample([w(id,live),w(other,20)],c,.2,0);
equal(get(joined,id),C/(C+60));equal(get(joined,other),1);
equal(get(data.sample([w(other,20),w(id,60)],z(5),.3,0),id),(C+50)/C);
equal(get(data.sample([w(id,65),w(other,25)],z(10),.4,0),id),1); // equal parallel speeds
equal(get(data.sample([w(id,17),w(other,26)],z(10),.45,0),id),1); // source teleport
equal(get(data.sample([w(id,18),w(other,27)],z(-80),.50,0),id),1); // listener teleport
equal(get(data.sample([w(id,19)],z(-82),.55,1),id),1); // camera cut
equal(get(data.sample([w(id,20)],z(-84),2,1),id),1); // background gap
data.reset();
equal(get(data.sample([w(id,21)],z(-70),2.1,1),id),1); // pause/rejoin
equal(get(data.sample([w(id,{x:40,y:0,z:21})],z(-70),2.2,1),id),1); // another jump
assert.equal(data.sample([w(id,NaN)],z(0),2.3,1).length,0);
assert.equal(data.sample([w(id,261)],z(0),2.4,1).length,0);

const a=new CarAudio();
const param=()=>({value:0,target:null,setTargetAtTime(v){this.target=v;},
  setValueAtTime(v){this.target=v;},linearRampToValueAtTime(v){this.target=v;},cancelScheduledValues(){}});
const node=()=>({Q:param(),frequency:param(),pan:param(),gain:param(),start(){},connect(n){return n;}});
a.ctx={currentTime:0,createOscillator:node,createGain:node,createBiquadFilter:node,createStereoPanner:node};
a.master=node();
const p={},q={},s={},u={};
const right={x:1,z:0};
a.opps([w(p,20),w(q,25),w(s,31),w(u,40)],c,right,0,0);
const voice=id=>a.oppV.find(v=>v.id===id);
const vp=voice(p),vq=voice(q),vs=voice(s);
equal(vp.o1.frequency.target,180);
const oldLP=vq.lp.frequency.target;
a.ctx.currentTime=.1;
a.opps([w(u,40),w(s,30),w(q,18),w(p,22)],c,right,.1,0);
assert.equal(voice(p),vp);assert.equal(voice(q),vq);assert.equal(voice(s),vs);
equal(vq.o1.frequency.target,180*C/(C-70));
const d=18, expectedLP=(300+180*(1.2+2.2*.5))/(1+d/120);
equal(vq.lp.frequency.target,expectedLP);assert.notEqual(oldLP,expectedLP);
equal(vp.o1.frequency.target,180*C/(C+20));
a.ctx.currentTime=.2;
a.opps([w(p,24),w(q,21),w(s,35),w(u,10)],c,right,.2,0);
assert.equal(voice(u),vs);assert.equal(voice(p),vp);assert.equal(voice(q),vq);
assert.equal(voice(s),undefined);equal(voice(u).o1.frequency.target,180); // range-entry teleport

a.oppsOff();
assert.equal(vp.g.gain.target,0);
a.opps([w(q,10)],c,right,.2,0);
equal(vq.o1.frequency.target,180);
assert.equal(a.oppV.filter(v=>v.id!==null).length,1);
assert.equal(vp.g.gain.target,0);
a.oppsOff(true);
assert.ok(a.oppV.every(v=>v.id===null));
console.log('PASS rival live Doppler: stable identity/voice ranking, directional motion, teleports, cuts, pause, no source filter retune');

// A real recovery through the track projection may move only 1 m. A speed
// threshold will not catch it, but the existing car control epoch does.
const epochs=makeRivalObservations();
const near=(pos,epoch)=>({...w(id,pos),epoch});
equal(get(epochs.sample([near(20,4)],c,0,0,9),id),1);
equal(get(epochs.sample([near(19,5)],c,1/60,0,9),id),1);
equal(get(epochs.sample([near(18,5)],c,2/60,0,9),id),C/(C-60)); // next real motion
equal(get(epochs.sample([near(17,5)],z(1),3/60,0,10),id),1); // player recovery
equal(get(epochs.sample([near(16,5)],z(1),4/60,0,10),id),C/(C-60));
console.log('PASS existing car control epochs reject even sub-metre/small source and listener recovery deltas');

const orbit=makeRivalObservations(), still=w(id,25);
equal(get(orbit.sample([still],z(-5),0,0,9,c),id),1);
equal(get(orbit.sample([still],{x:4,y:0,z:-2},1/60,1,9,c),id),1);
equal(get(orbit.sample([still],{x:4,y:0,z:2},2/60,1,9,c),id),1);
equal(get(orbit.sample([still],z(5),3/60,1,9,c),id),1); // rapid camera-only orbit
equal(get(orbit.sample([still],z(6),4/60,1,9,z(1)),id),(C+60)/C); // true listener approach
console.log('PASS artificial camera orbit muted as a velocity source without hiding vehicle transport motion');
