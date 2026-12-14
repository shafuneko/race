// Independent force-sign, symmetry, energy and open-boundary witnesses.
import assert from 'node:assert/strict';
import { arc,A,B,shape,exitAt } from './path.mjs';
import { advance,Kx,Ky,mu,energy } from './material.mjs';
import { capacityGeometry,createCertificate,subdivideCapacity } from './capacity.mjs';
import { cross,dot,magnitude,supportToWorld } from './pij-input.mjs';
import { solveWheel } from './solve.mjs';

const near=(a,b,e=2e-12)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b} (limit ${e})`);
const same=(a,b,e)=>a.forEach((x,j)=>near(x,b[j],e));
const get=(x=0,y=0)=>({x,y,E:energy(x,y),maxExcess:0,Jx:0,Jy:0});
const V=(q)=>[q.Jx,q.Jy];
function panel({h=.001,x=0,y=0,sx=0,sy=0,O=0,c=1,s=0,L=10000,R=L,fx=0,fy=0}) {
  const q=get(fx,fy);
  advance(q,arc(0,0,O,h),sx,sy,O,c,s,x,y,L,R);
  near(q.W,sx*q.Jx+sy*q.Jy-O*q.I,4e-12);
  assert.ok(q.P>=0 && q.E>=0);
  return q;
}
const blank=panel({L:0,sx:2,sy:-1,O:3,x:.051,y:-.022});
same([blank.Jx,blank.Jy,blank.P,blank.W,blank.I,blank.E],[0,0,0,0,0,0]);
const longitudinal=panel({sx:1,L:600,y:.04});
same([longitudinal.Jx,longitudinal.Jy,longitudinal.P,longitudinal.I,longitudinal.W,longitudinal.E],
  [.45,0,.3,-.018,.45,.15]);
const lateral=panel({sy:1,L:500,x:-.06});
same([lateral.Jx,lateral.Jy,lateral.P,lateral.I,lateral.W,lateral.E],
  [0,.375,.25,-.0225,.375,.125]);
const reversal=panel({sx:-2,L:600,fx:600,y:.04});
same([reversal.Jx,reversal.Jy,reversal.P,reversal.I,reversal.W,reversal.E],[-.3,0,.6,.012,.6,.15]);

// Oblique elastic drive, analytic traction and energy. The exact tip
// couple averages t^2 to h^2/3, whereas the legacy midpoint force uses h^2/4.
const d={h:.0005,sx:.21,sy:-.37,x:-.031,y:.052};
const oblique=panel(d);
const f=[Kx*d.sx,Ky*d.sy], j=f.map(v=>v*d.h*d.h/2);
const tip=(Ky-Kx)*d.sx*d.sy*d.h**3;
const I0=d.x*j[1]-d.y*j[0];
same(V(oblique),j); near(oblique.P,0);
near(oblique.I,I0+tip/4); near(oblique.I-(I0+tip/3),-tip/12);
near(oblique.W,.5*d.h*d.h*(Kx*d.sx**2+Ky*d.sy**2)); near(oblique.W,oblique.E);

const spin={...d,O:8,L:170,fx:15,fy:-28,c:Math.cos(.4),s:Math.sin(.4)};
const q=panel(spin), mirror=panel({...spin,y:-spin.y,sy:-spin.sy,O:-spin.O,s:-spin.s,fy:-spin.fy});
same(V(mirror),[q.Jx,-q.Jy]); near(mirror.I,-q.I);
same([mirror.P,mirror.W,mirror.E],[q.P,q.W,q.E]);
const remap=panel({...spin,x:spin.y,y:-spin.x,sx:spin.sy,sy:-spin.sx,c:spin.s,s:-spin.c});
same(V(remap),[q.Jy,-q.Jx]);
same([remap.I,remap.P,remap.W,remap.E],[q.I,q.P,q.W,q.E]);
const fwd=[1,0,0],lat=[0,1,0];
same(supportToWorld(q.Jx,q.Jy,fwd,lat),supportToWorld(remap.Jx,remap.Jy,lat,[-1,0,0]));
const axis=[1,2,-3].map(x=>x/Math.sqrt(14)), theta=.81;
const rot=v=>v.map((x,i)=>x*Math.cos(theta)+cross(axis,v)[i]*Math.sin(theta)+axis[i]*dot(axis,v)*(1-Math.cos(theta)));
const rotated=supportToWorld(q.Jx,q.Jy,rot(fwd),rot(lat));
same(rotated,rot([q.Jx,q.Jy,0]));
near(dot(rotated,cross(rot(fwd),rot(lat))),0); near(magnitude(rotated),magnitude(V(q)));

// Exact isotropic pure rotation on fixed symmetric nominal points, not
// a changed law on replay. Independently integrate e'=-O*J2(r+e) with RK4.
function isotropic(x,y,h,O,K) {
  const C=Math.cos(O*h), S=Math.sin(O*h), a=Math.sin(O*h)/O-h,b=-(1-C)/O;
  const E=K*(x*x+y*y)*(1-C), expected=[K*(a*x-b*y),K*(a*y+b*x)];
  const exactI=x*expected[1]-y*expected[0];
  const e=[(C-1)*x+S*y,(C-1)*y-S*x];
  const ode=([u,v])=>[O*(y+v),-O*(x+u),K*u,K*v];
  const add=(p,d,s)=>p.map((v,i)=>v+s*d[i]);
  const n=1024,k=h/n;
  let out=[0,0,0,0];
  for(let j=0;j<n;j++){
    const l=ode(out), m=ode(add(out,l,k/2)), z=ode(add(out,m,k/2)), r=ode(add(out,z,k));
    out=out.map((v,i)=>v+k*(l[i]+2*m[i]+2*z[i]+r[i])/6);
  }
  same(out,[...e,...expected],2e-11);
  near(E,.5*K*(out[0]**2+out[1]**2),2e-11);
  near(-O*exactI,E,2e-11);
  return {J:supportToWorld(...expected,rot(fwd),rot(lat)),I:exactI,P:0,W:E,E};
}
const a=isotropic(.043,.028,.002,7,1e6), b=isotropic(-.043,-.028,.002,7,1e6);
same(a.J,b.J.map(x=>-x)); near(a.I,b.I); near(a.E,b.E);
assert.ok(a.I<0&&a.P===0&&a.W>0);
const an=panel({x:.043,y:.028,O:7}), bn=panel({x:-.043,y:-.028,O:7});
same(V(an),V(bn).map(x=>-x)); same([an.I,an.P,an.W,an.E],[bn.I,bn.P,bn.W,bn.E]);

// A loaded ray crosses X=-A after 50 us in a nominal 125-us step. It
// continuously releases stored stress under a falling quadratic cap.
const U=-10,N=1000, xe=-.0745, ye=.03, max=.000125;
const h=exitAt(xe,ye,xe+U*max,ye,U,0,max), m=arc(U,0,0,h);
near(h,.00005,1e-16);
const startS=shape(xe,ye), midS=shape(xe+m.dx/2,ye);
const startStress=mu*N*startS, exit=get(startStress,0), cert=createCertificate(.01), out={};
subdivideCapacity(capacityGeometry(U,0,0),cert,out,exit,m,0,0,xe,ye,1,0,
  xe+m.dx/2,ye,startS,midS,0,N,N);
const exactJ=mu*N*h*(startS+4*midS)/6;
assert.ok(cert.splits>0);
near(out.Jx,exactJ,h*cert.underBoundN+1e-14); near(out.Jy,0); near(out.I,-ye*out.Jx);
near(out.P,energy(startStress,0)); same([out.W,exit.E,exit.x,exit.y],[0,0,0,0]);
// Newly entering ray begins at 70 us and has only the remaining 55 us.
const t=.000070, dur=max-t, incoming=get(), slip=.2, yn=.02, flow=arc(-8,0,0,dur);
advance(incoming,flow,slip,0,0,1,0,A+flow.mx,yn,0,mu*N*shape(A+flow.dx,yn));
const free=.5*Kx*slip*dur**2;
same([incoming.Jx,incoming.Jy,incoming.I,incoming.P,incoming.W,incoming.E],
  [free,0,-yn*free,0,slip*free,slip*free]);
same([.17*(out.Jx+incoming.Jx),.17*(out.Jy+incoming.Jy)],[.17*(exactJ+free),0],.17*h*cert.underBoundN+1e-14);

// Entire open patch steady-state pure lateral exact xi integration and
// independent width quadrature; no force taken from W or I. This also
// exercises actual quadrature weights, influx, outflow and capacity splits.
const V0=8, N0=3000, sy=.25, dur0=2*A/V0, D=2.25*mu*N0, H=Ky*sy*A/V0;
const symEdge=Math.sqrt(1-H/(2*D));
function exactPatch(n) {
  let F=0,M=0,E=0;
  for(const [a,b] of [[0,symEdge],[symEdge,1]]) for(let i=0;i<=n;i++){
    const eta=a+(b-a)*i/n, c=D*(1-eta*eta), x=c===0?1:Math.min(1,H/c-1);
    const w=(i===0||i===n?1:i%2?4:2)*(b-a)/(3*n);
    F+=w*.5*(c*(x-x**3/3+2/3)+H*(.5-x+x*x/2));
    M+=w*A*.5*(c*(x*x/2-x**4/4-.25)+H*(1/6-x*x/2+x**3/3));
    E+=w*(c*c*(x-2*x**3/3+x**5/5+8/15)+H*H*(1/3-x+x*x-x**3/3))/(4*Ky);
  }
  return {J:[0,F*dur0],I:M*dur0,P:sy*F*dur0,W:sy*F*dur0,E};
}
const target=exactPatch(4096), ctrl=exactPatch(2048);
same(target.J,ctrl.J,1e-9);
const steady=[0,dur0].map(t=>({t,dt:dur0,N:N0,load:[[0,N0],[1,N0]],U:-V0,k:0,O:0,sx:0,sy}));
const sol=solveWheel(steady,256,96,31.25e-6,.01,true);
const last=sol.rows[1];
assert.ok(sol.capacity.splits>0&&sol.stats.born>256*96&&sol.stats.left>0);
near(last.Jx,0); near(last.W,sy*last.Jy,1e-10);
for(const k of ['I','P','W','E']) near(last[k]/target[k],1,.001);
near(last.Jy/target.J[1],1,.001);
const fast=solveWheel(steady,16,6,125e-6,.01,true);
const {rows:old}=solveWheel(steady,16,6,125e-6,.01);
assert.deepEqual(fast.rows.map(({Jx,Jy,...q})=>q),old);
assert.ok(old.every(row=>!('Jx' in row)&&!('J' in row)));
console.log(JSON.stringify({status:'PASS',cases:['zero-load','pure-x','pure-y','yield reversal','oblique-tip',
  'mirror','rotated/relabelled axes','isotropic exact/RK4 rotational pair','anisotropic rotational pair',
  'exit/entry partial steps','whole-patch steady'],exit:{h,J:out.Jx,exactJ,splits:cert.splits},
  incoming:{dur,J:incoming.Jx},wholePatch:{J:[last.Jx,last.Jy],P:last.P,I:last.I,W:last.W,E:last.E,target,splits:sol.capacity.splits}}));
