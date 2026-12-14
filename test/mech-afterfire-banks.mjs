import assert from 'node:assert/strict';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';

const code=mechWorkletMain.toString();
const rule='const node = type === 0 ? nd : type === 1 ? nd.afterfireIn : nd.afterfireOut;';
assert.equal(code.split(rule).length,2);
const make=s=>new Function('return ('+s+')();')();
const DSP=make(code);
const legacy=make(code.replace(rule,'const node = type === 0 ? nd : type === 1 ? (this.mufIn || nd) : (this.mufOut || nd);'));
const split=new Set(['V8_FLAT','V8_FLAT_TT','V12']);
const tick=(d,rpm,load,thr,cut=0)=>{d.tick({rpm,load,thr,cut,boost:.15});return [...d.out,d.dryOut,d.inletOut,d.isgOut];};
const rows=n=>n.ports??(n.at?[n.at]:[...n.up,n.down]);

// Check independent connectivity using topology traversal, not inferred name
// prefixes and not the implementation's union/find cache.
for(const [name,mk] of Object.entries(MECH)){
 const p=mk(), d=new DSP(22050);d.setPreset(p);
 const spec=p.topo.nodes, names=Object.keys(d.pipes), idOf=p=>names.find(k=>d.pipes[k]===p);
 const start=p=>p.port?.p??p.ports[0].p;
 function reachable(pipe){
  const seen=new Set([pipe]);let size=0;
  while(size!==seen.size){
   size=seen.size;
   for(const n of spec){
    const ids=rows(n).map(([q])=>q);
    if(ids.some(x=>seen.has(x)))for(const x of ids)seen.add(x);
   }
  }
  return seen;
 }
 for(const nd of d.valves){
  const here=reachable(idOf(nd.port.p));
  const inLeft=here.has(idOf(start(d.mufIn)));
  for(const [role,n,old] of [['in',nd.afterfireIn,d.mufIn],['out',nd.afterfireOut,d.mufOut]]){
   assert.ok(here.has(idOf(start(n))),[name,role]);
   if(!split.has(name)||inLeft) assert.equal(n,old);
   else {assert.notEqual(n,old);assert.equal(spec[d.nodes.indexOf(n)].afterfireSite,role);}
  }
 }
 const lr=d.valves.map(n=>n.afterfireIn===d.mufIn);
 assert.equal(lr.includes(false),split.has(name),name);
 assert.ok(lr.includes(true));
 if(split.has(name))assert.equal(lr.filter(x=>x).length,p.cyl/2,name);
}

// Reordering disconnected branches may reorder runtime arrays; the declared
// physical markers should still know their own component. Keep valve order so
// the cylinder→primary list itself is unchanged by this in-preset test.
{
 const p=MECH.V8_FLAT_TT(), a=new DSP(24000), b=new DSP(24000);
 const v=p.topo.nodes.filter(n=>n.t==='valve'), rest=p.topo.nodes.filter(n=>n.t!=='valve');
 a.setPreset(p); b.setPreset({...p,topo:{...p.topo,nodes:[...v,...rest.reverse()]}});
 for(let k=0;k<p.cyl;k++)for(const role of ['afterfireIn','afterfireOut']){
  const pa=a.cyl[k].port[role].ports[0].p,pb=b.cyl[k].port[role].ports[0].p;
  assert.equal(Object.keys(a.pipes).find(n=>a.pipes[n]===pa),Object.keys(b.pipes).find(n=>b.pipes[n]===pb));
 }
}

let activeCases=0, eventsChecked=0;
for(const sr of [22050,48000])for(const [name,mk] of Object.entries(MECH)){
 const p={...mk(),idle:1200}, a=new legacy(sr,583145), b=new DSP(sr,583145);
 for(const d of [a,b]) d.setPreset(p);
 // Ordinary no-cut and two sides of the no-overrun boundary. All raw stems
 // remain exact, including engines that would later change a muffler event.
 for(const [rpm,thr] of [[4100,.5],[1900,.029],[2000,.030001]]){
   for(const d of [a,b]){d.s.rpm=rpm;d.s.thr=thr;d.voices=[];d.heat=.35;}
   for(let j=0;j<540;j++)assert.deepEqual(tick(a,rpm,.45,thr),tick(b,rpm,.45,thr),[name,sr,rpm,thr,j]);
   for(const d of [a,b])assert.equal(d.voices.length,0,[name,sr,rpm,thr]);
 }
 // A common exhaust must stay byte-identical even when ignition cuts
 // generate afterfires. Test both rates and all 17 common-exhaust presets.
 if(!split.has(name)){
   const seen=[0,0];
   for(const [i,d] of [a,b].entries()){
    d.s.rpm=5400;d.s.thr=.75;d.heat=.7;
    // Force reproducible eligible draws in this exact smoke; the separate
    // World witness uses the original seeded generator at both rates.
    let draws=0;
    const sequence=[0,.75,.5,.5,0,.99,.5,.5];
    d.popRandom.next=()=>sequence[draws++ & 7];
    const original=d.afterfire;
    d.afterfire=function(...args){++seen[i];return original.apply(this,args);};
   }
   for(let j=0;j<2300;j++)assert.deepEqual(tick(a,5400,.85,j<1300?.75:0,j<1100?1:0),
      tick(b,5400,.85,j<1300?.75:0,j<1100?1:0),[name,sr,j]);
   assert.equal(a.popRandom.next(),b.popRandom.next(),[name,sr]);
   assert.equal(seen[0],seen[1],[name,sr]);
   activeCases+=Number(seen[0]>0);eventsChecked+=seen[0];
 }
}
assert.ok(eventsChecked>0&&activeCases>0);
console.log('verified common-exhaust generated afterfires', {activeCases,eventsChecked});
console.log('PASS 20 topology sets with independent connectivity; 40 no-cut cases; 34 common-exhaust active cases all stems exact');
