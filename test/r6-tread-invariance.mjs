import assert from 'node:assert/strict';
import {dot,cross,mul} from './research/suspension-jacobian.mjs';
import {makeSystem} from './research/frozen-3d-coupling.mjs';
import {tireKinematics} from './research/tire-contact-kinematics.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const make=()=>new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
let cases=0,steps=0,maxSlip=0,maxTread=0,maxCenter=0,maxForce=0,maxHistory=0,maxPower=0,maxLegacyForce=0,maxLegacyAdvection=0;
for(const bank of [-.2,0,.2])for(const steer of [-.3,0,.3])for(const speed of [-10,-1,0,1,10])for(const pitch of [-2,-1,1,2]){
 const n=[-Math.sin(bank),Math.cos(bank),0],l=[Math.cos(bank),Math.sin(bank),0],fwd=add(scale([0,0,1],Math.cos(steer)),scale(l,Math.sin(steer)));
 const wheels=[1,-1].flatMap(front=>[1,-1].map(side=>({center:[side*.76,-.24,front*1.25],axis:[0,-1,0],n,fwd,R:.3,I:1.2,mass:45,b:make()})));
 const a=makeSystem({mass:1120,inertiaWorld:[[1800,0,0],[0,2100,0],[0,0,500]],wheels,engineAxis:[1,0,0],engineI:.28}).contacts[0];
 // Identical local wheel-center velocity, absolute axial spin and tire frame.
 // Different body pitch/relative spin splits. These are two vehicle states,
 // not a claim that all other vehicle coordinates or kinetic energy are equal.
 const centerV=add(scale(fwd,speed),scale(a.axle,.7)),absSpin=(speed+.12)/a.R;
 const w=scale(a.axle,pitch),vA=[...centerV,0,0,0,0,0,0,0,0,absSpin,0,0,0];
 const bodyV=sub(centerV,cross(w,a.center)),vB=[...bodyV,...w,0,0,0,0,0,absSpin-pitch,0,0,0];
 const A=tireKinematics(a,vA,0,'absolute'),B=tireKinematics(a,vB,0,'absolute'),legacy=tireKinematics(a,vB,0,'relative');
 const vc=mul(a.full,vB),expected=add(centerV,scale(cross(a.axle,scale(n,-a.R)),absSpin));
 const err=Math.max(Math.abs(A.slipX-B.slipX),Math.abs(B.slipX+dot(vc,fwd)),Math.abs(B.slipY+dot(vc,a.axle)),Math.abs(legacy.slipX-B.slipX));
 maxSlip=Math.max(maxSlip,err);maxTread=Math.max(maxTread,Math.abs(A.tread-B.tread));maxCenter=Math.max(maxCenter,Math.abs(B.vx-speed),Math.hypot(...sub(vc,expected)));
 assert.ok(err<1e-12&&Math.abs(A.tread-B.tread)<1e-12&&Math.abs(B.vx-speed)<1e-12&&Math.hypot(...sub(vc,expected))<1e-12);
 maxLegacyAdvection=Math.max(maxLegacyAdvection,Math.abs(legacy.tread-B.tread));
 const ba=make(),bb=make(),bl=make();
 for(let k=0;k<100;k++){
  const dt=.001,D=k>=40&&k<50?0:3500;
  const oa=ba.step(dt,A.vx,A.vy,A.tread,D),ob=bb.step(dt,B.vx,B.vy,B.tread,D),ol=bl.step(dt,legacy.vx,legacy.vy,legacy.tread,D);
  const force=Math.hypot(oa.fx-ob.fx,oa.fy-ob.fy),history=Math.max(Math.abs(ba.qx-bb.qx),Math.abs(ba.qy-bb.qy),...ba.brush.x.map((x,j)=>Math.abs(x-bb.brush.x[j])/ba.brush.kx),...ba.brush.y.map((x,j)=>Math.abs(x-bb.brush.y[j])/ba.brush.ky),...ba.brush.z.map((x,j)=>Math.abs(x-bb.brush.z[j])));
  const F=add(scale(fwd,ob.fx),scale(a.axle,ob.fy)),power=Math.abs(dot(F,vc)+ob.fx*B.slipX+ob.fy*B.slipY);
  assert.ok(force<1e-7&&history<1e-9&&power<1e-8);
  maxForce=Math.max(maxForce,force);maxHistory=Math.max(maxHistory,history);maxPower=Math.max(maxPower,power);
  maxLegacyForce=Math.max(maxLegacyForce,Math.hypot(oa.fx-ol.fx,oa.fy-ol.fy));steps++;
 }
 cases++;
}
assert.equal(cases,180);assert.ok(maxLegacyForce>1&&maxLegacyAdvection>.5);
console.log(JSON.stringify({case:'treadInvariance',cases,steps,maxSlip,maxTread,maxCenter,maxForce,maxHistory,maxPower,maxLegacyForce,maxLegacyAdvection}));
console.log('PASS absolute tread advection and unchanged contact slip/power under local wheel-equivalent states');
