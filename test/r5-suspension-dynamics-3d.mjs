import assert from 'node:assert/strict';
import {geometry,evaluate,step,invariants,sub} from './research/suspension-dynamics-3d.mjs';
const make=(ground,gravity,damping,sloped)=>({mass:1120,inertia:[1800,2100,500],ground,gravity,wheels:[1,-1].flatMap(f=>[1,-1].map(s=>({base:[s*.76,-.24,f*1.25],axis:sloped?[-s*.12,-1,f*.08]:[0,-1,0],mass:45,k:34000,c:damping?2800:0,rest:.09,radius:.3,tireK:220000,tireC:damping?1800:0})))});
const state=(height,s,V=[0,0,0],W=[0,0,0],rates=[0,0,0,0],q=[0,0,0,1])=>[0,height,0,...q,...s,...V,...W,...rates,0];
const mag=a=>Math.hypot(...a);
let cases=0,steps=0,maxFreeP=0,maxFreeL=0,maxFreeE=0,maxFall=0,maxStatic=0,maxPower=0,maxForce=0,maxDrop=0;
function audit(p,y){const a=evaluate(p,y);maxPower=Math.max(maxPower,Math.abs(a.powerResidual));maxForce=Math.max(maxForce,a.forceResidual);assert.ok(Math.abs(a.powerResidual)<1e-7&&a.forceResidual<1e-8&&a.loss>=-1e-9);return a;}
for(const sloped of [false,true]){
 const p=make(false,0,false,sloped),start=state(2,[.02,.12,.05,.07],[3,.4,15],[.8,-.6,.4],[.2,-.4,.1,.3],[.1,.2,-.05,Math.sqrt(1-.0525)]);
 const initial=invariants(p,start),errors=[];
 for(const dt of [.002,.001,.0005]){
  let y=start.slice(),ep=0,el=0,ee=0;
  for(let i=0;i<Math.round(.4/dt);i++){y=step(p,y,dt);audit(p,y);const o=invariants(p,y);ep=Math.max(ep,mag(sub(o.P,initial.P)));el=Math.max(el,mag(sub(o.L,initial.L)));ee=Math.max(ee,Math.abs(o.E-initial.E));steps++;}
  assert.ok(ep<.01&&el<.03&&ee<.03,'free conservation '+JSON.stringify({dt,sloped,ep,el,ee}));
  errors.push(ee);maxFreeP=Math.max(maxFreeP,ep);maxFreeL=Math.max(maxFreeL,el);maxFreeE=Math.max(maxFreeE,ee);cases++;
  console.log(JSON.stringify({case:'free3D',dt,sloped,ep,el,ee}));
 }
 assert.ok(errors[2]<errors[0]*.1,'free timestep convergence');
 const fall=make(false,9.81,false,sloped),y=state(3,[.09,.09,.09,.09]);
 const err=mag(sub(audit(fall,y).rate.slice(11,21),[0,-9.81,0,0,0,0,0,0,0,0]));maxFall=Math.max(maxFall,err);assert.ok(err<1e-10);cases++;
}
const p=make(true,9.81,true,false),s=.09-p.mass*p.gravity/(4*p.wheels[0].k),defl=(p.mass+4*p.wheels[0].mass)*p.gravity/(4*p.wheels[0].tireK),H=.3+.24+s-defl;
maxStatic=mag(audit(p,state(H,[s,s,s,s])).rate.slice(11,21));assert.ok(maxStatic<1e-9);cases++;
for(const roll of [0,.05])for(const dt of [.001,.0005,.00025]){
 let y=state(H+.08,[s,s,s,s],[0,-.3,0],[0,0,0],[0,0,0,0],[0,0,Math.sin(roll/2),Math.cos(roll/2)]),initial=invariants(p,y),err=0,loss=0,peak=0,airborne=false;
 for(let i=0;i<Math.round(.6/dt);i++){
  y=step(p,y,dt);audit(p,y);const o=invariants(p,y);
  assert.ok(y.every(Number.isFinite)&&o.minLoad>=0&&o.loss>=loss-1e-9);
  err=Math.max(err,Math.abs(o.E+o.loss-initial.E));loss=o.loss;peak=Math.max(peak,o.maxLoad);airborne ||= o.minLoad===0;steps++;
 }
 assert.ok(err<3,'drop numerical energy defect '+JSON.stringify({roll,dt,err}));assert.ok(loss>0&&airborne&&peak>0);
 if(roll===0)assert.ok(mag(geometry(p,y).w)<1e-8,'symmetric landing');
 maxDrop=Math.max(maxDrop,err);cases++;
 console.log(JSON.stringify({case:'drop3D',roll,dt,err,loss,peak}));
}
console.log(JSON.stringify({case:'suspensionDynamics3D',cases,steps,maxFreeP,maxFreeL,maxFreeE,maxFall,maxStatic,maxPower,maxForce,maxDrop}));
console.log('PASS 3D moving suspension reference');
