// Falsification fixtures. The developer model is not imported.
import assert from 'node:assert/strict';
import { readHistory, decode } from './history.mjs';
import { A,B,arc,nodes,partition,shape } from './path.mjs';
import { Kx,mu,advance } from './material.mjs';
const close=(x,y)=>assert.ok(Math.abs(x-y)<2e-12, x+' != '+y);

function oneAxis(count,time,cap,y) {
  const q={x:0,y:0,E:0,maxExcess:0};
  const step=arc(0,0,0,time/count);
  let W=0, P=0, I=0;
  for (let j=1;j<=count;j++) {
    advance(q,step,1,0,0,1,0,0,y,cap((j-1)/count),cap(j/count));
    W+=q.W; P+=q.P; I+=q.I;
  }
  return {count,W,P,I,E:q.E,endForce:q.x,residual:W-P-q.E};
}

// At a fixed position, s=1 m/s, the force rises at 1200 N/ms.
const y=.04, constant=oneAxis(2,.002,()=>600,y);
close(constant.P,.9); close(constant.W,1.05); close(constant.I,-.042);
const falling=oneAxis(2,.002,u=>1000-800*u,y);
close(falling.P,.8708333333333333); close(falling.W,.8875); close(falling.I,-.0355);

// Midpoints overestimate the mean shape even before the first motion.
const pressure=[];
for (const nx of [64,128,256,512]) {
  const ny=3*nx/8;
  function mean(xs,ys) {
    let r=0;
    for(const x of xs) for(const v of ys) r+=shape(A*(2*x-1),B*(2*v-1));
    return r/(nx*ny);
  }
  const mid=n=>Array.from({length:n},(_,i)=>(i+.5)/n);
  const midpoint=mean(mid(nx),mid(ny)), gauss=mean(nodes(nx),nodes(ny));
  close(midpoint,(1+.5/nx**2)*(1+.5/ny**2)); close(gauss,1);
  pressure.push({nx,ny,midpoint,gauss});
}

// Counterexample to endpoint-only admissibility. A fresh point moves
// at -8 m/s from X=A as load increases linearly from zero. Both endpoints
// look elastic yet the capacity starts quadratically in time.
const T=.000125, distance=8*T, F=Kx*T;
const d=distance/(2*A), scale=1.25*F/(1-d);
const cap=u=>scale*u*u*(1-d*u);
const alpha=(F/scale)/(1+Math.sqrt(1-3*d*F/scale)); // C'(alpha)=F
const exactP=T*scale*(alpha**3/3-d*alpha**4/4)-cap(alpha)**2/(2*Kx);
const exactForce=cap(alpha)+(1-alpha)*F;
const history=[1,2,4,8,16,64,256,1024].map(n=>oneAxis(n,T,cap,0));
assert.ok(history[0].P===0 && history[0].residual===0 && exactP>0);
assert.ok(Math.abs(history.at(-1).P-exactP)<1e-8);
assert.ok(Math.abs(history.at(-1).endForce-exactForce)<1e-4);
const hidden={N1:cap(1)/(1.1*shape(A-distance,0)),alpha,exactP,exactForce,
  midExcess:F/2-cap(.5),history};

// A real input panel isolated after the initial numerical freeze.
// Compare a force chord (not a newly evolved midpoint force) with the
// true capacity halfway between its endpoints; subdivide that same panel.
const data=readHistory(process.argv[2],'F25');
const f=partition(decode(data.rec[33],0),.000125);
const {U,k,O,sx,sy}=f, offset=.00025, y0=B*(2*nodes(24)[12]-1);
const g=f.slabs.find(q=>q.end>offset);
const span=g.end-offset, load=u=>g.l+(g.r-g.l)*(offset+span*u-g.start)/g.flow.h;
function point(u) {
  const m=arc(U,k,O,span*u);
  const x=m.C*A-m.S*y0+m.dx, y=m.S*A+m.C*y0+m.dy;
  return {x,y,c:m.C,s:m.S,C:mu*load(u)*shape(x,y)};
}
function chords(n) {
  const q={x:0,y:0,E:0,maxExcess:0};
  const m=arc(U,k,O,span/n);
  let peak={gap:-Infinity};
  for(let j=0;j<n;j++) {
    const a=point(j/n), b=point((j+1)/n), mid=point((j+.5)/n);
    const fx=q.x,fy=q.y;
    advance(q,m,sx,sy,O,mid.c,mid.s,mid.x,mid.y,a.C,b.C);
    const force=Math.hypot(fx+q.x,fy+q.y)/2;
    const gap=force-mid.C;
    if(gap>peak.gap) peak={j,force,cap:mid.C,gap};
  }
  return {n,maxEndpointExcess:q.maxExcess,...peak};
}
const chord={hash:data.sha256,record:33,wheel:0,offset,y0,span,
  runs:[1,2,4,8].map(chords)};
assert.ok(chord.runs.every((r,i)=>r.maxEndpointExcess<1e-7 && r.gap>0 &&
  (!i || r.gap<chord.runs[i-1].gap/3)));
console.log(JSON.stringify({constant,falling,pressure,hidden,chord},null,2));
