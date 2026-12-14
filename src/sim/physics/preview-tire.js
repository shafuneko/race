// R5 preview only. Fixed-stiffness, neutral camber/temperature tangential forces.
import {FastWeakeningBrush} from './brush/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './brush/brush-carcass-fast.mjs';
export function previewForce(car,w,tm,dt,Fz,surfMu){
  if(!w._previewBrush){
    const fz=car.mTot*9.81*(w.front?car.spec.frontWeight:1-car.spec.frontWeight)/2;
    const D=tm.mu(fz,1)*fz;
    const L=.15, ref=tm.Cy0_ref, ky=typeof ref==='number'?2*ref/L:NaN;
    const Cy=Number.isFinite(ky)&&ky>0&&Number.isFinite(1/ky)?ref:tm.By*tm.Cy*D;
    w._previewBrush=new FastCarcassBrush(new FastWeakeningBrush({Cx:tm.Bx*tm.Cx*D*tm.muX,Cy,cells:16,length:L,ratio:.75,v0:.25,tau:.005}));
  }
  const D=Fz>0?tm.mu(Fz,surfMu)*Fz:0;
  const o=w._previewBrush.step(dt,w.Vx,w.Vy,w.omega*w.Rl,D);
  if(!Number.isFinite(o.fx)||!Number.isFinite(o.fy)||Math.hypot(o.fx,o.fy)>D+1e-6)throw Error('R5 contact force outside limit');
  return {fx:o.fx,fy:o.fy,util:D>0?Math.hypot(o.fx,o.fy)/D:0};
}
