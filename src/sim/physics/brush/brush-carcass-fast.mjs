// Research only: same interface equations as R5h, damped Newton with warm start.
import {CarcassBrush} from './brush-carcass.mjs';
export class FastCarcassBrush extends CarcassBrush {
  #saved;
  constructor(...args){super(...args);this.lastUx=0;this.lastUy=0;this.fallbacks=0;}
  step(dt,vx,vy,tread,D){
    const b=this.brush;
    let saved=this.#saved;
    // Reuse the trial rollback buffers; retain the same beginning-of-step state.
    if(!saved||saved.brush!==b||saved.x.length!==b.x.length||saved.y.length!==b.y.length||saved.z?.length!==b.z?.length){
      saved=this.#saved={brush:b,x:b.x.slice(),y:b.y.slice(),z:b.z?.slice()};
    }else{
      saved.x.set(b.x);saved.y.set(b.y);if(saved.z)saved.z.set(b.z);
    }
    const {x,y,z}=saved;
    const ox=this.qx,oy=this.qy,dx=this.Cx+dt*this.Kx,dy=this.Cy+dt*this.Ky;
    let evaluations=0;
    const restore=()=>{b.x.set(x);b.y.set(y);if(z)b.z.set(z);};
    const evaluate=(ux,uy)=>{
      restore();
      const o=b.step(dt,vx+ux,vy+uy,tread,D);evaluations++;
      const rx=o.fx-this.Kx*ox-dx*ux,ry=o.fy-this.Ky*oy-dy*uy;
      return {ux,uy,o,rx,ry,residual:Math.hypot(rx,ry)};
    };
    let p=evaluate(this.lastUx,this.lastUy);
    for(let i=0;i<12;i++){
      if(p.residual<1e-7){
        this.qx=ox+dt*p.ux;this.qy=oy+dt*p.uy;
        this.lastUx=p.ux;this.lastUy=p.uy;
        return {...p.o,energy:this.energy(),qx:this.qx,qy:this.qy,ux:p.ux,uy:p.uy,
          viscousPower:this.Cx*p.ux*p.ux+this.Cy*p.uy*p.uy,iterations:evaluations,residual:p.residual,
          ...(p.o.energyAudit?{energyAudit:{...p.o.energyAudit,carcassTemporal:.5*dt*dt*(this.Kx*p.ux*p.ux+this.Ky*p.uy*p.uy),interfaceResidualWork:dt*(p.rx*p.ux+p.ry*p.uy)}}:{})};
      }
      const hx=1e-5*Math.max(1,Math.abs(p.ux)),hy=1e-5*Math.max(1,Math.abs(p.uy));
      const a=evaluate(p.ux+hx,p.uy),c=evaluate(p.ux,p.uy+hy);
      const j11=(a.rx-p.rx)/hx,j21=(a.ry-p.ry)/hx,j12=(c.rx-p.rx)/hy,j22=(c.ry-p.ry)/hy;
      const det=j11*j22-j12*j21;
      if(!Number.isFinite(det)||Math.abs(det)<1e-6)break;
      const du=(-j22*p.rx+j12*p.ry)/det,dv=(j21*p.rx-j11*p.ry)/det;
      let accepted=false;
      for(let k=0;k<8;k++){
        const scale=2**(-k),q=evaluate(p.ux+scale*du,p.uy+scale*dv);
        if(q.residual<p.residual){p=q;accepted=true;break;}
      }
      if(!accepted)break;
    }
    restore();this.fallbacks++;
    const o=super.step(dt,vx,vy,tread,D);
    this.lastUx=o.ux;this.lastUy=o.uy;
    return {...o,iterations:evaluations+o.iterations};
  }
}
