// R3 untouched. Synthetic driver comparison. Run: node study.mjs /path/to/real-racing
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const root=pathToFileURL(resolve(process.argv[2])+'/');
const {Car}=await import(new URL('src/sim/car.js',root));const {V3}=await import(new URL('src/sim/dmath.js',root));const {buildSpec}=await import(new URL('src/sim/carspec.js',root));const {Controls}=await import(new URL('src/game/input.js',root));
const flat={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001,rad=Math.PI/180,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
for(const id of ['NIS_S15','TOY_86'])for(const tc of [false,true])for(const transmission of ['2','3','AT'])for(const throttle of [.5,.8,1])for(const driver of ['neutral','fixed','feedback'])for(const side of [-1,1]){
 const c=new Car(buildSpec('F','RWD',null,'I6_NA',id),flat),ctl=new Controls();c.auto=false;c.tc=tc;c.tcSport=tc;c.abs=true;c.reset(new V3(),0);for(let i=0;i<1000;i++)c.step(dt);
 c.gear=transmission==='3'?3:2;c.auto=transmission==='AT';c.vel.set(side*18*Math.tan(20*rad),0,18);c.angVel.set(0,-side*.55,0);c.q.irotate(c.vel,c.vLocal);c.speed=c.vel.len();for(const w of c.wheels){w.omega=18/w.Rl;w.prevHv.copy(c.vel);}c.engineW=c.inputShaft()*c.gearRatio();
 ctl.device='gamepad';ctl.settings={style:'drift',steerAssist:true,driftAssist:true,assistLevel:'std'};ctl.raw.throttle=throttle;
 let prev=20,rate=0,held=0,best=0,spin=false,cutN=0,cutMax=0,cutSum=0,rpmSum=0,n=0,torque=0,sat=0,shifts=0,gear=c.gear,peak=20,betaEnd=null,speedEnd=null,releaseBeta=null,settled=null,stable=0,opposite=0,trimSum=0,trimSq=0,limiterN=0;
 for(let i=0;i<5000;i++){
   let b=side*Math.atan2(c.vLocal.x,c.vLocal.z)/rad;rate+=( (b-prev)/dt-rate)*.025;prev=b;
   if(i===3000){releaseBeta=b;ctl.raw.throttle=0;}
   if(i<3000){ctl.raw.steer=side*(driver==='neutral'?0:driver==='fixed'?-.5:clamp(-.45+(b-22)*.065+rate*.004,-1,1));}else ctl.raw.steer=0;
   ctl.apply(c,dt);c.step(dt);b=side*Math.atan2(c.vLocal.x,c.vLocal.z)/rad;
   if(!Number.isFinite(b+c.speed))throw Error('nonfinite');
   if(i<3000){n++;peak=Math.max(peak,Math.abs(b));if(b>=10&&b<=45&&c.vLocal.z>3){held++;best=Math.max(best,held);}else held=0;const cut=c._tcCut||0;cutMax=Math.max(cutMax,cut);cutSum+=cut;if(cut>.5)cutN++;rpmSum+=c.rpm;torque+=c.wheels[2].driveT+c.wheels[3].driveT;sat+=ctl.steeringDebug.limited?1:0;trimSum+=Math.abs(ctl.raw.steer);trimSq+=ctl.raw.steer**2;limiterN+=c.limiterCut?1:0;if(c.gear!==gear){shifts++;gear=c.gear;}betaEnd=b;speedEnd=c.speed*3.6;}
   else {opposite=Math.max(opposite,-b);if(Math.abs(b)<3&&Math.abs(c._angVelLocalY()/rad)<5){stable++;if(stable===300)settled=(i-3000-299)*dt;}else{stable=0;settled=null;}}
   if(Math.abs(b)>80){spin=true;break;}
 }
 console.log(JSON.stringify({id,tc,transmission,throttle,driver,side,best:best*dt,spin,peak,releaseBeta,betaEnd,speedEnd,settled,opposite,cutMax,cutMean:cutSum/n,cutOver50:cutN/n,rpmMean:rpmSum/n,driveTMean:torque/n,sat:sat/n,shifts,trimMean:trimSum/n,limiterFraction:limiterN/n}));
}
