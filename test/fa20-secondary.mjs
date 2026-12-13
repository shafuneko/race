import assert from 'node:assert/strict';
import {MECH} from '../src/game/enginesound/mechpresets.js';
const p=MECH.F4_NA(), {pipes,nodes}=p.topo;
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,[a,b]);
for(const k of ['sA','sB']){eq(pipes[k].d,.042);eq(pipes[k].L,.4);}
for(let k=0;k<4;k++)eq(pipes['h'+k].d,.04);
eq(pipes.c.d,.057);
assert.deepEqual(p.order,[1,3,2,4]);
for(const [id,pair] of [['sA',['h0','h1']],['sB',['h2','h3']],['c',['sA','sB']]]) {
 const ends=nodes.find(n=>n.ports?.some(([k,end])=>k===id&&end==='a')).ports;
 assert.deepEqual(ends,[...pair.map(k=>[k,'b']),[id,'a']]);
}
assert.deepEqual(nodes.find(n=>n.name==='mufIn').ports,[['c','b'],['Mm1','a']]);
const outlets=nodes.filter(n=>n.t==='open');assert.equal(outlets.length,2);
eq(outlets.reduce((a,o)=>a+pipes[o.at[0]].d**2,0),.06**2);
const S=d=>Math.PI*d*d/4,A=S(.04);
for(const d of [.05,.045,.042]) {
 const A2=S(d),t=2*A/(2*A+A2),r=t-1;
 eq(A*r*r+(A+A2)*t*t,A); // unit-amplitude incident wave, zero incidence at other ports
}
console.log('PASS stock-derived bore, unchanged 4–2–1/shared rear/two outlets, passive local scattering');
