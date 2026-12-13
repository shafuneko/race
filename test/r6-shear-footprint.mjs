// Offset of the shear footprint relative to the normal support.
// Verify the kinematics, contact lever and work independently.
import assert from 'node:assert/strict';
import {brushPatch,freshHistory} from './research/moving-history-patch.mjs';
import {carcassPatch,freshCarcass,advanceCarcass} from './research/moving-patch-carcass.mjs';
import {materialTrial,traceLabel} from './research/brush-material.mjs';
import {dot} from './research/suspension-jacobian.mjs';

const patch=offset=>carcassPatch(brushPatch({nx:4,ny:2,pressure:'parabolic',ratio:1,
  transport:'material',weakening:'none',resolution:{scheme:'tread',seconds:.001,travel:.08,angle:.1,alignExits:true}}),{offset});
const p=patch('shear'),nominal=patch('nominal');
const init={...freshCarcass(freshHistory(p)),q:[.012,-.009]};
const original=structuredClone(init);
assert.throws(()=>patch('invalid'));
const frame=gamma=>({fwd:[1,0,0],lat:[0,1,0],axle:[0,Math.cos(gamma),Math.sin(gamma)],R:.3,
  J:[[1,0,0,0],[0,1,0,0],[0,0,0,0]],
  angularJ:[[0,0,0,0],[0,0,Math.cos(gamma),0],[0,0,Math.sin(gamma),1]]});
const max={position:0,force:0,moment:0,work:0,ledger:0,cap:0,interface:0,capacity:0};
const check=(key,x)=>max[key]=Math.max(max[key],Math.abs(x));
const rotate=(x,y,t)=>[x*Math.cos(t)-y*Math.sin(t),x*Math.sin(t)+y*Math.cos(t)];
const [qx,qy]=init.q;
// Constant offset, exact road-frame circular motion.
// The tip is stationary, the support origin travels at constant body
// velocity and the root follows a displaced arc relative to the support.
const errors=[];
for(const dt of [.001,.0005,.00025,.000125]){
  let err=0;
  for(const camber of [-.27,.27])for(const roll of [-20,20])for(const yaw of [-3,3]){
    const tread=.3*roll,k=Math.sin(camber)*roll,omega=yaw+k;
    const v=[-.1,.15,roll,yaw];
    const g=frame(camber);
    const o=materialTrial(p,init,g,v,30000,dt)([0,0]);
    const [mx,my]=rotate(v[0]+tread,v[1],yaw*dt/2).map(x=>x*2*Math.sin(yaw*dt/2)/yaw);
    assert.equal(o.exits,0);assert.equal(o.plastic,0);
    for(const [i,x] of init.X.entries()){
      const y=init.Y[i],c=tread/k;
      const [X,Y]=rotate(x+qx,y+qy+c,k*dt);
      check('position',o.history.X[i]+qx-X);
      check('position',o.history.Y[i]+qy-(Y-c));
      const [a,b]=rotate(X,Y-c,yaw*dt);
      const [dx,dy]=rotate(x+qx-mx-a,y+qy-my-b,-omega*dt);
      err=Math.max(err,Math.hypot(o.history.x[i]-p.kx*dx,o.history.y[i]-p.ky*dy));
    }
  }
  errors.push(err);
}
for(let i=1;i<errors.length;i++)assert.ok(errors[i]<errors[i-1]/7.9);
// A shifted footprint in pure yaw is equivalent to translating the
// center velocity by yaw J q AND adding q cross F about the old origin.
const rate=[.03,-.1],dt=.001;
for(const N of [0,100,3000,30000])for(const yaw of [-3,0,3]){
  const g=frame(0),v=[-.35,.5,12,yaw],X=qx+rate[0]*dt/2,Y=qy+rate[1]*dt/2;
  const a=materialTrial(p,init,g,v,N,dt)(rate);
  const b=materialTrial(nominal,init,g,[v[0]-yaw*Y,v[1]+yaw*X,12,yaw],N,dt)(rate);
  for(let k=0;k<3;k++)check('force',a.F[k]-b.F[k]);
  check('moment',a.moment[2]-b.moment[2]-X*b.F[1]+Y*b.F[0]);
  check('work',a.work+dt*(dot(a.Q,v)+rate[0]*a.F[0]+rate[1]*a.F[1]));
}
// Cross each opposite face under displaced rigid transport. Compare
// a full arc with two pieces, counting exits independently of location.
let exits=0;
for(const x of [-.07499,.07499])for(const y of [-.09499,.09499])
for(const d of [-.04,.04])for(const k of [-.08,.08]){
  const arc=(x,y,s)=>traceLabel(x,y,s*d,s*k,.075,.095,true,qx,qy);
  const full=arc(x,y,1),a=arc(x,y,.5),b=arc(a.x,a.y,.5);
  check('position',full.x-b.x);check('position',full.y-b.y);
  assert.equal(full.parts.length+1,a.parts.length+b.parts.length);
  exits+=full.parts.length-1;
}
assert.ok(exits>0);
// Independent circle/edge intersections using absolute polar angles.
// Check every event, including a second crossing after slot recycling.
const cases=20000;
let seed=903,events=0,twice=0;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
let timing=0,position=0;
for(let j=0;j<cases;j++){
  const a=.075,b=.095,x=(2*rand()-1)*a,y=(2*rand()-1)*b;
  const dx=(rand()-.5)*.08,dy=(rand()-.5)*.08;
  const d=(j%2?1:-1)*(.005+.06*rand());
  const k=d*(j%4<2?1:-1)*(.1+.65*rand())/.3;
  const cx=-dx,cy=-dy-d/k;
  const q=traceLabel(x,y,d,k,a,b,true,dx,dy);
  let X=x,Y=y,time=0;
  for(const arc of q.parts){
    const r=Math.hypot(X-cx,Y-cy),phase=Math.atan2(Y-cy,X-cx);
    let end=1,axis;
    function candidate(alpha,edge,side){
      const velocity=k*r*(edge===0?-Math.sin(alpha):Math.cos(alpha));
      if(velocity*side<=0)return;
      const delta=alpha-phase;
      const t=time+Math.atan2(Math.sin(delta),Math.cos(delta))/k;
      if(t>time&&t<end){end=t;axis=edge;}
    }
    for(const sign of [-1,1]){
      const c=(sign*a-cx)/r,s=(sign*b-cy)/r;
      if(Math.abs(c)<1)for(const angle of [Math.acos(c),-Math.acos(c)])candidate(angle,0,sign);
      if(Math.abs(s)<1)for(const angle of [Math.asin(s),Math.PI-Math.asin(s)])candidate(angle,1,sign);
    }
    const angle=phase+k*(end-time);
    X=cx+r*Math.cos(angle);Y=cy+r*Math.sin(angle);
    assert.equal(arc.exit,end<1);
    timing=Math.max(timing,Math.abs(arc.end-end));
    position=Math.max(position,Math.hypot(arc.x1-X,arc.y1-Y));
    if(axis===0)X=-X;
    if(axis===1)Y=-Y;
    if(arc.exit)events++;
    time=end;
  }
  if(q.parts.length>2)twice++;
  assert.equal(time,1);
}
assert.ok(twice>0&&timing<1e-9&&position<1e-11);
for(const gamma of [-.27,0,.27])for(const yaw of [-3,3])for(const roll of [-85,0,85]){
  const v=[-.5,.2,roll,yaw],g=frame(gamma);
  let h=init;
  for(const N of [3000,7500,2000,0,0,1500]){
    const o=advanceCarcass(p,h,g,v,N,dt,true);
    check('work',o.work+dt*dot(o.Q,v));
    check('ledger',o.balance);
    check('capacity',o.capacityImpulse-dt*N*p.mu);
    check('interface',o.interfaceResidual);
    check('cap',Math.max(0,o.maxCap,Math.hypot(...o.F)-N*p.mu));
    assert.ok(o.plastic>=0&&o.carcassDamping>=0);
    h=o.history;
  }
}
assert.deepEqual(init,original);
console.log(JSON.stringify({errors,exits,max,cases,events,twice,timing,position}));
assert.ok(max.position<1e-14&&max.force<1e-9&&max.moment<1e-10&&max.work<1e-10);
assert.ok(max.ledger<1e-9&&max.cap<1e-8&&max.interface<1e-8&&max.capacity<1e-11);
