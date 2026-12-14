// Optional material-path certificate. Does not change the constitutive law.
// The rectangle and exact characteristic are the same as in path.mjs.
import assert from 'node:assert/strict';
import { A,B,arc,shape } from './path.mjs';
import { advance,mu } from './material.mjs';

const iA2=1/(A*A), iB2=1/(B*B);
const allowance=1e-8; // N, covers observed norm/return-map roundoff, not physics

export function capacityGeometry(U,k,O) {
  assert.ok([U,k,O].every(Number.isFinite) && U+Math.abs(k)*B<0);
  const p=Math.abs(k), D=-U+p*B, k2=k*k;
  // Derivative envelopes for the dimensionless coordinates X/A,Y/B.
  const x1=D/A, y1=p*A/B, x2=k2, y2=p*D/B;
  const ax=2*x1, ay=2*y1;
  const axx=2*(x1*x1+x2), ayy=2*(y1*y1+y2);
  const shape2=2.25*(axx+2*ax*ay+ayy);
  const shape3=2.25*(2*(3*x1*x2+k2*x1)+3*axx*ay+3*ax*ayy+
    2*(3*y1*y2+k2*y1));
  return {U,k,O,shape2,shape3};
}

export function capacityFrame({U,k,O,sx,sy,N,dt,load}) {
  assert.ok([sx,sy,N,dt].every(Number.isFinite) && N>=0 && dt>0);
  assert.ok(load.length>=2 && load[0][0]===0 && load.at(-1)[0]===1);
  for (let j=0;j<load.length;j++) {
    const [t,n]=load[j], p=load[j-1];
    assert.ok([t,n].every(Number.isFinite) && n>=0 && (!p || t>p[0] || (t===p[0] && n===p[1])),
      'A8 capacity requires continuous piecewise-linear load in each frame');
  }
  return capacityGeometry(U,k,O);
}

// For a subslab inside the patch, the force on each reconstructed straight
// piece is bounded by the full slab's capacity secant (triangle inequality).
// Hence its excess is bounded by sup(max(0,C''))*h^2/8, including both pieces
// through a yield event. Bound C'' from its midpoint and an analytic bound
// on |C'''|. Work with the actual load difference; never divide by a tiny h.
export function capacityBounds(g,h,L,R,x,y,out) {
  const {U,k,shape2,shape3}=g;
  const D=k*y-U, p=k*y, xx=x*x, kxx=k*k*xx;
  const X=1-xx*iA2, Y=1-y*y*iB2;
  const dx=2*x*D*iA2, dy=-2*p*x*iB2;
  const S1=2.25*(dx*Y+X*dy);
  const S2=2.25*(-2*(D*D-kxx)*iA2*Y+2*dx*dy+2*(p*D-kxx)*iB2*X);
  const d=R-L;
  const slope=(L+R)*.5*h*S2+2*d*S1;
  const radius=.5*h*(Math.max(L,R)*shape3*h+3*Math.abs(d)*shape2);
  const factor=mu*h/8;
  out.over=allowance+factor*Math.max(0,slope+radius);
  out.under=allowance+factor*Math.max(0,radius-slope);
}

export function createCertificate(tolerance) {
  // Even at the edge, the requested budget must exceed the roundoff allowance.
  assert.ok(Number.isFinite(tolerance) && .01*tolerance>allowance);
  return { tolerance, edgeTolerance:.01*tolerance, relativeTolerance:.01*tolerance,
    splits:0, leaves:0, boundN:0, underBoundN:0, maxUnderRatio:0, maxDepth:0 };
}

// Concavity cannot cause an inadmissible chord, but a chord below the true
// capacity can erase sliding work (including an entire zero-endpoint hump).
// This criterion guards both signs, with an absolute floor at contact loss
// and relative tolerance on interior capacity, not on net wheel moment.
export function localTolerance(cert,L,R) {
  return Math.max(cert.edgeTolerance,cert.relativeTolerance*Math.min(L,R));
}
export function acceptCapacity(cert,bounds,under,depth=0) {
  if (bounds.over>cert.boundN) cert.boundN=bounds.over;
  if (bounds.under>cert.underBoundN) cert.underBoundN=bounds.under;
  const ratio=bounds.under/under;
  if (ratio>cert.maxUnderRatio) cert.maxUnderRatio=ratio;
  if (depth>cert.maxDepth) cert.maxDepth=depth;
  cert.leaves++;
}

// In a replay, call only for a slab rejected by the bound. Positions and
// angles at the outer endpoints remain those of the original ray; midpoints
// are exact characteristics. Re-integrate state, do not clamp a report.
export function subdivideCapacity(g, cert, total, state, m, sx,sy,
  x,y,c,s, rx,ry,S0,Sm,S1, L,R, visit=undefined, maxStep=Infinity) {
  const {U,k,O}=g;
  const bounds={};
  total.P=0; total.I=0; total.W=0; total.absResidual=0;
  total.surface=0; total.normal=0; total.updates=0;
  const impulse=state.Jx!==undefined;
  if (impulse) { total.Jx=0; total.Jy=0; }
  function run(m,x,y,c,s,rx,ry,S0,Sm,S1,L,R,depth) {
    capacityBounds(g,m.h,L,R,rx,ry,bounds);
    const local=localTolerance(cert,mu*L*S0,mu*R*S1);
    if (!(bounds.over<=Math.min(cert.tolerance,local) && bounds.under<=local && m.h<=maxStep)) {
      assert.ok(depth<40 && Number.isFinite(bounds.over+bounds.under), 'Cannot certify A8 capacity');
      cert.splits++;
      const a=arc(U,k,O,.5*m.h), N=(L+R)*.5;
      const ax=a.c*x-a.s*y+a.mx, ay=a.s*x+a.c*y+a.my;
      const mc=m.c*c-m.s*s, ms=m.s*c+m.c*s;
      const bx=a.c*rx-a.s*ry+a.mx, by=a.s*rx+a.c*ry+a.my;
      run(a,x,y,c,s,ax,ay,S0,shape(ax,ay),Sm,L,N,depth+1);
      run(a,rx,ry,mc,ms,bx,by,Sm,shape(bx,by),S1,N,R,depth+1);
      return;
    }
    acceptCapacity(cert,bounds,local,depth);
    const cm=m.c*c-m.s*s, sm=m.s*c+m.c*s;
    if (visit) visit('before',{depth,m,x,y,c,s,rx,ry,L,R,S0,S1,sx,sy,cm,sm,state,
      bound:bounds.over,underBound:bounds.under,under:local});
    advance(state,m,sx,sy,O,cm,sm,rx,ry,mu*L*S0,mu*R*S1);
    if (visit) visit('after',{state});
    const h=m.h;
    total.P+=state.P; total.I+=state.I; total.W+=state.W;
    if (impulse) { total.Jx+=state.Jx; total.Jy+=state.Jy; }
    total.absResidual+=state.absResidual;
    total.surface+=h*(S0+4*Sm+S1)/6;
    total.normal+=h*(S0*L+2*Sm*(L+R)+S1*R)/6;
    total.updates++;
  }
  run(m,x,y,c,s,rx,ry,S0,Sm,S1,L,R,0);
}
