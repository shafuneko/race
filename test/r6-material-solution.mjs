// Independent solutions on an active yield surface. The formulae
// below use continuous flow, with no projection or numerical ODE.
import assert from 'node:assert/strict';
import {objectiveVisit} from './research/brush-objective.mjs';

const out=x=>console.log(JSON.stringify(x));
const points=[4,8,16,32,64,128];
const D=2000,k=1e6,s=.2,tau=D/(k*s),T=2*tau;
const p={kx:k,ky:k};
function refine(table,keys){
  const rates=keys.map(key=>Math.min(...table.slice(1).map((b,i)=>Math.log2(table[i][key]/b[key]))));
  out({keys,rates,table});
  assert.ok(rates.every(x=>x>1.85));
}

// Start tangent to the circle at (0,D). With theta the angle to the
// imposed positive x slip, theta' = -sin(theta)/tau. Hence cos(theta)
// = tanh(t/tau) and sin(theta) = sech(t/tau). Storage is constant.
const target={x:D*Math.tanh(T/tau),y:D/Math.cosh(T/tau),
  ix:D*tau*Math.log(Math.cosh(T/tau)),iy:D*tau*Math.atan(Math.sinh(T/tau))};
const turn=points.map(m=>{
  let x=0,y=D,ix=0,iy=0,work=0;
  for(let j=0;j<m;j++){
    const q=objectiveVisit(p,x,y,s,0,D,T/m,D,0);
    assert.ok(q.plastic>=0&&Math.abs(Math.hypot(q.x,q.y)-D)<1e-9);
    x=q.x;y=q.y;ix+=q.ix;iy+=q.iy;work+=q.plastic;
  }
  return {m,stress:Math.hypot(x-target.x,y-target.y),impulse:Math.hypot(ix-target.ix,iy-target.iy),
    work:Math.abs(work-s*target.ix)};
});
refine(turn,['stress','impulse','work']);

// Stationary active solution with spin. The prescribed slip supplies
// the plastic normal and the angular velocity supplies the tangent.
let worst=0;
for(const omega of [-90,-60,-10,10,60,90]){
  const b=-omega*tau,c=Math.sqrt(1-b*b);
  let x=D*c,y=D*b,work=0;
  for(let j=0;j<200;j++){
    const a=objectiveVisit(p,x,y,s,0,D,T/200,D,omega);
    x=a.x;y=a.y;work+=a.plastic;
    worst=Math.max(worst,Math.hypot(x-D*c,y-D*b));
  }
  assert.ok(Math.abs(work-D*s*c*T)<1e-10);
}
assert.ok(worst<1e-8);
out({steadySpin:worst});

// Zero imposed slip. Under monotone unloading, df=-K f dLambda,
// so |f| fixes one scalar integral regardless of the unloading rate.
for(const ratio of [1.2,3]){
  const mat={kx:1.2e6,ky:1.2e6/ratio},M=3000,start=M/Math.sqrt(2);
  const exact=l=>[start*Math.exp(-mat.kx*l),start*Math.exp(-mat.ky*l)];
  let lo=0,hi=Math.log(2)/mat.ky;
  for(let i=0;i<80;i++){
    const mid=(lo+hi)/2;
    if(Math.hypot(...exact(mid))>M/2)lo=mid;else hi=mid;
  }
  const [fx,fy]=exact(hi);
  const U=(x,y)=>(x*x/mat.kx+y*y/mat.ky)/2;
  const work=U(start,start)-U(fx,fy);
  const ramp=points.map(m=>{
    let x=start,y=start,plastic=0;
    for(let j=0;j<m;j++){
      const a=objectiveVisit(mat,x,y,0,0,M*(1-j/(2*m)),.002/m,M*(1-(j+1)/(2*m)),0);
      x=a.x;y=a.y;plastic+=a.plastic+a.release;
    }
    const angle=Math.abs(Math.atan2(y,x)-Math.atan2(fy,fx));
    return {m,angle,stress:Math.hypot(x-fx,y-fy),work:Math.abs(work-plastic)};
  });
  out({ratio});
  refine(ramp,['angle','stress','work']);
}
