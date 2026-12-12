import assert from 'node:assert/strict';
import {MaterialElasticBrush} from './research/brush-material-elastic.mjs';
import {exactElasticMean} from './research/brush-characteristic-elastic.mjs';
const length=.15,Cx=90000,Cy=75000,make=()=>new MaterialElasticBrush({length,Cx,Cy});
let cases=0,steps=0,maxForceError=0,maxEnergyError=0,maxBalance=0,maxSemigroup=0,maxSegments=0,maxCoverage=0;
function audit(b,o,old){
 const r=o.energy-old+o.outflow-o.work;
 maxBalance=Math.max(maxBalance,Math.abs(r));maxSegments=Math.max(maxSegments,o.segments);
 assert.ok(Math.abs(r)<1e-8&&o.outflow>=0);
 let x=0;
 for(const a of b.segments){maxCoverage=Math.max(maxCoverage,Math.abs(a.lo-x));assert.ok(Math.abs(a.lo-x)<1e-12&&a.hi>a.lo);x=a.hi;}
 assert.ok(Math.abs(x-length)<1e-12);steps++;
}
for(const dt of [.000125,.00025,.001,.002,.008])for(const V of [-60,-30,-1,0,1,30,60]){
 const b=make(),sx=.025,sy=.035,duration=Math.max(.02,Math.min(.5,3*length/(Math.abs(V)||1)));
 for(let i=0;i<Math.ceil(duration/dt);i++){
  const old=b.energy(),o=b.step(dt,V-sx,-sy,V),t=(i+1)*dt;
  const fx=exactElasticMean({length,k:b.kx,slip:sx,t,V}),fy=exactElasticMean({length,k:b.ky,slip:sy,t,V});
  const a=Math.min(length,Math.abs(V)*t),moment=V===0?t*t:(a**3/(3*V*V)+(length-a)*t*t)/length;
  const E=.5*(b.kx*sx*sx+b.ky*sy*sy)*moment;
  const f=Math.hypot(o.fx-fx,o.fy-fy)/Math.max(1,Math.hypot(fx,fy)),e=Math.abs(o.energy-E);
  assert.ok(f<1e-10&&e<1e-8);maxForceError=Math.max(maxForceError,f);maxEnergyError=Math.max(maxEnergyError,e);audit(b,o,old);
 }
 cases++;
}
// Semigroup: same piecewise-constant inputs, split each step into thirds.
for(const dt of [.00025,.001,.008]){
 const a=make(),b=make();
 for(let i=0;i<300;i++){
  const V=[-60,0,30,-.1,1][i%5],vx=V+Math.sin(i*.17),vy=Math.cos(i*.23);
  const E=a.energy(),p=a.step(dt,vx,vy,V);audit(a,p,E);
  let W=0,O=0;
  for(let j=0;j<3;j++){const old=b.energy(),q=b.step(dt/3,vx,vy,V);audit(b,q,old);W+=q.work;O+=q.outflow;}
  const [fx,fy]=b.mean(),err=Math.max(Math.abs(p.fx-fx),Math.abs(p.fy-fy),Math.abs(p.energy-b.energy()),Math.abs(W-p.work),Math.abs(O-p.outflow));
  maxSemigroup=Math.max(maxSemigroup,err);assert.ok(err<1e-7);
 }
 cases++;
}
console.log(JSON.stringify({case:'materialElastic',cases,steps,maxForceError,maxEnergyError,maxBalance,maxSemigroup,maxSegments,maxCoverage}));
console.log('PASS elastic material characteristic reference without remap');
