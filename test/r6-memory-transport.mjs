import {runRow} from './research/row-benchmark.mjs';
// Moving one-dimensional reference for the cascade hypothesis (audit F5).
// A material label follows a full trajectory with a continuous parabolic
// pressure. No calls to the grid or material law inside the reference.
// Run with 'fine' to double the label and temporal resolution twice more.
import {brushPatch,advancePatch,freshHistory} from './research/moving-history-patch.mjs';
import assert from 'node:assert/strict';
const K=1.2e6,H=.002,L=.15,rate=2/.005,v0=.25;
const fine=process.argv[2]==='fine';
if(process.argv[2]&&!fine)throw Error('unknown resolution');
// Successive 2 ms windows with [tread speed, slip speed, load].
const windows=[[10,.3,1500],[10,.3,1500],[-5,-.2,1500],[-5,-.2,1500],[0,.1,1500],[80,.5,600],[10,.05,1500],[10,.05,1500]];
const blank=()=>({F:Array(8).fill(0),z:0,w:0,plastic:0,release:0,storage:0,steps:0,weight:0});
function reference(M,dt,ratio){
  const o=blank();
  function path(x,t,j,d){
    let f=0,w=1,z=1;
    for(;j<8;j++,t=H){
      const [V,s,N]=windows[j],v=V/L,A=6*1.1*N;
      const T=v===0?Infinity:((v>0?1:0)-x)/v;
      const end=Math.min(t,T),n=Math.ceil(end/dt);
      const D=A*x*(1-x)*(ratio+(1-ratio)*z);
      const q=Math.min(D,Math.max(-D,f));
      o.release+=d*(f*f-q*q)/(2*K);
      f=q;
      const h=end/n,step=h*rate,move=K*s*h;
      let impulse=0,Dp=0;
      for(let k=1;k<=n;k++){
        const dest=(k===n&&T<=t)?(v>0?1:0):x+k*h*v;
        const B=A*dest*(1-dest);
        const Dp0=B*(ratio+(1-ratio)*(z+step*(w-z)));
        const trial=f+move,fi=Math.max(-Dp0,Math.min(Dp0,trial));
        // Independently integrate the two ODEs with a half-step state.
        // The scalar predictor supplies regular slip only, excluding jumps.
        const p=(trial-fi)/(v0*h*K),target=1/(1+p*p);
        const wm=w+step*.5*(target-w),zm=z+step*.5*(w-z);
        z+=step*(wm-z);
        const D1=B*(ratio+(1-ratio)*z),f1=Math.max(-D1,Math.min(D1,trial));
        const slip=(trial-f1)/(v0*h*K);
        w+=step*(1/(1+slip*slip)-wm);
        impulse+=h*(f+f1)/2;Dp+=(f+f1)*(trial-f1)/(2*K);
        f=f1;
      }
      o.steps+=n;o.plastic+=d*Dp;o.F[j]+=d*impulse/H;
      if(T<=t)return;
      x+=t*v;
    }
    o.z+=d*z;o.w+=d*w;o.weight+=d;o.storage+=d*f*f/(2*K);
  }
  // Source -1 is the initial footprint. Subsequent sources integrate
  // the inflow measure |V| dt/L. Split labels wherever residence at a
  // window boundary changes, including just before a tread reversal.
  for(let i=-1;i<8;i++){
    const j=Math.max(0,i),start=i<0,v=windows[j][0]/L,x0=start||v>0?0:1,slope=start?1:v*H;
    if(slope===0)continue;
    let x=x0;
    const cuts=[0,1];
    for(let k=j;k<8;k++){
      if(start||k>j)x+=H*windows[k][0]/L;
      for(const r of [0,1]){
        const label=(r-x)/slope;
        if(label>0&&label<1)cuts.push(label);
      }
    }
    cuts.sort((a,b)=>a-b);
    for(let k=1;k<cuts.length;k++){
      if(cuts[k]===cuts[k-1])continue;
      const n=Math.ceil((cuts[k]-cuts[k-1])*M),d=(cuts[k]-cuts[k-1])/n;
      for(let u=0;u<n;u++){
        const label=cuts[k-1]+(u+.5)*d;
        path(start?label:x0,start?H:H*label,j,Math.abs(slope)*d);
      }
    }
  }
  assert.ok(Math.abs(o.weight-1)<1e-10);
  assert.ok(Math.abs(o.F.reduce((a,x,i)=>a+H*windows[i][1]*x,0)-o.plastic-o.release-o.storage)<1e-9);
  return o;
}
function grid(nx,m,ratio){
  const p=brushPatch({nx,ny:1,weakening:'cascade',pressure:'faces',transport:'paths',ratio});
  const g={fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,angularJ:[[0,0,1],[0,0,0],[0,0,0]],
    rows:p.p.map(()=>({r:[0,0,0],x:[-1,0,0],y:[0,-1,0]}))};
  let h=freshHistory(p);const a=blank();
  for(const [j,[V,s,N]] of windows.entries()){
    for(let i=0;i<m;i++){
      const o=advancePatch(p,h,g,[s,0,V],N,H/m);
      h=o.history;a.F[j]+=o.F[2]/m;a.plastic+=o.plastic;a.release+=o.release;a.storage=o.energy;a.steps++;
      assert.ok(o.plastic>=-1e-11&&o.maxCap<1e-8&&Math.abs(o.balance)<1e-10);
    }
  }
  a.z=h.z.reduce((s,z)=>s+z,0)/nx;a.w=h.w.reduce((s,z)=>s+z,0)/nx;
  return a;
}
function errors(a,b){
  return {dF:Math.max(...a.F.map((x,i)=>Math.abs(x-b.F[i]))),
    dPlastic:a.plastic-b.plastic,dz:a.z-b.z,dw:a.w-b.w};
}
const log=o=>console.log(JSON.stringify(o));
let ref;
for(const M of (fine?[512,1024,2048,4096]:[512,1024])){
  const dt=.000512/M,r=reference(M,dt,.75),change=ref?errors(r,ref):null;
  log({M,dt,...r,change});
  if(change)assert.ok(change.dF<.005&&Math.abs(change.dPlastic)<.00001);
  ref=r;
}
const sizes=[8,16,32,64,128,256];
const runs={space:sizes.map(nx=>[nx,16]),time:[1,2,4,8,16,32,64].map(m=>[32,m]),
  joint:sizes.map(nx=>[nx,nx/8])};
for(const [mode,series] of Object.entries(runs)){
  let first,last;
  for(const [nx,m] of series){
    const a=grid(nx,m,.75);
    last=errors(a,ref);
    log({mode,nx,dt:H/m,steps:a.steps,...last});
    first??=last;
  }
  // Fixed-grid time refinement is reported independently. It does
  // not remove the spatial loss from repeated reconstruction.
  if(mode!=='time'){
    for(const k of ['dF','dPlastic','dz','dw'])assert.ok(Math.abs(last[k])<Math.abs(first[k]));
    assert.ok(last.dF<.1&&Math.abs(last.dPlastic)<.0001);
  }
}

// Same two-stage law and pressure nodes as the fixed-grid case, but
// integrate along labels that persist between calls. Two phases use
// two stress samples AND two independent memories per pressure cell.
const moving=(nx,m,phases)=>runRow(brushPatch({nx,ny:1,ratio:.75,transport:'paths',
  pressure:'faces',weakening:'cascade'}),windows,H,m,phases);
let visits=0,steps=0,cap=0,balance=0;
for(const [mode,series] of Object.entries(runs)){
  let last;
  for(const [nx,m] of series){
    const a=moving(nx,m);
    last=errors(a,ref);
    log({mode:'material-'+mode,nx,dt:H/m,steps:a.steps,...last});
    visits+=a.visits;steps+=a.steps;cap=Math.max(cap,a.cap);balance=Math.max(balance,a.balance);
  }
  if(mode!=='time')assert.ok(last.dF<.1&&Math.abs(last.dPlastic)<.0001);
}
log({mode:'material-summary',steps,visits,cap,balance});
// Isolate temporal convergence at fixed quadrature from the difference
// to the continuous parabolic reference. Compare against small steps
// on the SAME discrete material paths, not a new continuum claim.
const fixed=moving(32,1024);
let first,last;
for(const m of [8,16,32,64,128,256]){
  const a=moving(32,m);
  last=errors(a,fixed);first??=last;
  log({mode:'same-label',nx:32,dt:H/m,...last});
}
assert.ok(last.dF<first.dF&&Math.abs(last.dz)<Math.abs(first.dz));
for(const phase of [.125,.375,.5,.625,.875])
  log({mode:'phase',phase,...errors(moving(32,16,[phase]),ref)});
