// Use an accepted trajectory, including an audit-4 tD4 recording, as
// prescribed boundary data. Never apply replay forces to the vehicle.
// The last rule is the comparison reference, not a continuum solution.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fixture} from './research/implicit-fixture.mjs';
import {materialTrial} from './research/brush-material.mjs';
import {interlacedPoints,transversePoints} from './research/interlaced-rule.mjs';
import {dot,cross} from './research/suspension-jacobian.mjs';

const [path,config,mode='aligned']=process.argv.slice(2);
const source=readFileSync(path),hash=createHash('sha256').update(source).digest('hex');
const {opts:o,rec,law,plastic:live}=JSON.parse(source);
assert.ok(o.fixed&&o.scheme==='tread'&&o.load==='continuous'&&law==='none'&&!o.phase&&rec.length>0);
assert.ok(mode==='aligned'||mode==='local');
const alignExits=mode==='aligned';
const variants=config?JSON.parse(config):[{offset:'shear'},{}];
assert.ok(Array.isArray(variants)&&variants.length>=2);
const tests=variants.map(({nx=o.nx,ny=o.ny,layout=o.layout,offset=o.offset??'nominal'})=>{
  const seed=layout==='interlaced'?interlacedPoints:layout==='transverse'?transversePoints:null;
  const {patches,h}=fixture(o.speed,nx,ny,law,'parabolic',{transport:'material',ratio:1,carcassOptions:{offset},
    resolution:{layout:seed?'grid':layout,scheme:o.scheme,load:o.load,
      seconds:o.seconds,travel:o.travel,angle:o.angle,alignExits}});
  if(seed)for(const [i,t] of h.entries())Object.assign(t,seed(patches[i]));
  return {nx,ny,layout,offset,p:patches[0],h,plastic:0,visits:0,impulse:[0,0,0,0],absolute:0,
    series:process.argv[5]==='series'?[[],[],[],[]]:undefined,
    momentError:0,forceError:0,forceScale:0,gap:0,peakGap:0,peakCap:0,peakBalance:0,peakPowerError:0};
});
let elapsed=0;
for(const {dt,wheels,mid} of rec){
  assert.equal(wheels.length,4);
  elapsed+=dt;
  for(const [i,{N,g,u}] of wheels.entries()){
    const normal=cross(g.fwd,g.lat);
    const row=tests.map(a=>{
      const h=a.h[i],t=materialTrial(a.p,h,g,mid,N,dt)(u);
      a.h[i]={...t.history,q:h.q.map((x,j)=>x+dt*u[j])};
      const M=dot(normal,t.moment);
      a.series?.[i].push(M*dt);
      a.impulse[i]+=M*dt;a.absolute+=Math.abs(M)*dt;
      a.plastic+=t.plastic;a.visits+=t.count;
      const gap=a.p.mu*N*dt-t.capacityImpulse;
      a.gap+=gap;a.peakGap=Math.max(a.peakGap,Math.abs(gap));
      a.peakCap=Math.max(a.peakCap,t.maxCap,Math.hypot(...t.F)-a.p.mu*N);
      a.peakBalance=Math.max(a.peakBalance,Math.abs(t.balance));
      const W=dt*(dot(t.Q,mid)+u[0]*dot(t.F,g.fwd)+u[1]*dot(t.F,g.lat));
      a.peakPowerError=Math.max(a.peakPowerError,Math.abs(t.work+W));
      assert.ok(gap>=-1e-9&&(!alignExits||gap<1e-9)&&t.plastic>=-1e-10);
      return {M,F:t.F};
    });
    const ref=row.at(-1);
    for(const [k,a] of tests.entries()){
      a.momentError+=dt*Math.abs(row[k].M-ref.M);
      a.forceError+=dt*Math.hypot(...row[k].F.map((x,j)=>x-ref.F[j]));
      a.forceScale+=dt*Math.hypot(...ref.F);
    }
  }
}
assert.ok(Math.abs(elapsed-o.T)<1e-11);
const ref=tests.at(-1);
const relative=(x,y)=>y>0?x/y:null;
const results=tests.map(({p,h,...a})=>{
  assert.ok(a.peakCap<1e-8&&a.peakBalance<1e-9&&a.peakPowerError<1e-9);
  const original=a.nx===o.nx&&a.ny===o.ny&&a.layout===o.layout&&alignExits===!!o.alignExits&&
    a.offset===(o.offset??'nominal');
  if(original&&live!==undefined)assert.ok(Math.abs(a.plastic-live)<1e-8);
  return {...a,original,plasticRelative:relative(a.plastic-ref.plastic,ref.plastic),
    impulseDelta:a.impulse.map((x,i)=>x-ref.impulse[i]),momentL1:relative(a.momentError,ref.absolute),
    forceL1:relative(a.forceError,a.forceScale)};
});
console.log(JSON.stringify({hash,speed:o.speed,elapsed,steps:rec.length,mode,live,results}));
