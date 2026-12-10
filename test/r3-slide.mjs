// Reproducible synthetic slide. A fixed trim is not a closed-loop driver.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../src/',import.meta.url);
const {Car}=await import(new URL('sim/car.js',root));
const {V3}=await import(new URL('sim/dmath.js',root));
const {buildSpec}=await import(new URL('sim/carspec.js',root));
const {Controls}=await import(new URL('game/input.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, deg=180/Math.PI;
for(const id of ['NIS_S15','TOY_86']) for(const tc of [true,false]) for(const throttle of [.25,.8,1]) for(const trim of [-1,-.5,0,.5,1]){
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat), ctl=new Controls();
 c.auto=false;c.tc=tc;c.tcSport=tc;c.abs=true;c.reset(new V3(),0);for(let i=0;i<1000;i++)c.step(dt);
 c.gear=2;c.engineW=18/c.spec.wheelRadius*c.gearRatio();c.vel.set(18*Math.tan(20/deg),0,18);c.angVel.set(0,-.55,0);c.q.irotate(c.vel,c.vLocal);c.speed=c.vel.len();for(const w of c.wheels){w.omega=18/w.Rl;w.prevHv.copy(c.vel);}
 ctl.device='gamepad';ctl.settings={style:'drift',driftAssist:true,assistLevel:'std',steerAssist:true};Object.assign(ctl.raw,{steer:trim,throttle});
 let best=0,held=0,peak=20,spin=false,firstBelow=null,tcCut=0,driveT=0,opposite=0,settled=null,stable=0,releaseBeta=null;
 for(let i=0;i<4500;i++){
  if(i===2500){releaseBeta=Math.atan2(c.vLocal.x,c.vLocal.z)*deg;ctl.raw.steer=0;ctl.raw.throttle=.15;}
  ctl.apply(c,dt);c.step(dt);const b=Math.atan2(c.vLocal.x,c.vLocal.z)*deg,y=c._angVelLocalY()*deg;
  if(!Number.isFinite(b+y+c.speed))throw Error('nonfinite');
  if(i<2500){peak=Math.max(peak,Math.abs(b));if(Math.abs(b)>10&&Math.abs(b)<45){held+=dt;best=Math.max(best,held);}else held=0;if(firstBelow===null&&Math.abs(b)<10)firstBelow=(i+1)*dt;tcCut=Math.max(tcCut,c._tcCut||0);driveT=Math.max(driveT,Math.abs(c.wheels[2].driveT+c.wheels[3].driveT));}
  else {opposite=Math.max(opposite,-b);if(Math.abs(b)<3&&Math.abs(y)<5){stable++;if(stable===500)settled=(i-2499-499)*dt;}else{stable=0;settled=null;}}
  if(Math.abs(b)>80){spin=true;break;}
 }
 console.log(JSON.stringify({id,tc,throttle,trim,best:+best.toFixed(3),firstBelow,peak:+peak.toFixed(1),spin,releaseBeta:releaseBeta===null?null:+releaseBeta.toFixed(1),settled,opposite:+opposite.toFixed(1),tcCut:+tcCut.toFixed(2),driveT:+driveT.toFixed(0)}));
}
