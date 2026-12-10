// Synthetic slide; matched initial conditions, not an actual road replay.
import {Car} from '../src/sim/car.js';
import {V3} from '../src/sim/dmath.js';
import {buildSpec} from '../src/sim/carspec.js';
import {Controls} from '../src/game/input.js';
const surface={query(x,z,h,o){return Object.assign(o,{y:0,nx:0,ny:1,nz:0,mu:1,drag:0,type:0,d:0,s:0,bump:0})}};
const dt=.001, D=180/Math.PI;
const mode=process.argv[2]||'summary';
for(const speed of [60,80]) for(const pedal of [.5,.8,1]) for(const trim of [0,-.5]) for(const auto of [false,true]) for(const tc of [true,false]) {
 const car=new Car(buildSpec('F','RWD',null,'I6_NA','NIS_S15'),surface), ctl=new Controls();
 car.auto=false;car.tc=false;car.reset(new V3(),0);for(let i=0;i<1000;i++)car.step(dt);
 const u=speed/3.6;car.gear=2;car.vel.set(u*Math.tan(20/D),0,u);car.angVel.set(0,-.55,0);car.q.irotate(car.vel,car.vLocal);car.speed=car.vel.len();
 for(const w of car.wheels){w.omega=u/w.Rl;w.prevHv.copy(car.vel);}
 car.engineW=car.inputShaft()*car.gearRatio();car.auto=auto;car.tc=tc;car.tcSport=tc;car.abs=true;
 ctl.device='gamepad';ctl.settings={style:'drift',driftAssist:true,assistLevel:'std',steerAssist:true};Object.assign(ctl.raw,{steer:trim,throttle:pedal});
 const initial=car.rpm;let minRpm=initial,maxCut=0,cutTime=0,shiftTime=0,changes=0,lastGear=car.gear,limTime=0,spin=false,slide=0;const trace=[];
 for(let i=0;i<2500;i++){
  ctl.apply(car,dt);car.step(dt);const beta=Math.atan2(car.vLocal.x,car.vLocal.z)*D;
  minRpm=Math.min(minRpm,car.rpm);maxCut=Math.max(maxCut,car._tcCut||0);if(car._tcCut>.5)cutTime+=dt;if(car.shiftTimer>0)shiftTime+=dt;if(car.limiterCut)limTime+=dt;if(car.gear!==lastGear){changes++;lastGear=car.gear;}if(beta>10&&beta<45)slide+=dt;
  if(i%100===99)trace.push({t:(i+1)*dt,rpm:Math.round(car.rpm),shaftRpm:Math.round(car.inputShaft()*car.gearRatio()*30/Math.PI),cut:+car._tcCut.toFixed(3),effective:+car.throttleEff.toFixed(3),gear:car.gear,shift:car.shiftTimer>0,locked:!!car._clutchLocked,lim:car.limiterCut,beta:+beta.toFixed(1),groundKmh:+(car.vel.len()*3.6).toFixed(1),rearKappa:car.wheels.slice(2).map(w=>+w.kappa.toFixed(3)),engineT:+car.engineT.toFixed(1),rearBrakeT:car.wheels.slice(2).map(w=>+w.tcB.toFixed(1))});
  if(Math.abs(beta)>80){spin=true;break;}
 }
 console.log(JSON.stringify({speed,pedal,trim,auto,tc,initial:Math.round(initial),minRpm:Math.round(minRpm),endRpm:Math.round(car.rpm),maxCut:+maxCut.toFixed(3),cutTime:+cutTime.toFixed(3),shiftTime:+shiftTime.toFixed(3),changes,limTime:+limTime.toFixed(3),slide:+slide.toFixed(3),spin,...(mode==='trace'?{trace}:{})}));
}
