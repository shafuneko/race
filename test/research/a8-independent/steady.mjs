// End-to-end partial-slip check, including replacement and signed yaw.
// No spin, constant U=-V. At fixed transverse coordinate eta=Y/B,
// the cap C=D(1-eta²)(1-xi²) is concave in time since entry.
// After one residence time, fy=min(C,H(1-xi)), xi=X/A.
// Integrate polynomials in xi analytically, then Simpson in eta.
import assert from 'node:assert/strict';
import { A } from './path.mjs';
import { Ky,mu } from './material.mjs';
import { solveWheel } from './solve.mjs';
const V=8,N=3000,s=.25,dt=2*A/V,D=2.25*mu*N,H=Ky*s*A/V;
const edge=Math.sqrt(1-H/(2*D));
function lane(eta) {
  const c=D*(1-eta*eta), x=c===0?1:Math.min(1,H/c-1);
  const F=.5*(c*(x-x**3/3+2/3)+H*(.5-x+x*x/2));
  const M=A*.5*(c*(x*x/2-x**4/4-.25)+H*(1/6-x*x/2+x**3/3));
  const E=(c*c*(x-2*x**3/3+x**5/5+8/15)+H*H*(1/3-x+x*x-x**3/3))/(4*Ky);
  return {F,M,E};
}
function exact(n) {
  const r={F:0,M:0,E:0};
  for(const [a,b] of [[0,edge],[edge,1]]) {
    for(let j=0;j<=n;j++) {
      const q=lane(a+(b-a)*j/n), w=(j===0||j===n?1:j%2?4:2)*(b-a)/(3*n);
      for(const k of Object.keys(r)) r[k]+=w*q[k];
    }
  }
  return {W:r.F*s*dt,P:r.F*s*dt,I:r.M*dt,E:r.E};
}
const target=exact(2048),other=exact(1024);
for (const k of Object.keys(target)) assert.ok(Math.abs(target[k]-other[k])<1e-9);
const table=[];
for(const n of [64,128,256]) {
  const frames=[0,dt].map(t=>({t,dt,N,load:[[0,N],[1,N]],U:-V,k:0,O:0,sx:0,sy:s}));
  const q=solveWheel(frames,n,3*n/8,dt/(2*n));
  const [first,last]=q.rows;
  assert.ok(last.I<0 && Math.abs(last.E-first.E)<1e-10 && q.stats.exitE===0);
  const error={};
  for(const k of Object.keys(target)) error[k]=Math.abs(last[k]/target[k]-1);
  table.push({nx:n,maxStep:q.stats.maxStep,P:last.P,I:last.I,W:last.W,E:last.E,error});
}
assert.ok(Object.values(table.at(-1).error).every(x=>x<.001));
console.log(JSON.stringify({target,table},null,2));
