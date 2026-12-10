// Synthetic slide recovery test. Same imposed starting state for all versions.
// Usage: node test/r2-recovery.mjs [path/to/source/src]
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('../src/',import.meta.url);
const {Car} = await import(new URL('sim/car.js',root));
const {V3} = await import(new URL('sim/dmath.js',root));
const {buildSpec} = await import(new URL('sim/carspec.js',root));
const {Controls} = await import(new URL('game/input.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, deg=180/Math.PI;
console.log('Synthetic recovery: 18 m/s forward, beta +/-20 deg, yaw opposite 0.55 rad/s, steer neutral, 0.25 throttle, 4s. Settled if |beta|<3deg and |yaw|<5deg/s for >=0.5s.');
for(const id of ['TOY_86','NIS_S15','MCL_720S','KAZE_GT']) for(const dev of ['keyboard','gamepad','touch']) for(const side of [1,-1]) for(const assist of [false,true]) {
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat), ctl=new Controls();
 c.auto=false;c.tc=true;c.tcSport=true;c.abs=true;c.driftAssist=assist;
 ctl.device=dev;ctl.settings={assistLevel:'std',steerAssist:true,driftAssist:assist};
 c.reset(new V3(),0); for(let i=0;i<1000;i++)c.step(dt);
 c.gear=3;c.engineW=18/c.spec.wheelRadius*c.gearRatio();
 c.vel.set(side*18*Math.tan(20/deg),0,18);c.angVel.set(0,-side*.55,0);
 c.q.irotate(c.vel,c.vLocal);c.speed=c.vel.len();
 for(const w of c.wheels){w.omega=18/w.Rl;w.prevHv.copy(c.vel);}
 Object.assign(ctl.raw,{steer:0,throttle:.25,brake:0,handbrake:0,clutch:0});ctl.f.throttle=.25;
 let peakOpp=0,peak=20,stable=0,lastSettled=null,spin=false,crosses=0,prevSign=side;
 for(let i=0;i<4000;i++){
  ctl.apply(c,dt);c.step(dt);const b=Math.atan2(c.vLocal.x,c.vLocal.z)*deg,y=c._angVelLocalY()*deg;
  if(!Number.isFinite(b)||!Number.isFinite(y))throw Error('nonfinite');
  peak=Math.max(peak,Math.abs(b));peakOpp=Math.max(peakOpp,-side*b);if(Math.abs(b)>80)spin=true;
  if(Math.abs(b)>3&&Math.sign(b)!==prevSign){crosses++;prevSign=Math.sign(b);}
  if(Math.abs(b)<3&&Math.abs(y)<5){stable++;if(stable===500)lastSettled=(i-499)*dt;}else{stable=0;lastSettled=null;}
 }
 console.log(JSON.stringify({id,dev,side,assist,settle:lastSettled,peak:+peak.toFixed(2),opposite:+peakOpp.toFixed(2),crosses,spin,betaEnd:+(Math.atan2(c.vLocal.x,c.vLocal.z)*deg).toFixed(2),speedEnd:+(c.speed*3.6).toFixed(1)}));
}
