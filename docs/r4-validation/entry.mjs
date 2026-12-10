// From straight travel, not a preset slide. Flat open pad. Synthetic driver only.
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';const root=pathToFileURL(resolve(process.argv[2])+'/');
const {Car}=await import(new URL('src/sim/car.js',root));const {V3}=await import(new URL('src/sim/dmath.js',root));const {buildSpec}=await import(new URL('src/sim/carspec.js',root));const {Controls}=await import(new URL('src/game/input.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};const dt=.001,rad=Math.PI/180,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
for(const id of ['NIS_S15','TOY_86'])for(const tc of [false,true])for(const gear of [2,3])for(const speed of [60,80,100])for(const method of ['lift','trail','feint','handbrake'])for(const throttle of [.5,.8,1]){
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat),ctl=new Controls();c.auto=false;c.tc=tc;c.tcSport=tc;c.abs=true;c.reset(new V3(),0);for(let i=0;i<1000;i++)c.step(dt);c.gear=gear;c.vel.set(0,0,speed/3.6);c.q.irotate(c.vel,c.vLocal);c.speed=c.vel.len();for(const w of c.wheels){w.omega=speed/3.6/w.Rl;w.prevHv.copy(c.vel);}c.engineW=c.inputShaft()*c.gearRatio();ctl.device='gamepad';ctl.settings={style:'drift',steerAssist:true,driftAssist:true,assistLevel:'std'};
 let phase=0,entryAt=null,prev=0,rate=0,best=0,held=0,peak=0,spin=false,phase2peak=0,cutMax=0,cutSum=0,n=0,releaseBeta=null,settled=null,stable=0,opposite=0;
 for(let i=0;i<5200;i++){let b=Math.atan2(c.vLocal.x,c.vLocal.z)/rad;rate+=((b-prev)/dt-rate)*.025;prev=b;let t=i*dt;const R=ctl.raw;R.brake=0;R.handbrake=0;
  if(phase===0){R.throttle=0;R.steer=method==='feint'&&t<.25?.7:-1;R.brake=method==='trail'?.45:method==='feint'&&t>=.25?.25:0;R.handbrake=method==='handbrake'&&t>.15&&t<.38?1:0;if(b>=12||t>=.85){phase=1;entryAt=i;}}
  else if(phase===1){R.throttle=throttle;R.steer=b<5?-.8:clamp(-.45+(b-22)*.065+rate*.004,-1,1);if(i-entryAt>=3000){phase=2;releaseBeta=b;R.throttle=0;R.steer=0;}}
  else{R.steer=0;R.throttle=0;}
  ctl.apply(c,dt);c.step(dt);b=Math.atan2(c.vLocal.x,c.vLocal.z)/rad;peak=Math.max(peak,b);
  if(phase===1){n++;phase2peak=Math.max(phase2peak,b);held=b>=10&&b<=45&&c.vLocal.z>3?held+1:0;best=Math.max(best,held);cutMax=Math.max(cutMax,c._tcCut||0);cutSum+=c._tcCut||0;}
  if(phase===2){opposite=Math.max(opposite,-b);if(Math.abs(b)<3&&Math.abs(c._angVelLocalY()/rad)<5){stable++;if(stable===300)settled=(i-entryAt-3000-299)*dt;}else{stable=0;settled=null;}}
  if(Math.abs(b)>80){spin=true;break;}
 }
 console.log(JSON.stringify({id,tc,gear,speed,method,throttle,best:best*dt,entryAt:entryAt===null?null:entryAt*dt,peak,phase2peak,spin,releaseBeta,settled,opposite,cutMax,cutMean:n?cutSum/n:0}));
}
