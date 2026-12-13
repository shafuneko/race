import assert from 'node:assert/strict';
import {objectiveVisit} from './research/brush-objective.mjs';
import {continuousPath} from './research/brush-material.mjs';
import {brushPatch,freshHistory,advancePatch} from './research/moving-history-patch.mjs';

const out=q=>console.log(JSON.stringify(q));
const iso={kx:1e6,ky:1e6},aniso={kx:1.2e6,ky:1e6};
const U=(p,x,y)=>(x*x/p.kx+y*y/p.ky)/2;
const max={energy:0,cap:0,negative:0,spin:0,radius:0,mean:0};
function check(p,x,y,sx,sy,D,T,end,omega){
  const q=objectiveVisit(p,x,y,sx,sy,D,T,end,omega);
  const external=sx*q.ix+sy*q.iy-omega*q.couple;
  max.energy=Math.max(max.energy,Math.abs(U(p,q.x,q.y)-U(p,x,y)+q.release+q.plastic-external));
  max.negative=Math.max(max.negative,-q.plastic,-q.release);
  max.cap=Math.max(max.cap,Math.hypot(q.x,q.y)-end,Math.hypot(q.ix,q.iy)/T-(D+end)/2);
  return q;
}
// A tip fixed to the road under free spin has local displacement R(-theta)d.
// Compare over the same time and check both signs and the elastic power.
for(const p of [iso,aniso])for(const omega of [3,-3]){
  const errors=[];
  for(const m of [16,32,64,128]){
    let x=p.kx*.001,y=p.ky*.002;
    const t=.25,h=t/m;
    for(let j=0;j<m;j++){
      const q=check(p,x,y,0,0,6000,h,6000,omega);
      const dx=(x+q.x)/(2*p.kx),dy=(y+q.y)/(2*p.ky);
      max.spin=Math.max(max.spin,Math.abs((U(p,q.x,q.y)-U(p,x,y))/h-omega*(p.kx-p.ky)*dx*dy));
      if(p===iso)max.radius=Math.max(max.radius,Math.abs(Math.hypot(q.x,q.y)-Math.hypot(1000,2000)));
      assert.equal(q.plastic,0);
      x=q.x;y=q.y;
    }
    const c=Math.cos(t*omega),s=Math.sin(t*omega);
    errors.push(Math.hypot(x-p.kx*(.001*c+.002*s),y-p.ky*(.002*c-.001*s)));
  }
  for(let j=1;j<errors.length;j++)assert.ok(errors[j-1]/errors[j]>3.99);
  out({p,omega,errors});
}
// Collinear reversal, then a full loss of pressure. Tracking only the
// final projected stress would miss the work on the elastic prefix.
{
  const q=check(iso,1000,0,-1,0,1000,.003,1000,0);
  assert.ok(Math.abs(q.ix+1)<1e-12&&Math.abs(q.plastic-1)<1e-12);
  const r=check(iso,-1000,0,0,0,1000,.001,0,0);
  assert.ok(Math.abs(r.plastic-.5)<1e-12);
}
let state=43;
const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
for(let j=0;j<20000;j++){
  const p={kx:1e6*(.5+2.5*random()),ky:1e6};
  const d=9000*random(),a=random()*2*Math.PI;
  const D=j%10===0?0:j%3===0?d:9000*random(),end=j%11===0?0:9000*random();
  const T=.00001+.003*random();
  check(p,d*Math.cos(a),d*Math.sin(a),8*random()-4,8*random()-4,D,T,end,80*random()-40);
  const d0=j%5===0?-random():random(),d1=j%7===0&&d0>0?-random():random();
  const N0=d0>0?d:0,N1=d1>0?end:0,N=random()*7000;
  const knots=continuousPath({d0,d1,N0,N1},N,1+j%11);
  assert.equal(knots[0].N,N0);assert.equal(knots.at(-1).N,N1);
  let mean=0;
  for(let i=1;i<knots.length;i++){
    const l=knots[i-1],r=knots[i];
    assert.ok(r.t>l.t&&r.N>=0);
    mean+=(r.t-l.t)*(l.N+r.N)/2;
  }
  max.mean=Math.max(max.mean,Math.abs(mean-N));
}
out({random:20000,max});
assert.ok(max.energy<1e-9&&max.cap<1e-8&&max.negative<1e-10&&max.spin<1e-10&&max.radius<1e-9&&max.mean<1e-8);

// Same stationary labels, uniform pressure (2 x 2), 50% unloading
// over 2 ms. Sample both endpoints of each observation window. A true
// zero-duration drop carries plastic work but has zero relaxation time.
const resolution={scheme:'chord',seconds:.005,travel:.1,angle:.1,load:'continuous'};
const config={transport:'material',pressure:'parabolic',weakening:'cascade',nx:2,ny:2,mu:1,resolution};
const p=brushPatch(config);
const g={R:.3,fwd:[1,0,0],lat:[0,1,0],axle:[0,1,0],J:[[0],[0],[0]],angularJ:[[0],[0],[0]]};
function unload(m,jump=false){
  let h=freshHistory(p),work=0,entry=0;
  h.x.fill(3000/Math.sqrt(2));h.y.fill(3000/Math.sqrt(2));
  for(let i=0;i<m;i++){
    const N1=3000-1500*(i+1)/m,N0=jump?N1:3000-1500*i/m;
    const q=advancePatch(p,h,{...g,d0:N0/220000,d1:N1/220000,N0,N1},[0],(N0+N1)/2,.002/m);
    assert.ok(Math.abs(q.balance)<1e-11&&q.maxCap<1e-8);
    work+=q.plastic;entry+=q.pressureReturn;h=q.history;
  }
  return {m,jump,z:h.z[0],w:h.w[0],work,entry};
}
const ref=unload(4096),jump=unload(256,true);
const rows=[4,16,64,256].map(m=>unload(m));
out({rows,ref,jump});
const error=a=>Math.max(...['z','w'].map(k=>Math.abs(a[k]/ref[k]-1)));
assert.ok(rows.every((a,j)=>Math.abs(a.entry)<1e-11&&(j===0||error(a)<error(rows[j-1]))));
assert.ok(error(rows.at(-1))<.001&&ref.w<.52&&jump.w===1&&jump.entry>1);
for(const bad of [{seconds:0},{travel:-1},{angle:Infinity},{scheme:'tread'}])
  assert.throws(()=>brushPatch({...config,resolution:{...resolution,...bad}}));
