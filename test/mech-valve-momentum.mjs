import assert from 'node:assert/strict';
import {mechWorkletMain} from '../src/game/enginesound/mech.js';
import {MECH} from '../src/game/enginesound/mechpresets.js';

function expose(source) {
  assert.ok(source.includes('return EngineDSP;'));
  return new Function('return (' + source.replace('return EngineDSP;', 'return {EngineDSP,turb,floorGas};') + ')();')();
}
const code=mechWorkletMain.toString(), {EngineDSP,turb,floorGas}=expose(code);
const without=expose(code.replace('(receiverSpeed ?? v)', 'v')).EngineDSP;
const rho=.745878751417057, c=358.5749572962395, v=270.7731520185758, sr=22050;
const S=Math.PI*.042**2/4, cf=.02, cd=.62;
const tiny=3.687821339601533e-17, Q=cd*tiny*v, Z=rho*c/S;
const source=(A, speed, receiverSpeed, value=.75)=> {
  const st={i1:0,i2:0};
  let draws=0;
  const p=turb(st,speed,Math.sqrt(4*A/Math.PI),rho,c,sr,cf,()=>{draws++; return value;},receiverSpeed);
  return {p,draws,st};
};
const almost=(a,b,tol=1e-13)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),[a,b]);
const checkRatio = (A,v0,flow)=>{
  const old=source(A,v0,undefined), next=source(A,v0,Math.abs(flow)/S);
  assert.equal(old.draws,next.draws);
  assert.deepEqual(old.st,next.st);
  if(old.p) assert.ok(Math.abs(next.p/old.p - Math.abs(flow)/(S*v0)) <= 4e-15*Math.abs(flow)/(S*v0));
  return [old.p,next.p];
};
const [pOld,p]=checkRatio(tiny,v,Q);
assert.ok(pOld>10 && p<2e-11);
assert.ok(p*p/Z < .5*rho*Q*v*v);
assert.equal(source(0,0,0).draws,0);
assert.equal(source(tiny,0,0).p,0);
assert.equal(source(tiny,.50000001,0).p,0);
for(const d of [-1e-8,0,1e-8]){
  const speed=.5+d;
  const old=source(.0008,speed,undefined), now=source(.0008,speed,cd*.0008*speed/S);
  assert.equal(now.draws,Number(speed>.5)); // still the same draw/filter gate
  assert.deepEqual(now.st,old.st);
}
let previous=Infinity;
for(const A of [S/cd,.8*S,.2*S,1e-5,1e-7,1e-10,1e-14,tiny,1e-22]){
  const [,x]=checkRatio(A,v,cd*A*v);
  assert.ok(Math.abs(x)<=previous); previous=Math.abs(x);
}
const area=.00064, speed=210, flow=cd*area*speed;
assert.deepEqual(checkRatio(area,speed,flow),checkRatio(area,speed,-flow));
const cap=1.1*c;
checkRatio(area,cap,1.6*cd*area*cap); // use actual solved flow under the bounded jet-speed proxy
const floored={m:1e-20,E:1e-20};
floorGas(floored);
almost(floored.m,1e-7);almost(floored.E,floored.m*718*150);
console.log('PASS compact-valve fixed-Mach aperture limit, equal reverse strength, gate/draw/filter unchanged and unit/power sanity', {pOld,p,ratio:p/pOld});

for(const mk of Object.values(MECH)){
 const d=new EngineDSP(sr); d.setPreset(mk());
 for(const n of [...d.valves,...d.ivalves]){
   assert.ok(n.port.A>0 && Number.isFinite(n.invReceiverArea));
   assert.equal(n.invReceiverArea,1/n.port.A);
 }
}
for(const key of ['V8_FLAT_TT','F4_NA','R2_ROTARY']){
 const d=new EngineDSP(sr,215317), ref=new without(sr,215317);
 const P={...MECH[key](),flowNz:0};
 for(const a of [d,ref]) a.setPreset(P);
 let pos=0,neg=0,closed=0;
 const pops=[[],[]];
 const cmp=a=>[a.out[0],a.out[1],a.dryOut,a.inletOut,a.isgOut];
 d.onPop=st=>pops[0].push(st); ref.onPop=st=>pops[1].push(st);
 for(let i=0;i<4200;i++){
   const tg={rpm:i<2600?6200:5300,thr:i<2500?.8:0,load:i<2500?.78:0,cut:0,boost:i<2200?.75:.2};
   d.tick(tg);ref.tick(tg);
   assert.deepEqual(cmp(d),cmp(ref)); // valve residual/pressure/mass paths and other source lanes exact with zero flow gain
   for(const n of d.valves) { pos+=n.u>0;neg+=n.u<0;closed+=n.u===0; }
   for(const cy of d.cyl) {
     assert.ok(Number.isFinite(cy.g.m) && cy.g.m>=1e-7);
     assert.ok(Number.isFinite(cy.g.E) && cy.g.E>0);
   }
 }
 assert.ok(!d.bad && !ref.bad && pos && neg && (closed || key==='R2_ROTARY'),[key,pos,neg,closed]);
 assert.deepEqual(pops[0],pops[1]);
}
console.log('PASS all receiver-area bindings, real closed/forward/reverse valvetrain, stable gas floors and exact zero-gain A/B');
