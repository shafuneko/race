import {setTractionMode} from '../src/sim/control/traction-mode.js';
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
import {Controls} from '../src/game/input.js';
const mode=process.argv[2],dt=.001,D=180/Math.PI;
const surface={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
for(const name of ['NIS_S15','TOY_86']) for(const speed of [60,80]) for(const angle of [15,25,35,45,55]) for(const auto of [false,true]) for(const trim of [0,-.25,-.5]) {
 const car=new Car(buildSpec('F','RWD',null,'I6_NA',name),surface),ctl=new Controls();
 car.auto=false;car.tc=false;car.reset(new V3(),0);for(let i=0;i<1000;i++)car.step(dt);
 const V=speed/3.6,u=V*Math.cos(angle/D),v=V*Math.sin(angle/D);
 car.gear=2;car.vel.set(v,0,u);car.angVel.set(0,-.55,0);car.q.irotate(car.vel,car.vLocal);car.speed=car.vel.len();
 for(const w of car.wheels){w.omega=u/w.Rl*(w.driven?1.25:1);w.prevHv.copy(car.vel);}
 car.engineW=car.inputShaft()*car.gearRatio();car.auto=auto;setTractionMode(car,mode==='off'?false:mode);if(mode==='off')car.tcSport=true;car.abs=true;
 ctl.device='gamepad';ctl.settings={style:'drift',driftAssist:true,assistLevel:'std',steerAssist:true};Object.assign(ctl.raw,{steer:trim,throttle:1});Object.assign(ctl.f,{steer:trim,throttle:1});
 const rear=()=>car.wheels.filter(w=>!w.front), rpm=()=>rear().reduce((a,w)=>a+w.omega*30/Math.PI,0)/2;
 const initial={rpm:car.rpm,wheel:rpm(),speed:car.speed*3.6}; let maxCut=0,maxBrake=0,cutSum=0,brakeSum=0,changes=0,lastGear=car.gear,run=0,streak=0,best=0,spin=false,lim=0,locked=0;const trace={};
 for(let i=0;i<2000;i++){
  ctl.apply(car,dt);car.step(dt);run++;
  const beta=Math.atan2(car.vLocal.x,car.vLocal.z)*D, cut=car._tcCut||0,brake=rear().reduce((a,w)=>a+(w.tcB||0),0);
  maxCut=Math.max(maxCut,cut);maxBrake=Math.max(maxBrake,brake);cutSum+=cut;brakeSum+=brake;if(car.gear!==lastGear){changes++;lastGear=car.gear;}if(car.limiterCut)lim++;if(car._clutchLocked)locked++;
  streak=beta>=10&&beta<=60?streak+1:0;best=Math.max(best,streak);
  if([99,249,499,999,1499,1999].includes(i))trace[(i+1)/1000]={rpm:car.rpm,wheel:rpm(),cut,brake,beta,speed:Math.hypot(car.vLocal.x,car.vLocal.z)*3.6,torque:car.engineT,rearKappa:rear().map(w=>w.kappa),gear:car.gear,locked:!!car._clutchLocked};
  if(Math.abs(beta)>80){spin=true;break;}
 }
 console.log(JSON.stringify({mode,name,speed,angle,auto,trim,initial,trace,run,spin,best,changes,maxCut,maxBrake,meanCut:cutSum/run,meanBrake:brakeSum/run,lim,locked}));
}
