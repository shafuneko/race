import assert from 'node:assert/strict';
import { arc, exitAt, shape, seeds, partition, B, area, A } from './path.mjs';
import { mu, advance } from './material.mjs';
import { acceptCapacity,capacityBounds,capacityFrame,createCertificate,subdivideCapacity,localTolerance } from './capacity.mjs';

const sum = (rows,fn) => rows.reduce((s,r) => s+fn(r),0);
const max = (rows,fn) => rows.reduce((s,r) => Math.max(s,fn(r)),0);
const lerp = (l,r,f) => l+(r-l)*f;

// Optional Phase 4 instrumentation is off for every prior entry point.
const newSteps=()=>({count:0,minH:Infinity,maxH:0,areaH:0,areaH2:0});
const observe=(q,h,w)=>{q.count++;if(h<q.minH)q.minH=h;if(h>q.maxH)q.maxH=h;
  const wh=w*h;q.areaH+=wh;q.areaH2+=wh*h;};
export function solveWheel(history, nx, ny, limit, capacityTolerance=undefined, impulse=false, observation=undefined) {
  const cert=capacityTolerance===undefined?null:createCertificate(capacityTolerance);
  if (cert) assert.ok(Number.isFinite(limit) && limit>0);
  const geometry=cert?history.map(capacityFrame):null;
  const f=history.map(q=>partition(q,limit));
  const sub=cert?{}:null;
  const bounds=cert?{}:null;
  for (let i=1;i<f.length;i++) assert.equal(f[i-1].load.at(-1)[1], f[i].load[0][1]);
  const out=f.map(q=>({
    t:q.t, dt:q.dt, n:q.slabs.length, Ndt:q.N*q.dt,
    P:0,I:0,W:0,E:0,absResidual:0,shapeDt:0,normal:0,areaDt:0,updates:0,
  }));
  let born=0, left=0, injected=0, escaped=0, remaining=0, exitE=0;
  const state={x:0,y:0,W:0,I:0,P:0,E:0,absResidual:0,maxExcess:0};
  if (impulse) {
    state.Jx=0; state.Jy=0;
    for (const row of out) { row.Jx=0; row.Jy=0; }
  }

  const timing=observation?f.map(()=>({parent:newSteps(),leaf:newSteps(),entryCuts:0,exitCuts:0,splitParents:0,splits:0})):null;
  const resume=observation?.resume, from=resume?.frame??0, period=observation?.every??50;
  let next=from+period, activeLeaf, activeWeight;
  if (resume) {
    assert.ok(timing && cert && resume.frame>0 && resume.frame<f.length && resume.out.length===f.length);
    for(let i=0;i<f.length;i++){Object.assign(out[i],resume.out[i]);timing[i]=resume.timing[i];}
    Object.assign(state,resume.state); Object.assign(cert,resume.cert);
    ({born,left,injected,escaped,remaining,exitE}=resume);
  }
  function leafVisit(phase,{m}) {if(phase==='before')observe(activeLeaf,m.h,activeWeight);}
  // A particle exists in exactly one call; only quadrature outputs persist.
  // A birth-frame checkpoint is after all earlier rays, even if they crossed
  // this frame, and before the first new ray here. Accumulation order survives.
  function ray(j, offset, x, y, weight) {
    if(j<from)return;
    if(observation?.checkpoint && j>=next){
      observation.checkpoint({frame:j,born,left,injected,escaped,remaining,exitE,out,state,cert,timing});
      next=j+period;
    }
    born++; injected+=weight;
    state.x=0; state.y=0; state.E=0;
    let c=1, s=0, S0=shape(x,y);
    for (; j<f.length; j++, offset=0) {
      const { U,k,O,sx,sy,slabs }=f[j], row=out[j], times=timing?.[j];
      for (let i=0;i<slabs.length;i++) {
        const g=slabs[i];
        if (g.end<=offset) continue;
        let m=g.flow, load0=g.l, load1=g.r;
        if (offset>g.start) {
          if(times)times.entryCuts++;
          load0=lerp(g.l,g.r,(offset-g.start)/m.h);
          m=arc(U,k,O,g.end-offset);
        }
        let X=m.C*x-m.S*y+m.dx, Y=m.S*x+m.C*y+m.dy;
        let exit=false;
        if (X<=-A || Math.abs(Y)>=B || (x>0 && X<=0)) {
          const hit=exitAt(x,y,X,Y,U,k,m.h);
          if (hit!==Infinity) {
            exit=true;
            load1=lerp(load0,load1,hit/m.h);
            m=arc(U,k,O,hit);
            X=m.C*x-m.S*y+m.dx; Y=m.S*x+m.C*y+m.dy;
          }
        }
        const rx=m.c*x-m.s*y+m.mx, ry=m.s*x+m.c*y+m.my;
        const S1=exit?0:shape(X,Y), Sm=shape(rx,ry);
        const wh=weight*m.h;
        if(times){observe(times.parent,m.h,weight);if(exit)times.exitCuts++;}
        row.areaDt+=wh;
        if (cert) capacityBounds(geometry[j],m.h,load0,load1,rx,ry,bounds);
        const local=cert?localTolerance(cert,mu*load0*S0,mu*load1*S1):0;
        if (cert && !(bounds.over<=Math.min(cert.tolerance,local) && bounds.under<=local)) {
          if(times){
            const before=cert.splits;
            activeLeaf=times.leaf;activeWeight=weight;
            subdivideCapacity(geometry[j],cert,sub,state,m,sx,sy,x,y,c,s,rx,ry,S0,Sm,S1,load0,load1,leafVisit);
            times.splitParents++;times.splits+=cert.splits-before;
          }else subdivideCapacity(geometry[j],cert,sub,state,m,sx,sy,x,y,c,s,rx,ry,S0,Sm,S1,load0,load1);
          row.P+=weight*sub.P; row.W+=weight*sub.W; row.I+=weight*sub.I;
          if (impulse) { row.Jx+=weight*sub.Jx; row.Jy+=weight*sub.Jy; }
          row.absResidual+=weight*sub.absResidual; row.updates+=sub.updates;
          row.shapeDt+=weight*sub.surface; row.normal+=weight*sub.normal;
        } else {
          if(times)observe(times.leaf,m.h,weight);
          if (cert) acceptCapacity(cert,bounds,local);
          advance(state,m,sx,sy,O, m.c*c-m.s*s, m.s*c+m.c*s,rx,ry,
            mu*load0*S0,mu*load1*S1);
          row.P+=weight*state.P; row.W+=weight*state.W; row.I+=weight*state.I;
          if (impulse) { row.Jx+=weight*state.Jx; row.Jy+=weight*state.Jy; }
          row.absResidual+=weight*state.absResidual;
          row.updates++;
          row.shapeDt+=wh*(S0+4*Sm+S1)/6;
          row.normal+=wh*(S0*load0+2*Sm*(load0+load1)+S1*load1)/6;
        }
        if (exit) {
          left++; escaped+=weight; exitE+=weight*state.E;
          return;
        }
        S0=S1; x=X; y=Y;
        const tmp=m.C*c-m.S*s;
        s=m.S*c+m.C*s; c=tmp;
      }
      row.E+=weight*state.E;
    }
    remaining+=weight;
  }
  seeds(f,nx,ny,ray);
  let previous=0;
  for (const row of out) {
    row.residual=row.W-row.P-(row.E-previous);
    previous=row.E;
    row.M=row.I/row.dt;
  }
  const P=sum(out,q=>q.P), W=sum(out,q=>q.W), E=previous;
  const expected=1+sum(f,q=>q.dt*(-2*B*q.U+Math.abs(q.k)*A*A)/area);
  const stats={
    P,I:sum(out,q=>q.I),W,E,residual:W-E-P,absResidual:sum(out,q=>q.absResidual),
    exitE, excessN:state.maxExcess,
    normal:sum(out,q=>q.normal), targetNormal:sum(out,q=>q.Ndt),
    analyticNormal:sum(f,q=>q.exact), stepNormal:sum(f,q=>q.discrete),
    maxLoadIntegralError:max(f,q=>Math.max(Math.abs(q.exact-q.dt*q.N),Math.abs(q.discrete-q.dt*q.N))),
    maxShapeMeanError:max(out,q=>Math.abs(q.shapeDt/q.dt-1)),
    maxAreaMeanError:max(out,q=>Math.abs(q.areaDt/q.dt-1)),
    absNormalError:sum(out,q=>Math.abs(q.normal-q.Ndt)),
    peakMoment:max(out,q=>Math.abs(q.M)),
    accepted:f.length, slabs:sum(out,q=>q.n), maxStep:max(f,q=>q.maxH),
    updates:sum(out,q=>q.updates), born,left,injected,expected,escaped,remaining,
  };
  assert.ok(Object.values(stats).every(Number.isFinite) && P>=0 && stats.excessN<1e-7);
  assert.ok(Math.abs(injected-expected)<1e-7 && Math.abs(injected-escaped-remaining)<1e-7);
  if (cert) {
    assert.ok(cert.leaves===stats.updates && cert.boundN<=cert.tolerance && cert.maxUnderRatio<=1);
    if(timing){
      for(const [i,q] of timing.entries()){
        assert.equal(q.leaf.count,out[i].updates);assert.equal(q.parent.count+q.splits,q.leaf.count);
        for(const a of [q.parent,q.leaf]){
          assert.equal(Number.isFinite(a.minH),a.count>0);
          assert.ok(a.maxH<=limit*(1+1e-12)&&Math.abs(a.areaH-out[i].areaDt)<5e-10);
          if(!a.count)a.minH=null;
          a.effectiveH=a.areaH?a.areaH2/a.areaH:null;
        }
      }
      assert.equal(sum(timing,q=>q.splits),cert.splits);
      return {stats,rows:out,capacity:cert,timing};
    }
    return {stats,rows:out,capacity:cert};
  }
  return {stats,rows:out};
}
