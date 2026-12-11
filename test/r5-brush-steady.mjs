import assert from 'node:assert/strict';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
import {brushForce} from './research/brush-steady.mjs';
const rad=Math.PI/180;
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),a+' != '+b);
let count=0;
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id);
 for(const [axle,params] of [['F',sp.tire],['R',sp.tireRear]]){
  const tm=new TireModel(params);
  for(const fz of [500,2500,5000])for(const mu of [.4,1]){
   const D=tm.mu(fz,mu)*fz,Cx=tm.Bx*tm.Cx*D*tm.muX,Cy=tm.By*tm.Cy*D;
   for(const speed of [2,20,35])for(const angle of [0,5,15,30,45,55,70,89,90])for(const ratio of [0,.05,.25,.5,.8,.95,1,1.2,2]){
    const vx=angle===90?0:speed*Math.cos(angle*rad),vy=speed*Math.sin(angle*rad),tread=vx*ratio;
    const o=brushForce(vx,vy,tread,Cx,Cy,D),r=brushForce(-vx,-vy,-tread,Cx,Cy,D);
    assert.ok([o.fx,o.fy,o.adhesion,o.slideLoad].every(Number.isFinite));
    assert.ok(o.adhesion>=0&&o.adhesion<=1&&o.slideLoad>=0&&o.slideLoad<=1);
    assert.ok(Math.hypot(o.fx,o.fy)<=D*(1+1e-12));
    assert.ok(o.fx*(tread-vx)-o.fy*vy>=-1e-8);
    near(o.fx,-r.fx);near(o.fy,-r.fy);
    if(ratio===0){near(o.adhesion,0);near(o.fx,-D*vx/speed);near(o.fy,-D*vy/speed);}
    if(o.adhesion===0){near(o.fx*vy+o.fy*(tread-vx),0,1e-7);}
    if(ratio===1&&angle===0){near(o.fx,0);near(o.fy,0);}
    if(id==='NIS_S15'&&axle==='R'&&fz===2500&&mu===1&&speed===20&&angle===30&&[0,.5,.8,.95,1,1.2].includes(ratio))
     console.log(JSON.stringify({case:'combined',ratio,fx:o.fx,fy:o.fy,adhesion:o.adhesion,slideLoad:o.slideLoad}));
    count++;
   }
   // Continuity through the locked-wheel limit, away from zero translation.
   for(const angle of [0,30,70,90]){
    const vx=20*Math.cos(angle*rad),vy=20*Math.sin(angle*rad);
    const a=brushForce(vx,vy,0,Cx,Cy,D),b=brushForce(vx,vy,1e-7,Cx,Cy,D);
    assert.ok(Math.hypot(a.fx-b.fx,a.fy-b.fy)<D*1e-7);count++;
   }
   // Small-slip slopes should agree with the supplied Cx,Cy.
   const eps=1e-7;
   near(brushForce(1-eps,0,1,Cx,Cy,D).fx/eps,Cx,1e-5);
   near(brushForce(1,-eps,1,Cx,Cy,D).fy/eps,Cy,1e-5);count+=2;
   // Isotropic brush solution reduces to F/D=3q-3q^2+q^3 in partial adhesion.
   for(const q of [.01,.1,.5,.99,1,1.01,2]){
    const C=3*D, o=brushForce(1-q,0,1,C,C,D),a=Math.max(0,1-q);
    near(o.fx,D*(1-a*a*a));near(o.fy,0);count++;
   }
   if(id==='NIS_S15'&&axle==='R'&&fz===2500&&mu===1){
    for(const k of [.01,.03,.06,.1,.2,.5,1]){
     // Forward braking: old kappa=-k uses Vx denominator; candidate uses tread speed.
     const a=tm.forces(-k,0,fz,mu,0,{}),b=brushForce(20,0,20*(1-k),Cx,Cy,D);
     console.log(JSON.stringify({case:'pureBrake',k,legacy:a.fx,brush:b.fx,D}));
    }
   }
  }
 }
}
console.log('PASS '+count+' steady brush law checks: friction limit, symmetry, dissipation, lock limit, slope and isotropic closed form');
