// Adversarial diagnostic for the capacity-only option. Usage: node .../capacity-test.mjs <inputs>
import assert from 'node:assert/strict';
import { decode,readHistory } from './history.mjs';
import { A,B,arc,exitAt,nodes,partition,shape } from './path.mjs';
import { capacityGeometry,createCertificate,subdivideCapacity } from './capacity.mjs';
import { advance,energy,Kx,Ky,mu,onset } from './material.mjs';
import { solveWheel } from './solve.mjs';

const norm=(x,y)=>Math.hypot(x,y), mix=(a,b,u)=>a+(b-a)*u;
function pos(g,x,y,h) {
  const m=arc(g.U,g.k,g.O,h);
  return {x:m.C*x-m.S*y+m.dx,y:m.S*x+m.C*y+m.dy,m};
}
function truncate(g) {
  const q=pos(g,g.x,g.y,g.h), h=exitAt(g.x,g.y,q.x,q.y,g.U,g.k,g.h);
  return h<g.h?{...g,h,R:mix(g.L,g.R,h/g.h),exit:true}:g;
}
function sample(g,tolerance,refine=undefined) {
  const {U,k,O,x,y,h,L,R,c=1,s=0,fx=0,fy=0,sx,sy,exit=false}=g;
  const geom=capacityGeometry(U,k,O), a=pos(g,x,y,h), b=pos(g,x,y,h/2);
  const q={x:fx,y:fy,E:energy(fx,fy),maxExcess:0};
  const cert=createCertificate(tolerance), total={};
  let fi, peak=0, checked=0, yielded=0, gapSlack=-Infinity, secantPeak=0, underSlack=-Infinity;
  function visit(stage,p) {
    if (stage==='before') {
      const z=p.m.z, ex=p.state.x/Kx, ey=p.state.y/Ky;
      const ux=sx+O*p.ry, uy=sy-O*p.rx;
      const rx=ex+z*ey+p.m.h*(p.cm*ux+p.sm*uy);
      const ry=ey-z*ex+p.m.h*(p.cm*uy-p.sm*ux);
      const tx=Kx*(rx+z*ry)/(1+z*z), ty=Ky*(ry-z*rx)/(1+z*z);
      const L=mu*p.L*p.S0, R=mu*p.R*p.S1, X=p.state.x, Y=p.state.y;
      const tau=tx*tx+ty*ty>R*R?onset(X,Y,tx,ty,L,R):0;
      if (tau>0) {
        assert.ok(norm(mix(X,tx,tau),mix(Y,ty,tau))-mix(L,R,tau)<=1e-8,
          'yield point exceeds the secant');
      }
      fi={...p,X,Y,tx,ty,tau};
      return;
    }
    const {m,X,Y,tx,ty,tau,x,y,L,R,S0,S1,bound,underBound,under}=fi;
    const {x:F,y:G,P}=p.state, ux=mix(X,tx,tau), uy=mix(Y,ty,tau);
    assert.ok(P>=0);
    yielded+=Number(P>0);
    const rel=[tau,...Array.from({length:31},(_,i)=>(i+1)/32)];
    for (const t of rel) {
      const xx=t<tau?mix(X,tx,t):mix(ux,F,tau<1?(t-tau)/(1-tau):0);
      const yy=t<tau?mix(Y,ty,t):mix(uy,G,tau<1?(t-tau)/(1-tau):0);
      const a=pos(g,x,y,t*m.h), C=mu*mix(L,R,t)*shape(a.x,a.y);
      const gap=norm(xx,yy)-C, secant=mu*mix(L*S0,R*S1,t)-C;
      peak=Math.max(peak,gap); secantPeak=Math.max(secantPeak,secant); checked++;
      gapSlack=Math.max(gapSlack,Math.max(gap,secant)-bound);
      underSlack=Math.max(underSlack,-secant-underBound);
      assert.ok(underBound<=under);
    }
  }
  subdivideCapacity(geom,cert,total,q,a.m,sx,sy,x,y,c,s,b.x,b.y,shape(x,y),
    shape(b.x,b.y),exit?0:shape(a.x,a.y),L,R,visit,refine);
  assert.ok(Math.max(gapSlack,underSlack)<=2e-8 && peak<=tolerance+1e-8 && q.maxExcess<1e-7,
    JSON.stringify({g,tolerance,peak,secantPeak,gapSlack,underSlack,cert}));
  return { fx:q.x,fy:q.y,E:q.E,peak,secantPeak,gapSlack,underSlack,checked,yielded,...cert,...total };
}
function fine(g,n) {
  const {U,k,O,x,y,L,R,sx,sy,c=1,s=0,fx=0,fy=0,h}=g;
  const state={x:fx,y:fy,E:energy(fx,fy),maxExcess:0}, m=arc(U,k,O,h/n);
  let P=0,I=0,W=0,residual=0,f0=mu*L*shape(x,y);
  for (let j=1;j<=n;j++) {
    const p=pos(g,x,y,h*(j-.5)/n), q=pos(g,x,y,h*j/n);
    const f1=g.exit && j===n?0:mu*mix(L,R,j/n)*shape(q.x,q.y);
    advance(state,m,sx,sy,O,p.m.C*c-p.m.S*s,p.m.S*c+p.m.C*s,p.x,p.y,f0,f1);
    P+=state.P; I+=state.I; W+=state.W; residual+=state.absResidual; f0=f1;
  }
  return { fx:state.x,fy:state.y,E:state.E,P,I,W,residual,n };
}

// Independent exact signed scalar sweeping problem, including reversal:
// subtract K*s*t from force and follow the moving [ -C-K*s*t,C-K*s*t ]
// interval. Between the known critical points, both boundary curves are
// monotone. A crossing activates one boundary for the rest of that piece.
// P is evaluated analytically on active pieces, not by a finer copy.
function exactAxis(g, axis=0) {
  const {x,y,U,h,L,R}=g;
  const [s,f0,K]=axis===0?[g.sx,g.fx??0,Kx]:[g.sy,g.fy??0,Ky];
  const a=x/A,b=U*h/A,p=2.25*mu*(1-y*y/(B*B)), d=R-L;
  const f=K*s*h, c=[p*L*(1-a*a),p*(d*(1-a*a)-2*L*a*b),p*(-2*d*a*b-L*b*b),-p*d*b*b];
  const C=u=>c[0]+u*(c[1]+u*(c[2]+u*c[3]));
  const integ=u=>u*(c[0]+u*(c[1]/2+u*(c[2]/3+u*c[3]/4)));
  const Q=(u,m)=>m*C(u)-f*u;
  let cuts=[0,1];
  for (const m of [-1,1]) {
    const A0=3*c[3], B0=2*c[2], C0=c[1]-m*f, D=B0*B0-4*A0*C0;
    if (A0===0) {
      if (B0!==0) cuts.push(-C0/B0);
    } else if (D>=0) {
      const z=-.5*(B0+Math.sign(B0||1)*Math.sqrt(D));
      if (z!==0) cuts.push(z/A0,C0/z);
      else cuts.push(-B0/(2*A0));
    }
  }
  cuts=cuts.filter(t=>t>=0 && t<=1).sort((a,b)=>a-b);
  let z=f0,P=0,active=0;
  for (let i=1;i<cuts.length;i++) {
    const a=cuts[i-1],b=cuts[i];
    const sign=Q(b,1)<z?1:Q(b,-1)>z?-1:0;
    if (!sign) continue;
    let l=a, r=b;
    for(let j=0;j<53;j++){
      const m=(l+r)/2;
      if(sign*(Q(m,sign)-z)>0) l=m;
      else r=m;
    }
    const t=(l+r)/2;
    P+=sign*s*h*(integ(b)-integ(t))-(C(b)**2-C(t)**2)/(2*K);
    z=Q(b,sign);
    active+=b-t;
  }
  return {force:f+z,P,active,c};
}
const h=.000125,x=A,U=-8;
const d=-U*h/(2*A), gain=1.25*Kx*h/(1-d);
const hidden={x,y:0,U,k:0,O:0,h,L:0,R:gain*(1-d)/(mu*shape(A+U*h,0)),sx:1,sy:0};
const expected=exactAxis(hidden);
const hiddenRuns=[1e6,.01,.0025].map(e=>sample(hidden,e));
const hFine=fine(hidden,8192);
assert.equal(hiddenRuns[0].P,0);
assert.ok(expected.P>0 && Math.abs(hFine.P-expected.P)<1e-8 && Math.abs(hFine.fx-expected.force)<1e-5);
console.log(JSON.stringify({hidden:{expected,old:hiddenRuns[0],tol01:hiddenRuns[1],tol0025:hiddenRuns[2],fine:hFine}}));

const hump={...hidden,L:2200,R:0,sx:1.18};
const humpOld=sample(hump,1e6), humpExact=exactAxis(hump), humpNew=sample(hump,.01);
assert.ok(humpOld.peak===0 && humpOld.P<1e-14 && humpExact.P>.0035);
assert.ok(Math.abs(humpNew.P-humpExact.P)/humpExact.P<.001);
const reverse=sample({...hump,sx:-hump.sx},.01);
assert.ok(Math.abs(reverse.P-humpNew.P)<1e-13 && Math.abs(reverse.fx+humpNew.fx)<1e-13);
const oriented=sample({...hump,c:0,s:1,sx:0,sy:hump.sx},.01);
assert.ok(Math.abs(oriented.P-humpNew.P)<1e-13 && Math.abs(oriented.fx-humpNew.fx)<1e-13);
console.log(JSON.stringify({hump:{expected:humpExact,old:humpOld,corrected:humpNew,reverse,oriented}}));

const real=partition(decode(readHistory(process.argv[2],'F25').rec[33],0),125e-6);
const offset=.00025, slab=real.slabs.find(q=>q.end>offset), y=B*(2*nodes(24)[12]-1);
const specific={...real,x:A,y,L:mix(slab.l,slab.r,(offset-slab.start)/slab.flow.h),R:slab.r,h:slab.end-offset};
const realRuns=[1e6,.01,.0025].map(e=>sample(specific,e));
const rFine=fine(specific,4096);
assert.ok(Math.abs(realRuns[0].peak-2.72948362408367)<1e-7 && realRuns[0].yielded===1);
console.log(JSON.stringify({real:{old:realRuns[0],tol01:realRuns[1],tol0025:realRuns[2],fine:rFine}}));

const axes=[.01,.0025,.000625].map(tol=>({tol,tests:[]}));
for (const y of [0,.6*B,-.95*B]) for (const L of [0,20,2200]) {
  for (const R of [0,200,3100,7300]) {
    const a={x:A,y,U,k:0,O:0,h,L,R,sx:.18+(.17*R+L)%7/2,sy:0};
    const ref=exactAxis(a);
    for (const run of axes) {
      const cap=sample(a,run.tol);
      run.tests.push({L,R,y,slip:a.sx,ref,cap,absP:Math.abs(cap.P-ref.P),absForce:Math.abs(cap.fx-ref.force)});
    }
  }
}
const worst=(a,f)=>a.reduce((p,q)=>f(p)>=f(q)?p:q);
assert.ok(axes[0].tests.every(q=>q.absP<=Math.max(1e-7,.001*q.ref.P) && q.absForce<=.02));
console.log(JSON.stringify({axes:axes.map(({tol,tests:a})=>({
  tol,n:a.length,worstP:worst(a,q=>q.absP),
  worstForce:worst(a,q=>q.absForce),
  maxCertified:Math.max(...a.map(q=>q.cap.boundN)),
  maxRelativeP:Math.max(...a.filter(q=>q.ref.P>=1e-4).map(q=>q.absP/q.ref.P)),
  overP:a.filter(q=>q.absP>Math.max(1e-7,.001*q.ref.P)).map(q=>[q.L,q.R,q.y,q.absP,q.ref.P]),
  overForce:a.filter(q=>q.absForce>.02).length
}))}));

// Deterministic held-out rays: varied signs, forcing directions, zero load,
// seed/circumference stress, near-edges, stiffness rotation, and real exits.
let seed=0xd4c3849c;
function rand(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/2**32;}
let samples=0, splits=0, peaks=0, maxBound=0, exits=0, maxGapSlack=-Infinity;
for (let i=0;i<2048;i++) {
  const h=mix(1e-8,125e-6,rand()), U=-mix(3,32,rand()), k=mix(-16,16,rand()), O=mix(-16,16,rand());
  const R=i%13?15000*rand():0, L=i%7?15000*rand():0;
  const R0=Math.min(L+1e8*h,Math.max(L-1e8*h,R));
  const x=(i%4===0?1:i%4===1?-1+1e-12:2*rand()-1)*A;
  const y=(i%5===0?1-1e-12:i%5===1?-1+1e-12:2*rand()-1)*B;
  const t=2*Math.PI*rand(), a=2*Math.PI*rand(), force=mu*L*shape(x,y)*(i%3===0?1:rand());
  const sim=truncate({x,y,U,k,O,h,L,R:R0,c:Math.cos(t),s:Math.sin(t),sx:10*rand()-5,sy:10*rand()-5,
    fx:force*Math.cos(a),fy:force*Math.sin(a)});
  exits+=Number(sim.exit===true);
  const result=sample(sim,.01);
  samples+=result.checked;splits+=result.splits;peaks=Math.max(peaks,result.peak);
  maxBound=Math.max(maxBound,result.boundN);maxGapSlack=Math.max(maxGapSlack,result.gapSlack);
}
console.log(JSON.stringify({adversarial:{count:2048,samples,splits,peaks,maxBound,maxGapSlack,exits,seed:0xd4c3849c}}));

assert.ok(Math.abs(hiddenRuns[1].P-expected.P)/expected.P<.001 &&
  Math.abs(hiddenRuns[1].fx-expected.force)<.02,'Certified path does not yet resolve analytic hidden yielding');

// Independent linear-capacity integration test of the optional maximum leaf
// size: with zero-y motion and zero load no curvature triggers a split.
const blank={x:0,y:0,U:-8,k:0,O:0,h:.000125,L:0,R:0,sx:0,sy:0};
const blankSplit=sample(blank,.01,blank.h/3);
assert.equal(blankSplit.leaves,4);
assert.equal(blankSplit.P+blankSplit.W+blankSplit.E+blankSplit.I,0);
// Outside the certificate's assumptions: an instantaneous internal
// capacity drop invalidates the old admissible lower endpoint.
assert.throws(()=>solveWheel([{...blank,t:0,dt:.001,N:500,
  load:[[0,600],[.5,600],[.5,400],[1,400]]}],16,6,125e-6,.01),/continuous piecewise-linear load/);

// Second held-out seed, generated after first candidate was frozen. Use
// exact one-axis evolution, not the candidate's own refined solution.
// Gate from the deterministic cubic suite: <=0.02 N terminal stress error
// and <=max(1e-7 J,0.1%) plastic work error in each case.
seed=0x82ffad67;
let active=0, maxP=0, maxRelativeP=0, maxForce=0, maxPRatio=0, fail=0;
const missed=[];
for (let i=0;i<1024;i++) {
  const x=(i%6===0?1:i%6===1?-1+1e-6:2*rand()-1)*A;
  const y=(i%4===0?.999:2*rand()-1)*B;
  const U=-mix(3,32,rand()), h=mix(1e-8,.000125,rand()), sx=5*rand();
  const L=i%3===0?0:i%3===1?20*rand():15000*rand();
  const R0=i%5===0?0:i%5===1?30*rand():15000*rand();
  const R=Math.min(L+1e8*h,Math.max(L-1e8*h,R0)), cap=mu*L*shape(x,y);
  const q=truncate({x,y,U,k:0,O:0,h,L,R,sx,sy:0,fx:cap*(i%7===0?1:rand())});
  const a=exactAxis(q), b=sample(q,.01);
  assert.ok(a.P>=-1e-10 && b.P>=0);
  const err=Math.abs(b.P-a.P), ferr=Math.abs(b.fx-a.force);
  const ratio=err/Math.max(1e-7,.001*a.P);
  maxP=Math.max(maxP,err); maxForce=Math.max(maxForce,ferr); maxPRatio=Math.max(maxPRatio,ratio);
  if(a.P>=1e-4) maxRelativeP=Math.max(maxRelativeP,err/a.P);
  active+=Number(a.active>0);
  if(ratio>1 || ferr>.02) {
    fail++;
    if(missed.length<5) missed.push({i,q,a,err,ferr,ratio});
  }
}
console.log(JSON.stringify({axisHoldouts:{n:1024,seed:0x82ffad67,active,maxP,maxRelativeP,maxForce,maxPRatio,fail,missed}}));
assert.equal(fail,0,'Independent one-axis work/force holdout');

// Additional signed, predeclared unseen seed: reversed stress vs forcing,
// both stiffness axes, fit zero/no fit boundary, and short-capacity windows.
seed=0x96c5fcf1;
active=0; maxP=0; maxRelativeP=0; maxForce=0; maxPRatio=0; fail=0;
missed.length=0;
for(let i=0;i<1536;i++) {
  const x=(i%7===0?1:i%7===1?-.9995:2*rand()-1)*A;
  const y=(i%5===0?-.995:2*rand()-1)*B;
  const U=-mix(3,32,rand()), h=mix(1e-8,.000125,rand()), s=10*rand()-5;
  const L=i%4===0?0:i%4===1?20*rand():15000*rand();
  const R0=i%6===0?0:i%6===1?30*rand():15000*rand();
  const R=Math.min(L+1e8*h,Math.max(L-1e8*h,R0)), cap=mu*L*shape(x,y);
  const f0=cap*(i%9===0?-1:i%9===1?1:2*rand()-1), axis=i%2;
  const q=truncate({x,y,U,k:0,O:0,h,L,R,sx:axis?0:s,sy:axis?s:0,fx:axis?0:f0,fy:axis?f0:0});
  const a=exactAxis(q,axis), b=sample(q,.01);
  assert.ok(a.P>=-1e-10 && b.P>=0);
  const err=Math.abs(b.P-a.P), ferr=Math.abs((axis?b.fy:b.fx)-a.force);
  const ratio=err/Math.max(1e-7,.001*a.P);
  maxP=Math.max(maxP,err);maxForce=Math.max(maxForce,ferr);maxPRatio=Math.max(maxPRatio,ratio);
  if(a.P>=1e-4) maxRelativeP=Math.max(maxRelativeP,err/a.P);
  active+=Number(a.active>0);
  if(ratio>1 || ferr>.02) {
    fail++;
    if(missed.length<5) missed.push({i,q,a,err,ferr,ratio});
  }
}
console.log(JSON.stringify({signedHoldouts:{n:1536,seed:0x96c5fcf1,active,maxP,maxRelativeP,maxForce,maxPRatio,fail,missed}}));
assert.equal(fail,0,'Independent signed two-stiffness holdout');
