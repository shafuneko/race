import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {CarcassBrush} from './research/brush-carcass.mjs';
const make=(n,audit)=>new FastWeakeningBrush({Cx:90000,Cy:75000,cells:n,auditEnergy:audit});
const names=['plastic','temporal','upwind','outflow','carcassTemporal'];
let cases=0,steps=0,maxIdentity=0,maxTermError=0,maxParity=0,maxInterfaceWork=0;
for(const n of [8,16,32,64])for(const dt of [.00025,.001,.002])for(const speed of [-30,-1,0,1,30])for(const method of [CarcassBrush,FastCarcassBrush]){
 const a=new method(make(n,true)),b=new method(make(n,false));let sum=0;
 for(let k=0;k<100;k++){
  const vx=speed,vy=k<50?2:-1.5,tread=k<70?speed+.4:-speed,D=k>=40&&k<50?0:3500;
  const old=a.energy(),x0=a.brush.x.slice(),y0=a.brush.y.slice(),qx=a.qx,qy=a.qy;
  const o=a.step(dt,vx,vy,tread,D),p=b.step(dt,vx,vy,tread,D),audit=o.energyAudit;
  assert.ok(audit&&!p.energyAudit);
  const err=Math.max(Math.abs(o.fx-p.fx),Math.abs(o.fy-p.fy),Math.abs(a.energy()-b.energy()),...a.brush.x.map((x,i)=>Math.abs(x-b.brush.x[i])),...a.brush.y.map((x,i)=>Math.abs(x-b.brush.y[i])),...a.brush.z.map((x,i)=>Math.abs(x-b.brush.z[i])));
  maxParity=Math.max(maxParity,err);assert.equal(err,0);
  const z=a.brush,c=dt*Math.abs(tread)*n/z.length,sx=tread-vx-o.ux,sy=-vy-o.uy;
  let plastic=0,temporal=0,upwind=0,outflow=0;
  // Independent reconstruction from accepted old/new stresses, not the trial return.
  for(let j=0;j<n;j++){
   const i=tread<0?n-1-j:j,prev=tread<0?i+1:i-1;
   const x=z.x[i],y=z.y[i],ux=j===0?0:z.x[prev],uy=j===0?0:z.y[prev];
   const dx=(x-x0[i])/z.kx,dy=(y-y0[i])/z.ky,ax=(x-ux)/z.kx,ay=(y-uy)/z.ky;
   plastic+=(x*(dt*sx-dx-c*ax)+y*(dt*sy-dy-c*ay))/n;
   temporal+=.5*(z.kx*dx*dx+z.ky*dy*dy)/n;upwind+=.5*c*(z.kx*ax*ax+z.ky*ay*ay)/n;
   if(j===n-1)outflow=.5*c*(x*x/z.kx+y*y/z.ky)/n;
  }
  const expected={plastic,temporal,upwind,outflow,carcassTemporal:.5*(a.Kx*(a.qx-qx)**2+a.Ky*(a.qy-qy)**2)};
  for(const key of names){
   const e=Math.abs(audit[key]-expected[key]);maxTermError=Math.max(maxTermError,e);
   assert.ok(e<1e-9&&audit[key]>=-1e-12,key);
  }
  const work=dt*(o.fx*(tread-vx)-o.fy*vy);
  const identity=a.energy()-old+dt*o.viscousPower+names.reduce((s,key)=>s+audit[key],0)-work;
  maxIdentity=Math.max(maxIdentity,Math.abs(identity));maxInterfaceWork=Math.max(maxInterfaceWork,Math.abs(audit.interfaceResidualWork));
  assert.ok(Math.abs(identity)<1e-8&&Math.abs(identity+audit.interfaceResidualWork)<1e-10);
  sum+=identity;steps++;
 }
 assert.ok(Math.abs(sum)<1e-6);cases++;
}
assert.equal(cases,120);
console.log(JSON.stringify({case:'brushEnergyIdentity',cases,steps,maxIdentity,maxTermError,maxParity,maxInterfaceWork}));
console.log('PASS independent two-sided brush and carcass energy accounting');
