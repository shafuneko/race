// Experimental R5 service-brake controller. Does not modify tire or body states.
// Wheel-speed tracking via the angular momentum equation, using measured
// simulated tire force and previous drive torque (not a real sensor estimator).
import {clamp,smoothstep} from '../dmath.js';
export function r5AbsPressure(w,tm,requested,rollingTorque,config){
  const vx=w.Vx,r=w.Rl,speed=Math.abs(vx),factor=w.brk.factor();
  if(!w.contact||speed<=2||!(requested>0&&r>0&&factor>0))return 1;
  const dir=Math.sign(vx);
  const D=tm.mu(w.Fz,w.surfMu)*w.Fz;
  const brush=w._previewBrush?.brush;
  if(!(D>0&&brush))return 1;
  const Cx=brush.kx*brush.length*.5;
  // Straight-line force envelope suggested roughly 2–7% at tested loads.
  // Do not chase max longitudinal force during cornering: reserve lateral grip.
  const lateral=Math.abs(w.Vy)/Math.max(speed,2);
  const target=clamp((config?.scale??2.2)*D/Cx,.015,config?.maxSlip??.15)*(1-.4*smoothstep(.03,.25,lateral));
  const targetOmega=(1-target)*vx/r;
  const torqueBalance=dir*((w.driveT||0)-rollingTorque-w.fx*r);
  const correction=w.inertia*dir*(w.omega-targetOmega)/(config?.tau??.006);
  const pressure=clamp((torqueBalance+correction)/(requested*factor),0,1);
  return 1+(pressure-1)*smoothstep(2,4,speed);
}
