import assert from 'node:assert/strict';
import {dot,cross,add,scale,rotation} from './research/tire-frame-transport.mjs';
import {brushPatch,freshHistory,advancePatch,historyEnergy} from './research/moving-history-patch.mjs';
import {materialFlow,lateralSweep} from './research/patch-material-flow.mjs';

const mag=v=>Math.hypot(...v),sub=(a,b)=>add(a,scale(b,-1)),unit=a=>scale(a,1/mag(a));
const I=[[1,0,0],[0,1,0],[0,0,1]],R=.3;
const make=(nx,ny)=>brushPatch({nx,ny,transport:'movingPaths',ratio:1});
const metrics={geometry:0,sweeps:0,steps:0,maxOldPureYaw:0};
function check(key,e,bound){
  assert.ok(e>=0&&e<bound,JSON.stringify({key,e,bound}));
  metrics[key]=Math.max(metrics[key]??0,e);
}

// Independently differentiate a point at a fixed patch coordinate, including
// geometric support migration. Subtract its speed from the rigid material
// velocity. Axle spin, steer, changing inclination, bank and hub translation.
for(const bank of [-.3,0,.3])for(const tilt of [-.8,0,.8])for(const steer of [-.4,.2])
for(const yaw of [-3,2])for(const spin of [-40,0,40])for(const tiltRate of [-2,0,2]){
  const plane=rotation(I[2],bank),n=plane(I[1]),lat=plane(rotation(I[1],steer)(I[0]));
  const fwd=cross(lat,n),axle=rotation(fwd,tilt)(lat);
  const omega=add(scale(axle,spin),add(scale(n,yaw),scale(fwd,tiltRate)));
  const g={fwd,lat,axle,R,angularJ:I},a=materialFlow(g,omega);
  check('yaw',Math.abs(a.yaw-yaw),1e-11);
  check('roll',Math.abs(a.roll-spin),1e-11);
  if(!spin&&tiltRate===0)metrics.maxOldPureYaw=Math.max(metrics.maxOldPureYaw,Math.abs(R*dot(axle,omega)));
  const hub=[4,-.3,-12],axis=unit(omega);
  for(const x of [-.07,0,.07])for(const y of [-.09,0,.09]){
    const location=t=>{
      const b=rotation(axis,t*mag(omega))(axle);
      const offset=scale(unit(sub(n,scale(b,dot(n,b)))),-R);
      const f=unit(cross(b,n));
      return add(add(scale(hub,t),offset),add(scale(f,x),scale(cross(n,f),y)));
    };
    const h=1e-6,patch=scale(sub(location(h),location(-h)),.5/h);
    const v=sub(add(hub,cross(omega,location(0))),patch);
    check('speed',Math.hypot(dot(fwd,v)+a.tread+a.twist*y,dot(lat,v)-a.twist*x),1e-8);
    metrics.geometry++;
  }
}
assert.ok(metrics.maxOldPureYaw>.6);
assert.throws(()=>materialFlow({axle:I[1],fwd:I[2],lat:I[0],angularJ:I,R},[0,1,0]));

// Lateral variance and energy flux, including shifts beyond patch width.
for(const nx of [1,8,17])for(const ny of [1,3,8])for(const twist of [-400,-3,0,3,400]){
  const p=make(nx,ny),h=freshHistory(p);
  for(let i=0;i<p.n;i++){
    h.x[i]=1000*Math.sin(i+.1);h.y[i]=-500*Math.cos(i);h.z[i]=.5+.4*Math.sin(i);
    h.bx[i]=130*Math.cos(i);h.by[i]=70*Math.sin(i+.2);
  }
  const b=lateralSweep(p,h,twist,.01);
  check('sweepJ',Math.abs(historyEnergy(p,b.history)-historyEnergy(p,h)+b.outflow+b.remap),1e-11);
  assert.ok(b.remap>=0&&b.outflow>=0&&b.history.z.every(z=>z>=0&&z<=1));
  metrics.sweeps++;
}

// Suppress the slip source only in this manufactured passive tracer test.
// The exact characteristic is a rotation around (0,-R/sin(tilt)).
// Compact initial data and a short horizon keep the exact support interior.
const geometry=(p,gamma)=>({fwd:I[2],lat:I[0],axle:[Math.sqrt(1-gamma*gamma),gamma,0],R,angularJ:I,
  rows:p.p.map(()=>({r:[0,0,0],x:[0,0,0],y:[0,0,0]}))});
for(const spin of [-20,20]){
  const gamma=.6,T=.005,angle=spin*gamma*T,errors=[];
  const profile=(x,y)=>1000*Math.max(0,1-((x-Math.sign(spin)*.02)/.032)**2-((y-.018)/.044)**2)**3;
  for(const nx of [12,24,48,96]){
    const p=make(nx,nx),g=geometry(p,gamma),v=scale(g.axle,spin);
    const dx=p.length/nx,dy=p.width/nx,steps=nx/2;
    const x=i=>p.length/2-(i%nx+.5)*dx,y=i=>(Math.floor(i/nx)+.5)*dy-p.width/2;
    let h=freshHistory(p);
    for(let i=0;i<p.n;i++){
      h.x[i]=profile(x(i),y(i));
      h.bx[i]=profile(x(i)-dx/2,y(i))-profile(x(i)+dx/2,y(i));
    }
    for(let j=0;j<steps;j++){
      const a=advancePatch(p,h,g,v,1e10,T/steps);
      check('tracerJ',Math.abs(a.balance),1e-10);
      assert.ok(a.maxCap===0&&a.plastic===0&&a.lateralOutflow>=0&&a.lateralRemap>=0);
      h=a.history;metrics.steps++;
    }
    let sum=0,ref=0;
    for(let i=0;i<p.n;i++){
      const Y=y(i)+R/gamma;
      const exact=profile(x(i)*Math.cos(angle)+Y*Math.sin(angle),Y*Math.cos(angle)-x(i)*Math.sin(angle)-R/gamma);
      sum+=(h.x[i]-exact)**2;ref+=exact**2;
    }
    const relative=Math.sqrt(sum/ref);errors.push(relative);
    console.log(JSON.stringify({case:'rigidCharacteristics',spin,nx,steps,relative}));
  }
  for(let k=1;k<errors.length;k++)assert.ok(errors[k]<errors[k-1]);
}

// Pure normal-axis steering of a tilted disk has no material renewal.
// It can still generate slip: these manufactured rows isolate advection.
{
  const p=make(8,3),g=geometry(p,.6),h=freshHistory(p);
  h.x.fill(100);h.by.fill(75);h.z.fill(.5);
  const a=advancePatch(p,h,g,[0,3,0],1e6,.01);
  assert.equal(a.tread,0);
  check('pureYawJ',Math.abs(a.energy-historyEnergy(p,h))+a.outflow+a.upwind,1e-12);
  metrics.steps++;
}
console.log(JSON.stringify({case:'materialFlow',...metrics}));
