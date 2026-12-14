import assert from 'node:assert/strict';
import { knots } from './history.mjs';
import { A, B, arc, exitAt, nodes, partition, shape } from './path.mjs';
import { advance, energy, Kx, Ky, project } from './material.mjs';
import { solveWheel } from './solve.mjs';

function near(x,y,eps=2e-12) {
  assert.ok(Math.abs(x-y)<=eps, x+' != '+y);
}
function trial(x,y,sx,sy,L,R,O=0,rx=0,ry=0,cm=1,sm=0) {
  const q={x,y,E:energy(x,y),maxExcess:0};
  advance(q,arc(0,0,O,.001),sx,sy,O,cm,sm,rx,ry,L,R);
  near(q.absResidual,0);
  return q;
}
const ramp=trial(0,0,1,0,600,600);
near(ramp.x,600); near(ramp.W,.45); near(ramp.P,.3); near(ramp.E,.15);
const release=trial(600,0,0,0,600,0);
near(release.W,0); near(release.P,.15); near(release.x,0);
const reverse=trial(600,0,-2,0,600,600);
near(reverse.W,.6); near(reverse.P,.6); near(reverse.x,-600);
const lat=trial(0,0,0,1,2000,2000,0,-.06,0);
near(lat.I,-.03); near(lat.P,0); near(lat.W,.5);
// 90° material orientation exchanges the stiffness axes.
const turned=trial(0,0,0,1,2000,2000,0,-.06,0,0,1);
near(turned.I,-.036); near(turned.x,1200);
const rot=trial(0,1000,0,0,2000,2000,10);
near(rot.x/Kx,.001*.01/(1+.005**2));
near(rot.y/Ky,.001*(1-.005**2)/(1+.005**2));
near(rot.W,-10*rot.I); assert.ok(rot.I<0 && rot.W>0);
const proj={};
project(1050,1400,1000,proj);
near(Math.hypot(proj.x,proj.y),1000);
near((1050-proj.x)/(Kx*proj.x),(1400-proj.y)/(Ky*proj.y),1e-19);
assert.ok(proj.x < 600 && proj.y > 800); // not a radial cutoff
const k=2, x=.001, y=B-1e-7;
const m=arc(-8,k,0,.0004);
const X=m.C*x-m.S*y+m.dx, Y=m.S*x+m.C*y+m.dy;
assert.ok(Y<B && X<0);
const t=exitAt(x,y,X,Y,-8,k,m.h);
assert.ok(t>0 && t<m.h);
const z=arc(-8,k,0,t);
near(z.S*x+z.C*y+z.dy,B);
near(exitAt(-.07,.01,-.08,.01,-10,0,.001),.0005);
const first=knots(25,{d0:-1,d1:1,N0:0,N1:100});
assert.deepEqual(first,[[0,0],[.5,0],[.75,50],[1,100]]);
for (const [N,d0,d1,N0,N1] of [[25,-1,1,0,100],[10,1,-1,500,0],[12,1,1,0,0],[0,1,1,100,300]]) {
  const r=partition({load:knots(N,{d0,d1,N0,N1}),N,U:-1,k:1,O:1,dt:.001},.000125);
  near(r.exact,N*.001); near(r.discrete,N*.001);
}
let integral=0;
for(const u of nodes(16)) for(const v of nodes(6))
  integral+=shape(A*(2*u-1),B*(2*v-1))/96;
near(integral,1);
// One full replacement with zero slip must produce no stress or work.
const blank=solveWheel([{t:0,dt:.015,N:3000,load:[[0,3000],[1,3000]],
  U:-10,k:0,O:0,sx:0,sy:0}],16,6,.0001).stats;
near(blank.injected,2); near(blank.remaining,1); near(blank.escaped,1);
near(blank.P+blank.W+blank.I+blank.E,0); near(blank.exitE,0);
console.log('PASS: onset, unloading, reversal, sign, skew stiffness, spin, side grazing, exit, loads, quadrature, replacement');
