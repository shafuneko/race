import assert from 'node:assert/strict';
import {advance,point,frozenWheel} from './research/frozen-road-reference.mjs';

const stats={cap:0,exits:0};
function run(p,t,h,mid,N){
  const wheel={N,u:[0,0],g:{N0:N,N1:N,d0:1,d1:1,R:.3,
    fwd:[1,0,0],lat:[0,1,0],axle:[0,1,0],
    J:[[1,0,0,0],[0,1,0,0],[0,0,0,0]],
    angularJ:[[0,0,0,0],[0,0,1,0],[0,0,0,1]]}};
  const rec=[{dt:t,mid,wheels:[wheel]}];
  for(const {o,z,A,B} of frozenWheel(rec,0,h)[0])advance(p,o,z,A,B,stats);
  return p;
}
// Constant normal force, an exactly time-aligned yield, then sliding.
const D=2000,t=.025,k=1.2e6,s=.2;
const q=run(point(0,0),t,t/60,[s,0,0,0],D/(2.25*1.1));
const sliding={force:Math.abs(k*q.dx+D),plastic:Math.abs(q.P-D*(s*t-D/k)),
  energy:Math.abs(q.W-q.P-q.E)};
assert.ok(sliding.force<1e-9&&sliding.plastic<1e-11&&sliding.energy<1e-11);
// Unsaturated fixed tip. The exact angular impulse is -U / yaw.
const yaw=[];
for(const w of [-3,3]){
  const x=.021,y=-.026,T=.04,c=Math.cos(w*T),sn=Math.sin(w*T);
  const dx=c*x+sn*y-x,dy=c*y-sn*x-y;
  const U=.5*(k*dx*dx+1e6*dy*dy);
  let prev=Infinity;
  for(const m of [40,80,160,320]){
    const p=run(point(x,y),T,T/m,[0,0,0,w],30000);
    const error=Math.abs(p.M+U/w);
    assert.ok(Math.hypot(p.dx-dx,p.dy-dy)<1e-13&&p.P===0&&error<prev/3.98);
    yaw.push(error);prev=error;
  }
}
// Unstrained rolling all the way through the outlet in each direction.
for(const sign of [-1,1]){
  const p=run(point(0,.02),.02,.000125,[0,0,sign*8/.3,0],3000);
  assert.ok(Math.abs(p.x+sign*.01)<1e-13&&p.P===0&&p.E<1e-18);
}
assert.equal(stats.exits,2);
console.log(JSON.stringify({sliding,yaw,stats}));
