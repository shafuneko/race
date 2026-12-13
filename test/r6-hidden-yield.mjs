// Free endpoints can both be admissible even when the rotating spring
// reaches the cone strictly inside a visit. Manufacture the peak at a
// known fraction by prescribing the initial *displacement* direction.
import assert from 'node:assert/strict';
import {objectiveVisit} from './research/brush-objective.mjs';

const D=2000,T=.000125;
const max={ledger:0,cap:0,force:0,plastic:0};
let events=0,controls=0;
function path(p,x,y,sx,sy,omega,count){
  const energy=(x,y)=>.5*(x*x/p.kx+y*y/p.ky);
  const initial=energy(x,y);
  let plastic=0,work=0;
  for(let i=0;i<count;i++){
    const q=objectiveVisit(p,x,y,sx,sy,D,T/count,D,omega);
    plastic+=q.plastic+q.release;
    work+=sx*q.ix+sy*q.iy-omega*q.couple;
    x=q.x;y=q.y;
    max.cap=Math.max(max.cap,Math.hypot(x,y)-D);
    assert.ok(q.plastic>=0);
  }
  max.ledger=Math.max(max.ledger,Math.abs(energy(x,y)-initial+plastic-work));
  return {x,y,plastic};
}
for(const kx of [1.2e6,3e6])for(const omega of [-800,-160,160,800]){
  const p={kx,ky:1e6},theta=omega*T;
  for(const frac of [.1,.25,.4,.5,.7,.9]){
    const angle=theta*frac;
    const radius=t=>Math.hypot(kx*Math.cos(t),p.ky*Math.sin(t));
    const outer=Math.max(radius(angle),radius(angle-theta));
    const d=2*D/(kx+outer);
    assert.ok(d*outer<D&&d*kx>D);
    const x=kx*d*Math.cos(angle),y=p.ky*d*Math.sin(angle);
    const q=path(p,x,y,0,0,omega,1),ref=path(p,x,y,0,0,omega,2048);
    assert.ok(q.plastic>0&&ref.plastic>0);
    max.force=Math.max(max.force,Math.hypot(q.x-ref.x,q.y-ref.y));
    max.plastic=Math.max(max.plastic,Math.abs(q.plastic-ref.plastic));
    events++;
    assert.equal(path(p,x*outer/kx,y*outer/kx,0,0,omega,1).plastic,0);
    controls++;
  }
}
// Pure spin on an isotropic yield circle must not generate slip work.
for(const omega of [-800,800]){
  const q=path({kx:1e6,ky:1e6},D,0,0,0,omega,1);
  assert.ok(q.plastic<1e-12);
  controls++;
}
// Independent audit 4, nonzero input during the hidden excursion.
const phi=.034,r=D*(1-1e-5),args=[{kx:1.2e6,ky:1e6},r*Math.cos(phi),r*Math.sin(phi),0,.2,800];
const q=path(...args,1),ref=path(...args,16384);
const forceError=Math.hypot(q.x-ref.x,q.y-ref.y);
console.log(JSON.stringify({events,controls,max,q,ref,forceError}));
assert.ok(max.cap<1e-8&&max.ledger<1e-10&&max.force<2);
assert.ok(q.plastic>0&&forceError<.1);
