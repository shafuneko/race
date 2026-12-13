import assert from 'node:assert/strict';
import {brushPatch,freshHistory,advancePatch} from './research/moving-history-patch.mjs';
import {inflowReference} from './research/brush-inflow-reference.mjs';
import {dot} from './research/suspension-jacobian.mjs';

const cases={A:[8,0,0,.3],B:[8,.05,0,.3],C:[8,.05,0,0],D:[8,.05,2,0],
  E:[.5,.05,0,.05],F:[8,.3,0,.3],G:[8,0,0,.3,1],H:[.5,0,0,.05,2],I:[.2,0,0,0,3]};
const scheme=process.argv[2]??'tread',layout=process.argv[3]??'grid';
const names=process.argv[4]??'BDF';
const nx=Number(process.argv[5]??128),ny=Number(process.argv[6]??48);
const out=a=>console.log(JSON.stringify(a));
const stats={steps:0,balance:0,cap:0,power:0};
function run(c,seconds){
  const {speed,gamma,sx,sy,yaw}=c,roll=speed/.3;
  const p=brushPatch({nx,ny,transport:'material',pressure:'parabolic',weakening:'none',ratio:1,
    resolution:{scheme,layout,travel:.02,angle:.02,seconds}});
  const co=Math.cos(gamma),si=Math.sin(gamma);
  const g={fwd:[1,0,0],lat:[0,1,0],axle:[0,co,si],R:.3,
    J:[[1,0,0,0],[0,1,0,0],[0,0,0,0]],angularJ:[[0,0,0,0],[0,0,1,0],[0,0,0,1]]};
  const v=[-sx,-sy,roll*co,roll*si+yaw],dt=.001;
  const start=speed>=1?150:Math.ceil(1.5*p.length/(speed*dt));
  const samples=speed>=1?200:Math.ceil(1.5*p.length/(speed*dt));
  let h=freshHistory(p),Fx=0,Fy=0,Mz=0,count=0;
  for(let j=0;j<start+samples;j++){
    const o=advancePatch(p,h,g,v,3000,dt);
    h=o.history;
    count=o.count;
    stats.steps++;
    stats.balance=Math.max(stats.balance,Math.abs(o.balance));
    stats.power=Math.max(stats.power,Math.abs(o.work+dt*dot(v,o.Q)));
    stats.cap=Math.max(stats.cap,o.maxCap,Math.hypot(...o.F)-3300);
    assert.ok(o.plastic>=-1e-12);
    if(j>=start){Fx+=o.F[0]/samples;Fy+=o.F[1]/samples;Mz+=o.moment[2]/samples;}
  }
  return {Fx,Fy,Mz,count,start,samples};
}
const err=(a,b)=>['Fx','Fy','Mz'].map(k=>Math.abs(a[k]-b[k])/Math.max(1,Math.abs(b[k])));
for(const name of names){
  const [speed,gamma,sx,sy,yaw=0]=cases[name],c={speed,gamma,sx,sy,yaw};
  const coarse=inflowReference(c,96,1600,scheme),fine=inflowReference(c,192,6400,scheme);
  const delta=err(coarse,fine);
  const actual=run(c,speed>=1?.00025:.001),error=err(actual,fine);
  out({name,scheme,layout,nx,ny,actual,fine,error,delta});
  assert.ok(Math.abs(fine.area-1)<1e-5);
  if(nx===128&&ny===48&&layout==='grid'&&'BDFHI'.includes(name)&&scheme==='tread'){
    assert.ok(Math.max(...error)<.01,'steady component differs by >= 1 percent');
    assert.ok(Math.max(...delta)<.01,'refine independent inflow');
  }
}
out(stats);
assert.ok(stats.balance<1e-10&&stats.power<1e-10&&stats.cap<1e-8);
