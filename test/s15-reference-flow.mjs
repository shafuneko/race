// Fixed-reference compressor/charge geometry and observed reverse flow.
// Only the modified blocked-return S15 selects these coordinates.
import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
const PATM=101325, rho=PATM/(287*300), a2=1.4*287*330;
const area=d=>Math.PI*d*d/4;
const near=(a,b,note,tol=2e-9)=>assert.ok(Math.abs(a-b)<tol*Math.max(1,Math.abs(b)),note+': '+a+' vs '+b);
function geometry(p) {
  const {cm,ic,cp}=p.itopo.pipes, A=area(p.comp.d);
  const L=A*(cm.L/area(cm.d)+ic.L/area(ic.d)+cp.L/area(cp.d));
  const V=ic.L*area(ic.d)+cp.L*area(cp.d);
  const U=p.comp.Utip, pref=.5*rho*U*U;
  return {A,L,V,U,pref};
}
function set(base=MECH.I4_TURBO(),sr=48000) {
  const DSP=mechWorkletMain(),d=new DSP(sr);
  d.setPreset(base);
  return d;
}
for(const sr of [22050,24000,44100,48000]) {
  for(const boost of [.0,.45,.90]) for(const phi of [-.14,.18]) {
    const p=MECH.I4_TURBO(),d=set(p,sr),{A,L,V,U,pref}=geometry(p),tc=d.tc;
    const u=.3+.7*boost,v=u*u,psi=.37*v,flow=phi*u,x=flow/(v*.25)-1;
    const pMap=pref*v*v*(.25+.36*(1+1.5*x-.5*x*x*x)),p0=psi*pref;
    const q0=flow*A*U, qThrottle=.04*Math.sqrt(psi)*A*U;
    const C=V/(rho*a2),I=rho*L/A;
    tc.U=u;tc.phi=flow;tc.psi=psi;tc.charge=boost;
    d.tick({rpm:4800, thr:0, load:0, boost, cut:0});
    const q=tc.phi*A*U,p1=tc.psi*pref, dt=1/sr;
    near(I*(q-q0)/dt,pMap-p0,'signed compressor inertance');
    near(C*(p1-p0)/dt,q-qThrottle,'semi-implicit plenum continuity');
    // Power into the lumped fluid system is map pressure × flow less
    // downstream throttle work. The same junction work cancels on both
    // sides. Account for the discrete split-step and O(dt²) terms.
    const e=(q,p)=>.5*(I*q*q+C*p*p);
    const stepPower=(e(q,p1)-e(q0,p0) - .5*(I*(q-q0)**2+C*(p1-p0)**2))/dt - p0*(q-q0);
    near(stepPower,q0*pMap-p0*qThrottle,'fluid energy',1e-8);
    assert.equal(tc.bovFlow,0);
    if(boost>.08&&phi<0) assert.ok(tc.pathFlow>0&&tc.pathFlow<A*U*.25);
    else assert.equal(tc.pathFlow,0);
    assert.ok(Math.abs(tc.pathPressure)<=.05*PATM);
  }
}
const p=MECH.I4_TURBO(), v=MECH.I4_TURBO(), l=MECH.I4_TURBO();
v.itopo.pipes.ic.d*=2; // direct sensitivity, geometry estimates, not an alternate S15
l.itopo.pipes.cm.L*=2;
for(const g of [p,v,l]) {
  const d=set(g),{A,L,V}=geometry(g);
  near(d.wH,Math.sqrt(a2*A/(L*V)),'geometry controls resonance');
}
assert.ok(set(l).wH<set(p).wH && set(v).wH<set(p).wH);
assert.ok(!set(MECH.I4_TURBO('factory-recirculating')).referenceFlow);
assert.ok(!set(MECH.V8_FLAT_TT()).referenceFlow);
assert.ok(!set(MECH.I6_TURBO()).referenceFlow);
for(const sr of [24000,48000]) {
  const cold=set({...p,ov:{...p.ov,rate:0}});
  for(let i=0;i<.065*sr;i++) {
    cold.tick({rpm:5200, thr:0, load:0, boost:0, cut:0});
    assert.equal(cold.inletOut,0); assert.equal(cold.tc.pathPressure,0);
    assert.equal(cold.voices.length,0);
  }
}
// A charged system can keep releasing stored energy briefly after the
// boost proxy reaches zero. It must not sustain/restart the inlet sound.
for (const sr of [24000,48000]) {
  const d=set({...p,ov:{...p.ov,rate:0}},sr);
  const q={rpm:5200,thr:.98,load:.98,boost:.9,cut:0};
  for (let i=0;i<.42*sr;i++) d.tick(q);
  Object.assign(q,{thr:0,load:0,boost:0});
  let burst=0,late=0;const n=Math.round(1.02*sr);
  for (let i=0;i<n;i++) {
    d.tick(q);
    if (i<.4*sr) burst=Math.max(burst,Math.abs(d.inletOut));
    if (i>.9*sr) {
      late=Math.max(late,Math.abs(d.inletOut));
      assert.equal(d.tc.surgeAir,0); assert.equal(d.tc.reliefAir,0);
    }
    assert.ok(Number.isFinite(d.inletOut));
    assert.equal(d.voices.length,0,'combustion afterfire ablated independently');
  }
  assert.ok(burst>.002 && late<.0001 && d.tc.charge<.08,[sr,burst,late,d.tc.charge]);
}
// Similarity at fixed shaft proxy: identical operating trajectories under
// a change of coordinates, even outside the stable cruising points.
for (const boost of [.2, .35, .8]) {
  const sr=24000, u=.3+.7*boost, rpm=4800, thr=.35;
  const original=MECH.I4_TURBO();
  original.comp.referenceFlow=false;
  const a=set(original,sr), b=set(p,sr);
  for(const d of [a,b]) {
    d.s.rpm=rpm;d.s.thr=thr;d.tc.plate=thr;d.tc.U=u;d.tc.charge=boost;
  }
  Object.assign(a.tc,{phi:.12,psi:.16});
  Object.assign(b.tc,{phi:.12*u,psi:.16*u*u});
  const q={rpm,thr,load:thr,boost,cut:0};
  for(let i=0;i<1500;i++) {
    a.tick(q);b.tick(q);
    near(b.tc.phi,a.tc.phi*u,'fixed-proxy orbit / flow');
    near(b.tc.psi,a.tc.psi*u*u,'fixed-proxy orbit / head');
  }
}
// A held throttle in two game-legal steady cruise cases is quiet after
// turbo spool. Blindly retaining unscaled map curves in fixed units fails.
for (const [rpm,thr] of [[4800,.20],[3600,.50]]) {
  const d=set(p,24000), sr=d.sr, r=Math.min(1,(rpm-3000)/1600);
  const boost=thr*(.15+.85*r*r*(3-2*r)), q={rpm,thr,load:thr,boost,cut:0};
  for (let i=0;i<3.35*sr;i++) {
    d.tick(q); assert.equal(d.bad,0);
    if(i>2.35*sr) {
      assert.ok(d.tc.phi>=0);assert.ok(Math.abs(d.inletOut)<1e-5);
    }
  }
}
console.log('PASS fixed-reference inertia, continuity, fluid energy, stable cruise, and no-charge source');
