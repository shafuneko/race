import assert from 'node:assert/strict';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
import {brushForce} from './research/brush-steady.mjs';
import {splitBrush} from './research/brush-split.mjs';
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),a+' != '+b);
let n=0, fits=0, sumOld=0,sumNew=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id);
 for(const [axle,params] of [['F',sp.tire],['R',sp.tireRear]]){
  const tm=new TireModel(params);
  for(const fz of [500,2500,5000])for(const mu of [.4,1]){
   const D=tm.mu(fz,mu)*fz,Cx=tm.Bx*tm.Cx*D*tm.muX,Cy=tm.By*tm.Cy*D;
   const sample=(k,a)=>{
    const old=tm.forces(k,a,fz,mu,0,{});
    return {k,a,vx:20,vy:-20*a,tread:20*(1+k),fx:old.fx,fy:old.fy};
   };
   const train=[...[-.01,-.03,-.06,-.1,-.2,-.5,-1,.03,.1,.3,.7,1.5].map(k=>sample(k,0)),...[.01,.03,.06,.1,.2,.4,.8,1.2].map(a=>sample(0,a))];
   const hold=[...[-.015,-.045,-.08,-.15,-.35,-.75,.06,.2,.5,1].map(k=>sample(k,0)),...[.02,.045,.08,.15,.3,.6,1].map(a=>sample(0,a)),...[-.8,-.2,-.06,.06,.2,.8].flatMap(k=>[.05,.2,.6,1.2].map(a=>sample(k,a)))];
   const rms=(set,stick,slide)=>Math.sqrt(set.reduce((s,p)=>{
     const r=splitBrush(p.vx,p.vy,p.tread,Cx,Cy,stick*D,slide*D);
     return s+((p.fx-r.fx)/D)**2+((p.fy-r.fy)/D)**2;
   },0)/set.length);
   const baseline=rms(train,1,1);
   let best={stick:1,slide:1,err:baseline};
   for(let i=80;i<=160;i+=2)for(let j=50;j<=Math.min(120,i);j+=2){
    const err=rms(train,i/100,j/100);
    if(err<best.err)best={stick:i/100,slide:j/100,err};
   }
   assert.ok(best.err<=baseline+1e-12);
   const prev=rms(hold,1,1),after=rms(hold,best.stick,best.slide);sumOld+=prev;sumNew+=after;fits++;
   const Ds=best.stick*D,Dk=best.slide*D;
   for(const angle of [0,5,15,30,45,55,70,89,90])for(const ratio of [0,.05,.25,.5,.8,.95,1,1.2,2]){
    const v=20,vx=angle===90?0:v*Math.cos(angle*Math.PI/180),vy=v*Math.sin(angle*Math.PI/180),tread=vx*ratio;
    const o=splitBrush(vx,vy,tread,Cx,Cy,Ds,Dk),r=splitBrush(-vx,-vy,-tread,Cx,Cy,Ds,Dk);
    assert.ok([o.fx,o.fy,o.a].every(Number.isFinite));
    assert.ok(Math.hypot(o.fx,o.fy)<=Ds*(1+1e-12));
    assert.ok(o.fx*(tread-vx)-o.fy*vy>=-1e-8);
    near(o.fx,-r.fx);near(o.fy,-r.fy);
    if(ratio===0){near(o.fx,-Dk*vx/v);near(o.fy,-Dk*vy/v);}
    const equal=splitBrush(vx,vy,tread,Cx,Cy,D,D),old=brushForce(vx,vy,tread,Cx,Cy,D);
    near(equal.fx,old.fx);near(equal.fy,old.fy);n++;
   }
   if(id==='NIS_S15'&&axle==='R'&&fz===2500&&mu===1){
    console.log(JSON.stringify({case:'fit',id,axle,fz,mu,D,baselineTraining:baseline,...best,holdBefore:prev,holdAfter:after}));
    for(const k of [.01,.03,.06,.1,.2,.5,1]){
     const p=sample(-k,0),b=splitBrush(p.vx,p.vy,p.tread,Cx,Cy,Ds,Dk);
     console.log(JSON.stringify({case:'braking',k,legacy:p.fx,split:b.fx,adhesion:b.a}));
    }
   }
  }
 }
}
console.log(JSON.stringify({case:'aggregate',fits,meanHoldBefore:sumOld/fits,meanHoldAfter:sumNew/fits}));
console.log('PASS '+n+' split-friction invariants and '+fits+' surrogate fits');
