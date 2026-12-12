// Research: two-axis Kelvin-Voigt carcass in series with a distributed brush.
// The interface force is shared, and the relative velocity is partitioned.
// No new pedal-dependent or lock-dependent modes.
export class CarcassBrush {
  constructor(brush,{Kx=180000,Ky=140000,Cx=5000,Cy=5000}={}){
    if(![Kx,Ky,Cx,Cy].every(x=>Number.isFinite(x)&&x>0))throw Error('invalid carcass');
    this.brush=brush;this.Kx=Kx;this.Ky=Ky;this.Cx=Cx;this.Cy=Cy;this.qx=0;this.qy=0;
  }
  energy(){return this.brush.energy()+.5*(this.Kx*this.qx**2+this.Ky*this.qy**2);}
  step(dt,vx,vy,tread,D){
    const b=this.brush,x=b.x.slice(),y=b.y.slice(),z=b.z?.slice();
    const ox=this.qx,oy=this.qy,dx=this.Cx+dt*this.Kx,dy=this.Cy+dt*this.Ky;
    let ux=-this.Kx*ox/dx,uy=-this.Ky*oy/dy;
    // Restore the same beginning-of-step state on every trial.
    // Coupling is accepted only when the interface-force residual is small.
    for(let i=1;i<=100;i++){
      b.x.set(x);b.y.set(y);if(z)b.z.set(z);
      const o=b.step(dt,vx+ux,vy+uy,tread,D);
      const rx=o.fx-this.Kx*ox-dx*ux,ry=o.fy-this.Ky*oy-dy*uy;
      const residual=Math.hypot(rx,ry);
      if(residual<1e-7){
        this.qx=ox+dt*ux;this.qy=oy+dt*uy;
        return {...o,energy:this.energy(),qx:this.qx,qy:this.qy,ux,uy,
          viscousPower:this.Cx*ux*ux+this.Cy*uy*uy,iterations:i,residual,
          ...(o.energyAudit?{energyAudit:{...o.energyAudit,carcassTemporal:.5*dt*dt*(this.Kx*ux*ux+this.Ky*uy*uy),interfaceResidualWork:dt*(rx*ux+ry*uy)}}:{})};
      }
      ux+=.5*rx/dx;uy+=.5*ry/dy;
    }
    b.x.set(x);b.y.set(y);if(z)b.z.set(z);
    throw Error('carcass coupling did not converge');
  }
}
