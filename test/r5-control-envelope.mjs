// Offline force envelope of the accepted R5 preview, not a controller or physics change.
import assert from 'node:assert/strict';
import {buildSpec} from '../src/sim/carspec.js';
import {TireModel} from '../src/sim/tire.js';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
const dt=.001,ks=[0,.005,.01,.015,.02,.03,.04,.05,.06,.07,.08,.09,.10,.12,.14,.16,.18,.20,.25,.30,.40,.50,.65,.8,1,1.25,1.5];
let cases=0,steps=0;const groups={};
for(const id of ['NIS_S15','TOY_86']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id);
 for(const front of [true,false]){
  const tm=new TireModel(front?sp.tire:sp.tireRear);
  const fz0=sp.mass*9.81*(front?sp.frontWeight:1-sp.frontWeight)/2,D0=tm.mu(fz0,1)*fz0;
  const opts={Cx:tm.Bx*tm.Cx*D0*tm.muX,Cy:tm.By*tm.Cy*D0,cells:16,length:.15,ratio:.75,v0:.25,tau:.005};
  for(const vx of [5,20])for(const mu of [.5,1])for(const lf of [.6,1.4])for(const angle of [0,5,15])for(const dir of [-1,1]){
   const fz=fz0*lf,D=tm.mu(fz,mu)*fz,vy=vx*Math.tan(angle*Math.PI/180);
   const curve=[];
   for(const k of ks){
    if(dir===-1&&k>1)continue;
    // Carcass is in series: at steady state qdot=0, so brush slip equals wheel slip.
    // This measures the steady envelope, not the transient ABS/TCS loop.
    const b=new FastWeakeningBrush(opts);let o,prev;
    const N=Math.ceil(Math.max(.15,8*.15/Math.max(.1,Math.abs(vx*(1+dir*k))))/dt);
    // Locked tread settles by plastic relaxation rather than material renewal.
    const count=Math.min(600,N);
    for(let i=0;i<count;i++){prev=o;o=b.step(dt,vx,vy,vx*(1+dir*k),D);steps++;}
    assert.ok(Number.isFinite(o.fx)&&Number.isFinite(o.fy)&&Math.hypot(o.fx,o.fy)<=D+1e-7);
    assert.ok(Math.hypot(o.fx-prev.fx,o.fy-prev.fy)<.005*D,'steady residual');
    curve.push({k,fx:dir*o.fx/D,fy:o.fy/D,sliding:o.sliding});
   }
   const peak=curve.reduce((a,b)=>b.fx>a.fx?b:a),target=curve.find(p=>p.fx>=.98*peak.fx);
   assert.ok(peak.fx>0&&target.k>0&&target.k<=peak.k);
   const key=(dir<0?'ABS':'TCS')+' '+angle+'deg';
   (groups[key]??=[]).push(target.k);
   console.log(JSON.stringify({case:'envelope',id,axle:front?'F':'R',vx,mu,lf,angle,dir,peakK:peak.k,targetK:target.k,peakFx:peak.fx,targetFy:target.fy,legacyPeak:tm.kPeak,lockFx:dir===-1?curve.at(-1).fx:null}));
   cases++;
  }
 }
}
for(const [group,values] of Object.entries(groups)){
 const sorted=values.sort((a,b)=>a-b);
 console.log(JSON.stringify({case:'targetSummary',group,count:sorted.length,min:sorted[0],median:(sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2,max:sorted.at(-1)}));
}
console.log('PASS '+cases+' steady force envelopes, '+steps+' brush steps');
