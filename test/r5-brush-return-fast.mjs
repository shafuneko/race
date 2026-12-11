import assert from 'node:assert/strict';
import {returnMultiplier} from './research/brush-return-fast.mjs';
import {WeakeningBrush} from './research/brush-weakening.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
let n=0,maxForceError=0,maxYieldError=0,maxEnergyResidual=0;
for(const kx of [1e3,1e5,1e7])for(const ratio of [.01,.1,.5,1,2,10,100])for(const lim of [.01,100,10000])for(const mag of [1+1e-9,1.01,1.5,10,100,10000])for(let angle=0;angle<360;angle+=15){
 const ky=kx*ratio,tx=lim*mag*Math.cos(angle*Math.PI/180),ty=lim*mag*Math.sin(angle*Math.PI/180);
 let lo=0,hi=Math.hypot(tx,ty)/(lim*Math.min(kx,ky));
 for(let i=0;i<80;i++){const l=(lo+hi)*.5;if(Math.hypot(tx/(1+l*kx),ty/(1+l*ky))>lim)lo=l;else hi=l;}
 const u=returnMultiplier(tx,ty,kx,ky,lim),x=tx/(1+u*kx),y=ty/(1+u*ky);
 const error=Math.hypot(x-tx/(1+hi*kx),y-ty/(1+hi*ky))/lim,yieldError=Math.abs(Math.hypot(x,y)/lim-1);
 assert.ok(error<1e-9&&yieldError<1e-9,'return mismatch '+JSON.stringify({kx,ky,lim,mag,angle,error,yieldError}));
 assert.ok((tx-x)*x/kx+(ty-y)*y/ky>=-1e-8);
 maxForceError=Math.max(maxForceError,error);maxYieldError=Math.max(maxYieldError,yieldError);n++;
}
let steps=0,maxDynamicError=0;
for(const dt of [.0005,.001,.002])for(const ratio of [.5,1,2]){
 const opts={Cx:45000,Cy:45000*ratio,cells:16};
 const a=new WeakeningBrush(opts),b=new FastWeakeningBrush(opts);
 for(let i=0;i<1000;i++){
  const t=i*dt,vx=20*Math.cos(t*8),vy=8*Math.sin(t*13),tread=18*Math.cos(t*11),D=i%137<10?0:3000*(.7+.3*Math.cos(t*5));
  const E=b.energy(),p=a.step(dt,vx,vy,tread,D),q=b.step(dt,vx,vy,tread,D);
  const err=Math.hypot(p.fx-q.fx,p.fy-q.fy);
  const res=q.energy-E-dt*(q.fx*(tread-vx)-q.fy*vy);
  assert.ok(err<1e-5&&res<1e-7&&Math.hypot(q.fx,q.fy)<=D+1e-7);
  maxDynamicError=Math.max(maxDynamicError,err);maxEnergyResidual=Math.max(maxEnergyResidual,res);steps++;
 }
}
console.log(JSON.stringify({case:'fastReturn',n,steps,maxForceError,maxYieldError,maxDynamicError,maxEnergyResidual}));
console.log('PASS '+n+' return projections, '+steps+' transient steps');
